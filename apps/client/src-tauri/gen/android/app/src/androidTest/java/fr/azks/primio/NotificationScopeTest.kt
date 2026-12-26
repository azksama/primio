package fr.azks.primio

import android.app.NotificationManager
import android.os.SystemClock
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkInfo
import androidx.work.WorkManager
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID
import java.util.concurrent.TimeUnit

/** Work queued before sign-out must not post in another profile after a restart. */
@RunWith(AndroidJUnit4::class)
class NotificationScopeTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val notifications = context.getSystemService(NotificationManager::class.java)
    private val work = WorkManager.getInstance(context)

    @Test fun delayedReleaseResponsesRespectTheCurrentChannel() {
        val keys = listOf("notificationConfig", "updateChannel")
        val previous = keys.associateWith { PrimioStore.read(context, it) }
        val seen = context.getSharedPreferences("primio-notification-seen", 0)
        val mine = mutableListOf<String>()
        val config = JSONObject().put("updates", true).put("episodes", false).toString()
        val outcomes = mutableListOf<Boolean>()
        try {
            PrimioStore.write(context, "notificationConfig", config)
            for (requested in listOf("preview", "stable")) {
                val alternate = if (requested == "preview") "stable" else "preview"
                val version = "999." + UUID.randomUUID().hashCode().ushr(1) + ".42"
                val id = "update:$version"
                check(!seen.contains(id) && notifications.activeNotifications.none { it.id == id.hashCode() })
                mine += id
                fun refresh(selectedBeforeReply: String) {
                    PrimioStore.write(context, "updateChannel", requested)
                    PrimioNotifications.deliver(context) { preview ->
                        assertEquals(requested == "preview", preview)
                        PrimioStore.write(context, "updateChannel", selectedBeforeReply)
                        version
                    }
                    val posted = seen.contains(id)
                    val deadline = SystemClock.elapsedRealtime() + 3000
                    while (posted && notifications.activeNotifications.none { it.id == id.hashCode() } &&
                        SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(60)
                    assertEquals(posted, notifications.activeNotifications.any { it.id == id.hashCode() })
                    outcomes += posted
                }
                refresh(alternate)
                refresh(requested)
                assertEquals(config, PrimioStore.read(context, "notificationConfig"))
            }
            assertEquals(listOf(false, true, false, true), outcomes)
        } finally {
            val editor = seen.edit()
            mine.forEach { id ->
                notifications.cancel(id.hashCode())
                editor.remove(id)
            }
            check(editor.commit())
            previous.forEach { (key, value) ->
                if (value != null) PrimioStore.write(context, key, value)
                else check(context.getSharedPreferences("primio-vault", 0).edit().remove(key).commit())
            }
        }
    }

    @Test fun queuedEpisodeNotificationsRespectTheSavedSessionAndProfile() {
        val original = listOf("notificationConfig", "session", "state").associateWith { PrimioStore.read(context, it) }
        check(JSONObject(original["session"] ?: "{}").optString("token").isEmpty()) { "Use a signed-out emulator" }
        val suffix = UUID.randomUUID().toString()
        val profile = "qa-$suffix"
        val seen = context.getSharedPreferences("primio-notification-seen", 0)
        val ownKeys = mutableListOf<String>()
        fun posted(scope: String, phase: String, count: Int = 1): Boolean {
            val now = System.currentTimeMillis()
            val title = "$phase-$suffix"
            val entries = JSONArray()
            repeat(count) { i ->
                val key = if (i == 0) title else "$i-$title"
                ownKeys += java.security.MessageDigest.getInstance("SHA-256")
                    .digest("$scope:$key".toByteArray()).joinToString("") { "%02x".format(it) }
                entries.put(JSONObject().put("id", key).put("title", title).put("body", "Test").put("at", now - 1))
            }
            val config = JSONObject().put("scope", scope).put("entries", entries)
                .put("episodes", true).put("updates", false).put("since", now - 2000)
            PrimioStore.write(context, "notificationConfig", config.toString())
            val request = OneTimeWorkRequestBuilder<PrimioNotificationWorker>().build()
            val before = SystemClock.elapsedRealtime()
            work.enqueue(request).result.get(8, TimeUnit.SECONDS)
            val deadline = before + 45000
            while (SystemClock.elapsedRealtime() < deadline) {
                val status = work.getWorkInfoById(request.id).get(5, TimeUnit.SECONDS)?.state
                if (status?.isFinished == true) {
                    assertEquals(WorkInfo.State.SUCCEEDED, status)
                    if (count > 1) Log.i("PrimioAudit", "qa_notify staleEntries=$count elapsedMs=${SystemClock.elapsedRealtime() - before}")
                    SystemClock.sleep(300)
                    return notifications.activeNotifications.any { it.notification.extras.getString("android.title") == title }
                }
                SystemClock.sleep(60)
            }
            work.cancelWorkById(request.id)
            error("Notification worker did not finish")
        }
        try {
            val settings = JSONObject().put("episodeNotifications", true)
            val state = JSONObject().put("activeProfileId", profile).put("settings", settings)
            val session = JSONObject().put("token", "").put("email", "")
            PrimioStore.write(context, "state", state.toString())
            PrimioStore.write(context, "session", session.put("pendingLogout", true).toString())
            val signedOut = posted("inactive@example.invalid:$profile", "signed-out")
            val pending = posted("local:$profile", "pending")
            session.remove("pendingLogout")
            session.put("pendingLogin", JSONObject()
                .put("token", "qa-$suffix").put("email", "pending@example.invalid").put("version", 1))
            PrimioStore.write(context, "session", session.toString())
            val interruptedLogin = posted("local:$profile", "login")
            session.remove("pendingLogin")
            PrimioStore.write(context, "session", session.toString())
            val history = JSONArray()
            repeat(500) { history.put(JSONObject().put("videoId", "$it-$suffix").put("type", "movie")) }
            PrimioStore.write(context, "state", state.put("progress", history).toString())
            val previousProfile = posted("local:previous-$suffix", "previous", 128)
            val active = posted("local:$profile", "current")
            settings.put("episodeNotifications", false)
            PrimioStore.write(context, "state", state.toString())
            val disabled = posted("local:$profile", "disabled")
            assertEquals(
                listOf(false, false, false, false, true, false),
                listOf(signedOut, pending, interruptedLogin, previousProfile, active, disabled),
            )
        } finally {
            notifications.activeNotifications.filter {
                it.notification.extras.getString("android.title")?.endsWith(suffix) == true
            }.forEach { notifications.cancel(it.id) }
            val editor = seen.edit()
            ownKeys.forEach { editor.remove(it) }
            editor.commit()
            original.forEach { (key, value) ->
                if (value != null) PrimioStore.write(context, key, value)
                else context.getSharedPreferences("primio-vault", 0).edit().remove(key).commit()
            }
        }
    }
}
