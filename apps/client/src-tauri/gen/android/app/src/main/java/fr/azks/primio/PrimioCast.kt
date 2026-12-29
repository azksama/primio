package fr.azks.primio

import android.app.Activity
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.mediarouter.media.MediaRouter
import androidx.mediarouter.media.MediaRouteSelector
import com.google.android.gms.cast.*
import com.google.android.gms.cast.framework.*
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import org.json.JSONObject

class PrimioCastOptions: OptionsProvider {
    override fun getCastOptions(context: Context) = CastOptions.Builder()
        .setReceiverApplicationId(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID).build()
    override fun getAdditionalSessionProviders(context: Context): List<SessionProvider>? = null
}

object PrimioCast {
    enum class Result { STARTED, CANCELLED, FAILED }

    // Both entry points use the same receiver and only transfer the direct media URL.
    fun execute(activity: Activity, action: String, data: JSONObject, invoke: Invoke) {
        activity.runOnUiThread {
            try {
                if (action == "load") {
                    select(activity, data.getString("url"), data.optString("title", "Primio"),
                        data.optDouble("position", 0.0)) { result ->
                        when (result) {
                            Result.STARTED -> invoke.resolve()
                            Result.CANCELLED -> invoke.reject("Casting cancelled")
                            Result.FAILED -> invoke.reject("Cast unavailable")
                        }
                    }
                    return@runOnUiThread
                }
                val sessions = CastContext.getSharedInstance(activity).sessionManager
                val client = sessions.currentCastSession?.remoteMediaClient?.takeIf {
                    it.mediaInfo?.contentId == data.optString("url") && it.hasMediaSession()
                }
                if (action == "status") {
                    val reply = JSObject()
                    reply.put("position", (client?.approximateStreamPosition ?: 0) / 1000.0)
                    reply.put("duration", (client?.streamDuration ?: 0) / 1000.0)
                    reply.put("connected", client != null)
                    invoke.resolve(reply)
                    return@runOnUiThread
                }
                requireNotNull(client)
                when (action) {
                    "play" -> client.play()
                    "pause" -> client.pause()
                    "stop" -> sessions.endCurrentSession(true)
                    "seek" -> client.seek(MediaSeekOptions.Builder()
                        .setPosition((data.getDouble("position").coerceIn(0.0,86400.0)*1000).toLong()).build())
                    else -> throw IllegalArgumentException()
                }
                invoke.resolve()
            } catch (_: Exception) { invoke.reject("Cast unavailable") }
        }
    }

    // The local player stays open until the receiver acknowledges LOAD.
    fun select(activity: Activity, url: String, title: String, position: Double,
               done: (Result) -> Unit): PrimioSheet? {
        val handler = Handler(Looper.getMainLooper())
        var completed = false
        var waiting = false
        var dialog: PrimioSheet? = null
        var unregister: (() -> Unit)? = null
        fun finish(result: Result) {
            if (completed) return
            completed = true
            handler.removeCallbacksAndMessages(null)
            unregister?.invoke()
            dialog?.dismiss()
            done(result)
        }
        try {
            val uri = android.net.Uri.parse(url)
            require(uri.scheme in listOf("https", "http") && !uri.host.isNullOrBlank() && uri.userInfo == null)
            val context = CastContext.getSharedInstance(activity)
            val router = MediaRouter.getInstance(activity)
            val selector = MediaRouteSelector.Builder().addControlCategory(
                CastMediaControlIntent.categoryForCast(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID)
            ).build()
            val sheet = PrimioSheet(activity, "Chromecast", true)
            dialog = sheet
            fun start(route: MediaRouter.RouteInfo) {
                if (waiting || completed) return
                waiting = true
                sheet.content.removeAllViews()
                sheet.section(PrimioI18n.text(activity, "Connexion en cours…"))
                try {
                    if (!route.isSelected) router.selectRoute(route)
                    val start = SystemClock.elapsedRealtime()
                    val poll = object: Runnable {
                        override fun run() {
                            if (completed) return
                            if (activity.isFinishing || activity.isDestroyed) return finish(Result.CANCELLED)
                            try {
                                val session = context.sessionManager.currentCastSession
                                val remote = session?.remoteMediaClient
                                if (session?.isConnected != true || remote == null || !route.isSelected ||
                                    (CastDevice.getFromBundle(route.extras)?.let { it.deviceId != session.castDevice?.deviceId } == true)) {
                                    if (SystemClock.elapsedRealtime() - start > 20_000) finish(Result.FAILED)
                                    else handler.postDelayed(this, 300)
                                    return
                                }
                                val path = uri.path.orEmpty().lowercase()
                                val mime = when {
                                    path.endsWith(".m3u8") -> "application/x-mpegURL"
                                    path.endsWith(".mpd") -> "application/dash+xml"
                                    path.endsWith(".webm") -> "video/webm"
                                    path.endsWith(".mkv") -> "video/x-matroska"
                                    else -> "video/mp4"
                                }
                                val metadata = MediaMetadata(MediaMetadata.MEDIA_TYPE_MOVIE).apply {
                                    putString(MediaMetadata.KEY_TITLE, title)
                                }
                                val media = MediaInfo.Builder(url).setContentType(mime)
                                    .setStreamType(MediaInfo.STREAM_TYPE_BUFFERED).setMetadata(metadata).build()
                                val load = MediaLoadRequestData.Builder().setMediaInfo(media).setAutoplay(true)
                                    .setCurrentTime((position.coerceAtLeast(0.0)*1000).toLong()).build()
                                remote.load(load).setResultCallback { result ->
                                    if (completed && result.status.isSuccess && remote.mediaInfo?.contentId == url) remote.stop()
                                    else finish(if (result.status.isSuccess) Result.STARTED else Result.FAILED)
                                }
                            } catch (_: Exception) { finish(Result.FAILED) }
                        }
                    }
                    handler.post(poll)
                    handler.postDelayed({finish(Result.FAILED)}, 35_000)
                } catch (_: Exception) { finish(Result.FAILED) }
            }
            fun render() {
                if (completed || waiting) return
                sheet.content.removeAllViews()
                val routes = router.routes.filter { !it.isDefault && it.isEnabled && it.matchesSelector(selector) }
                if (routes.isEmpty()) {
                    sheet.section(PrimioI18n.text(activity, "Recherche de téléviseurs…"))
                    sheet.section(PrimioI18n.text(activity, "Même réseau Wi-Fi"))
                }
                for (route in routes) sheet.option(route.name, route.isSelected, "cast") { start(route) }
            }
            val listener = object: MediaRouter.Callback() {
                override fun onRouteAdded(r: MediaRouter, route: MediaRouter.RouteInfo) = render()
                override fun onRouteRemoved(r: MediaRouter, route: MediaRouter.RouteInfo) = render()
                override fun onRouteChanged(r: MediaRouter, route: MediaRouter.RouteInfo) = render()
            }
            sheet.setOnDismissListener { finish(Result.CANCELLED) }
            router.addCallback(selector, listener, MediaRouter.CALLBACK_FLAG_PERFORM_ACTIVE_SCAN)
            unregister = { router.removeCallback(listener) }
            render()
            sheet.show()
            return sheet
        } catch (_: Exception) {
            finish(Result.FAILED)
            return null
        }
    }
}
