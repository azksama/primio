package fr.azks.primio

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Environment
import android.os.SystemClock
import android.util.Log
import android.view.MotionEvent
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.FutureTask
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import kotlin.math.abs

/** Local video and synthetic snapshots. No login, party server or external media. */
@RunWith(AndroidJUnit4::class)
class NativeContinuityTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private var previous: String? = null
    private lateinit var player: PlayerActivity

    private fun <T> ui(block: () -> T): T {
        val task = FutureTask { block() }
        instrumentation.runOnMainSync(task)
        return task.get()
    }

    private fun field(owner: Any, key: String) = owner.javaClass.getDeclaredField(key)
        .apply { isAccessible = true }.get(owner)

    private fun value(key: String) = field(player, key)
    private fun position() = value("position") as Double
    private fun journal() = JSONObject(PrimioStore.read(context, "playerProgress") ?: "{}")
    private fun runUntil(predicate: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 15000
        while (SystemClock.elapsedRealtime() < deadline) {
            if (ui(predicate)) return
            SystemClock.sleep(40)
        }
        fail("Timed out while waiting for the local player")
    }
    private fun command(vararg args: String) {
        PlayerActivity::class.java.getDeclaredMethod("command", Array<String>::class.java)
            .apply { isAccessible = true }.invoke(player, args)
    }

    @Before fun prepare() {
        System.loadLibrary("primio_lib")
        previous = PrimioStore.read(context, "playerProgress")
        PrimioStore.write(context, "playerProgress", "{}")
    }

    @After fun finish() {
        if (::player.isInitialized && ui { !player.isDestroyed }) {
            ui { player.finish() }
            runUntil { player.isDestroyed }
        }
        PrimioStore.write(context, "playerProgress", previous ?: "{}")
    }

    private fun open(start: Double = 6.0, count: Int = 2, party: Boolean = false, theme: JSONObject? = null,
                     downloadId: String? = null, deleteWatched: Boolean = false, file: File? = null) {
        val video = file ?: File(context.getExternalFilesDir(null), "validation.mp4")
        assertTrue("Install the local test fixtures", video.isFile)
        val rows = JSONArray()
        repeat(count) { i ->
            rows.put(JSONObject().put("id", "qa-$i").put("season", 1 + i / 40)
                .put("episode", i % 40 + 1).put("title", "Test $i"))
        }
        val current = if (count > 2) "qa-${count - 1}" else "qa-0"
        val options = JSONObject().put("url", video.absolutePath).put("offline", true)
            .put("title", "Test").put("hardwareDecoding", false).put("cacheSizeGb", 0)
            .put("reduceMotion", true).put("position", start).put("episodes", rows)
            .put("currentVideoId", current).put("nextVideoId", if (count > 2) "" else "qa-1")
            .put("autoNextEpisode", false)
            .put("context", JSONObject().put("profileId", "qa").put("videoId", current))
        if (party) options.put("party", JSONObject().put("revision", 1))
        if (theme != null) options.put("theme", theme)
        if (downloadId != null) options.put("downloadId", downloadId).put("deleteWatched", deleteWatched)
        val intent = PlayerLaunch.prepare(context, options)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_MULTIPLE_TASK)
        val before = SystemClock.elapsedRealtime()
        player = instrumentation.startActivitySync(intent) as PlayerActivity
        runUntil { value("loaded") == true && position() >= start - 0.1 }
        Log.i("PrimioAudit", "qa_open rows=$count elapsedMs=${SystemClock.elapsedRealtime() - before}")
        ui { command("set", "pause", "yes") }
        runUntil { (value("last") as JSONObject).optBoolean("paused") }
        SystemClock.sleep(250)
    }

    @Test fun cancellingTheTimelineLeavesPlaybackInPlace() {
        open()
        val before = ui {
            val current = position()
            val bar = value("seek") as PrimioTimeline
            val down = SystemClock.uptimeMillis()
            fun touch(action: Int, x: Float) {
                val event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, x, bar.height / 2f, 0)
                try { bar.dispatchTouchEvent(event) } finally { event.recycle() }
            }
            touch(MotionEvent.ACTION_DOWN, bar.width * .15f)
            touch(MotionEvent.ACTION_MOVE, bar.width * .75f)
            touch(MotionEvent.ACTION_CANCEL, bar.width * .75f)
            current
        }
        SystemClock.sleep(800)
        assertFalse(ui { value("dragging") as Boolean })
        assertEquals(View.GONE, ui { (value("previewPanel") as View).visibility })
        assertEquals(before, ui { position() }, .20)
    }

    @Test fun lateRemoteCloseIsIgnoredAfterPollingRestarts() {
        open()
        ui {
            val activity = PlayerActivity::class.java
            val previousGeneration = value("remoteGeneration") as Int
            assertTrue(value("remotePolling") as Boolean)
            activity.getDeclaredMethod("stopRemotePolling").apply { isAccessible = true }.invoke(player)
            activity.getDeclaredMethod("startRemotePolling").apply { isAccessible = true }.invoke(player)
            val activeGeneration = value("remoteGeneration") as Int
            assertNotEquals(previousGeneration, activeGeneration)
            val apply = activity.getDeclaredMethod("applyRemoteCommand", JSONObject::class.java, Int::class.javaPrimitiveType)
                .apply { isAccessible = true }
            val close = JSONObject().put("type", "close")
            apply.invoke(player, close, previousGeneration)
            assertFalse("Late reply closed the new session", player.isFinishing)
            apply.invoke(player, close, activeGeneration)
            assertTrue("A current reply should still close the player", player.isFinishing)
        }
    }

    @Test fun closingAPartyReturnsTheNextActionToLocalPlayback() {
        open(party = true)
        ui {
            val overlay = value("party") as PartyOverlay
            fun next() {
                PlayerActivity::class.java.getDeclaredMethod("applyRemoteCommand", JSONObject::class.java, Int::class.javaPrimitiveType)
                    .apply { isAccessible = true }.invoke(player, JSONObject().put("type", "next"), value("remoteGeneration"))
            }
            overlay.update(JSONObject().put("waiting", true).put("count", 2).put("readyCount", 1))
            next()
            check(!player.isFinishing)
            overlay.update(JSONObject().put("closed", true))
            next()
        }
        val event = journal()
        assertTrue(event.optBoolean("closed"))
        assertEquals("qa-1", event.optString("requestedVideoId"))
    }

    @Test fun unchangedPartySnapshotsPreserveChatScroll() {
        open(party = true)
        val overlay = ui { value("party") as PartyOverlay }
        val messages = JSONArray()
        repeat(30) { i ->
            messages.put(JSONObject().put("text", "Message $i").put("author", "example")
                .put("name", "Test").put("sentAt", 150000L + i))
        }
        val snapshot = JSONObject().put("waiting", false).put("messages", messages)
            .put("me", "qa").put("count", 1).put("readyCount", 1).put("participants", JSONArray())
        val scroll = ui {
            overlay.update(snapshot)
            overlay.toggle.performClick()
            field(overlay, "scroll") as ScrollView
        }
        val rows = ui { field(overlay, "list") as LinearLayout }
        runUntil { overlay.showing && rows.childCount == 30 && scroll.scrollY > 0 }
        val row = ui { scroll.scrollTo(0, 0); rows.getChildAt(0) }
        val times = mutableListOf<Long>()
        repeat(6) {
            val next = JSONObject(snapshot.toString())
            times.add(ui {
                val begin = SystemClock.elapsedRealtimeNanos()
                overlay.update(next)
                (SystemClock.elapsedRealtimeNanos() - begin) / 1000
            })
            instrumentation.waitForIdleSync()
        }
        Log.i("PrimioAudit", "qa_chat micros=${times.joinToString(",")}")
        assertEquals(0, ui { scroll.scrollY })
        assertSame(row, ui { rows.getChildAt(0) })
        ui { overlay.update(JSONObject(snapshot.toString()).put("messages", JSONArray().put(messages.get(0)))) }
        runUntil { rows.childCount == 1 }
    }

    @Test fun lastManualChangeSurvivesLargeAutomaticHistory() {
        open(start = 18.0, count = 2400)
        val markTime = ui {
            PlayerActivity::class.java.getDeclaredMethod("episodes").apply { isAccessible = true }.invoke(player)
            val gallery = value("sheet") as EpisodeGallery
            val first = (value("options") as JSONObject).getJSONArray("episodes").getJSONObject(0)
            check(first.optBoolean("watched"))
            @Suppress("UNCHECKED_CAST")
            val toggle = field(gallery, "mark") as (JSONObject) -> Unit
            val begin = SystemClock.elapsedRealtimeNanos()
            toggle(first)
            gallery.dismiss()
            (SystemClock.elapsedRealtimeNanos() - begin) / 1000
        }
        val snapshot = journal()
        val changes = snapshot.getJSONArray("watchedChanges")
        val bytes = snapshot.toString().toByteArray().size
        Log.i("PrimioAudit", "qa_history rows=${changes.length()} bytes=$bytes markUs=$markTime")
        assertEquals(499, changes.length())
        val latest = changes.getJSONObject(changes.length() - 1)
        assertEquals("qa-0", latest.getString("videoId"))
        assertFalse(latest.getBoolean("watched"))
        assertEquals("qa-2399", snapshot.getJSONObject("context").getString("videoId"))
        assertTrue((0 until changes.length()).any { changes.getJSONObject(it).getString("videoId") == "qa-2398" })
        ui {
            PlayerActivity::class.java.getDeclaredMethod("episodes").apply { isAccessible = true }.invoke(player)
            val gallery = value("sheet") as EpisodeGallery
            val rows = (value("options") as JSONObject).getJSONArray("episodes")
            @Suppress("UNCHECKED_CAST")
            val toggle = field(gallery, "mark") as (JSONObject) -> Unit
            toggle(rows.getJSONObject(2398))
            toggle(rows.getJSONObject(2399))
            toggle(rows.getJSONObject(0))
            gallery.dismiss()
        }
        val edited = journal().getJSONArray("watchedChanges")
        assertEquals(500, edited.length())
        val ids = (0 until edited.length()).map { edited.getJSONObject(it).getString("videoId") }
        assertEquals(500, ids.toSet().size)
        assertEquals(listOf("qa-2398", "qa-2399", "qa-0"), ids.takeLast(3))
        assertTrue(edited.getJSONObject(499).getBoolean("watched"))
    }

    @Test fun recyclingTheSameEpisodeCardReleasesObsoleteRequests() {
        open()
        val workers = ui { value("imageWorker") as ThreadPoolExecutor }
        val started = CountDownLatch(2)
        val wait = CountDownLatch(1)
        repeat(2) {
            workers.execute {
                started.countDown()
                try { wait.await() } catch (_: InterruptedException) {}
            }
        }
        try {
            assertTrue(started.await(5, TimeUnit.SECONDS))
            val pending = ui {
                val bind = PlayerActivity::class.java.getDeclaredMethod("loadEpisodeImage",
                    ImageView::class.java, String::class.java, String::class.java).apply { isAccessible = true }
                val view = ImageView(player)
                repeat(2400) { i ->
                    view.tag = null // EpisodeGallery.Card.bind resets the placeholder before requesting an image.
                    bind.invoke(player, view, "https://example.invalid/qa-$i", "")
                }
                (value("pendingImages") as Map<*, *>).size
            }
            Log.i("PrimioAudit", "qa_gallery pending=$pending queued=${workers.queue.size}")
            assertTrue("Old requests still retain the recycled card", pending <= 3)
            assertTrue("Do not enqueue an entire catalogue", workers.queue.size <= 3)
            ui {
                val bind = PlayerActivity::class.java.getDeclaredMethod("loadEpisodeImage",
                    ImageView::class.java, String::class.java, String::class.java).apply { isAccessible = true }
                val first = ImageView(player)
                val second = ImageView(player)
                val poster = "https://example.invalid/shared"
                val count = workers.queue.size
                bind.invoke(player, first, poster, "")
                bind.invoke(player, second, poster, "")
                check(workers.queue.size == count + 1)
                bind.invoke(player, first, "", "")
                check(workers.queue.size == count + 1)
                bind.invoke(player, second, "", "")
                check(workers.queue.size == count)
            }
        } finally {
            // Cancel before releasing the two workers. No URL is ever requested.
            workers.shutdownNow()
            wait.countDown()
        }
    }

    @Test fun oldPreviewFramesAreRemovedWithoutTouchingOtherFiles() {
        val root = File(context.cacheDir, "previews")
        val orphan = File(root, UUID.randomUUID().toString())
        val jpg = File(orphan, "1.jpg")
        val partial = File(orphan, "2.partial")
        val unrelated = File(orphan, "unknown.txt")
        val active = ui { PrimioPreview(JSONObject(), ImageView(context)) }
        val activeWorker = field(active, "worker") as java.util.concurrent.ExecutorService
        val activeFolder = field(active, "directory") as File
        try {
            activeWorker.submit(Runnable {}).get(5, TimeUnit.SECONDS)
            check(activeFolder.mkdirs() && orphan.mkdirs())
            val live = File(activeFolder, "1.jpg").apply { writeBytes(ByteArray(512)) }
            jpg.writeBytes(ByteArray(1024))
            partial.writeBytes(ByteArray(128))
            unrelated.writeText("keep")
            open()
            val worker = ui { field(value("preview")!!, "worker") as java.util.concurrent.ExecutorService }
            worker.submit(Runnable {}).get(10, TimeUnit.SECONDS)
            assertTrue("Another active preview still owns its frame", live.isFile)
            assertTrue(unrelated.isFile)
            assertFalse("A previous process left cache data behind", jpg.exists() || partial.exists())
        } finally {
            jpg.delete()
            partial.delete()
            unrelated.delete()
            orphan.delete()
            ui { active.close() }
            assertTrue(activeWorker.awaitTermination(5, TimeUnit.SECONDS))
            assertFalse(activeFolder.exists())
        }
    }

    @Test fun pipEligibilityUpdatesEvenWhenTheFrameIsUnchanged() {
        if (android.os.Build.VERSION.SDK_INT < 31) return
        open()
        val snapshots = ui {
            val update = PlayerActivity::class.java.getDeclaredMethod("updatePipParams", Boolean::class.javaPrimitiveType)
                .apply { isAccessible = true }
            val options = value("options") as JSONObject
            update.invoke(player, true)
            val before = value("pipSnapshot")
            options.put("skipSegments", JSONArray().put(
                JSONObject().put("kind", "outro").put("start", 5).put("end", 15)))
            update.invoke(player, true)
            val during = value("pipSnapshot")
            options.put("skipSegments", JSONArray())
            update.invoke(player, true)
            listOf(before, during, value("pipSnapshot"))
        }
        assertNotNull(snapshots.first())
        assertNotEquals("Auto PiP must stop during credits", snapshots.first(), snapshots[1])
        assertEquals("Auto PiP must resume if the marker is removed", snapshots.first(), snapshots.last())
    }

    @Test fun aSeekToZeroSurvivesSurfaceRecreation() {
        open(start = 12.0)
        ui { command("seek", "0", "absolute+exact") }
        runUntil { abs(position()) < .05 }
        ui {
            val holder = (value("surface") as SurfaceView).holder
            player.surfaceDestroyed(holder)
            player.surfaceCreated(holder)
        }
        runUntil { value("loaded") == true }
        assertTrue("A new surface must not seek back to the original resume point",
            ui { position() } < 2.0)
        assertTrue("A pause remains active across recreation", ui { (value("last") as JSONObject).optBoolean("paused") })
    }

    @Test fun playerDrawablesAndShortcutRemainStableAfterReuse() {
        val theme = JSONObject().put("background", "#120811").put("surface", "#203047")
            .put("text", "#fafafa").put("muted", "#919293").put("accent", "#f472b6")
            .put("shadowLight", "#384659").put("shadowDark", "#050b12")
        open(theme = theme)
        ui {
            assertEquals(0xfff472b6.toInt(), PrimioStyle.palette(player).accent)
            val palettes = java.util.IdentityHashMap<PrimioPalette, Boolean>()
            val times = mutableListOf<Long>()
            repeat(7) { round ->
                val start = SystemClock.elapsedRealtimeNanos()
                repeat(100) { palettes[PrimioStyle.palette(player)] = true }
                if (round > 0) times.add((SystemClock.elapsedRealtimeNanos() - start) / 1000)
            }
            Log.i("PrimioAudit", "qa_palette identities=${palettes.size} micros=${times.joinToString(",")}")
            fun hash(view: View, width: Int = 132, height: Int = 132): Long {
                fun exact(value: Int) = View.MeasureSpec.makeMeasureSpec(value, View.MeasureSpec.EXACTLY)
                view.measure(exact(width), exact(height))
                view.layout(0, 0, width, height)
                val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                return try {
                    view.draw(Canvas(bitmap))
                    val buffer = java.nio.ByteBuffer.allocate(bitmap.byteCount)
                    bitmap.copyPixelsToBuffer(buffer)
                    java.util.zip.CRC32().apply { update(buffer.array()) }.value
                } finally {
                    bitmap.recycle()
                }
            }
            val progress = PrimioEpisodeProgress(player)
            progress.fraction = .25f
            val initial = hash(progress, 200, 8)
            progress.fraction = .8f
            assertNotEquals(initial, hash(progress, 200, 8))
            progress.fraction = .25f
            assertEquals(initial, hash(progress, 200, 8))
            val countdown = PrimioShortcut(player, "Test", countdown = true) {}
            countdown.showCountdown("Test", 0f)
            val before = hash(countdown, 380)
            val description = countdown.contentDescription.toString()
            assertEquals(1f, countdown.fraction, .001f)
            countdown.showCountdown("Test", 2.5f)
            assertNotEquals(before, hash(countdown, 380))
            assertNotEquals(description, countdown.contentDescription.toString())
            assertEquals(1f / 6f, countdown.fraction, .001f)
            countdown.showCountdown("Test", 0f)
            assertEquals(before, hash(countdown, 380))
            assertEquals(description, countdown.contentDescription.toString())
            val icon = PrimioIconButton(player, "play", "Play") {}
            val play = hash(icon)
            icon.symbol = "pause"
            assertNotEquals(play, hash(icon))
            icon.symbol = "play"
            assertEquals(play, hash(icon))
            var clicks = 0
            val shortcut = PrimioShortcut(player, "Test") { clicks++ }
            val label = hash(shortcut, 380)
            shortcut.fraction = .5f
            assertNotEquals(label, hash(shortcut, 380))
            assertEquals("Test", shortcut.text.toString())
            assertTrue(shortcut.performClick())
            assertEquals(1, clicks)
            Log.i("PrimioAudit", "qa_drawing checksums=$initial,$before,$play,$label")
        }
    }

    @Test fun accessibilityClickExposesControlsWithoutBypassingTheLock() {
        open()
        ui {
            val root = value("root") as ViewGroup
            val gesture = checkNotNull(root.getChildAt(root.indexOfChild(value("surface") as View) + 1))
            val controls = value("overlay") as View
            controls.visibility = View.GONE
            fun click() {
                assertTrue("The playback surface must expose a click action",
                    gesture.performAccessibilityAction(AccessibilityNodeInfo.ACTION_CLICK, null))
            }
            click()
            assertEquals(View.VISIBLE, controls.visibility)
            assertFalse(gesture.contentDescription.isNullOrBlank())
            click()
            assertEquals(View.GONE, controls.visibility)
            click()
            val actions = value("playerActions") as ViewGroup
            val lock = (0 until actions.childCount).map { actions.getChildAt(it) }
                .filterIsInstance<PrimioIconButton>().single { it.symbol == "lock" }
            assertTrue(lock.performClick())
            val unlock = value("unlockButton") as View
            unlock.visibility = View.GONE
            click()
            assertTrue(value("screenLocked") as Boolean)
            assertEquals(View.GONE, controls.visibility)
            assertEquals(View.VISIBLE, unlock.visibility)
            assertTrue(unlock.performClick())
            assertFalse(value("screenLocked") as Boolean)
            assertEquals(View.VISIBLE, controls.visibility)
        }
    }

    @Test fun brokenDownloadIndexCannotAbortPlaybackTeardown() = finishWithIncompleteIndex(null)

    @Test fun failedMarkDoesNotDiscardTheDownloadIndex() = finishWithIncompleteIndex(UUID.randomUUID().toString())

    private fun finishWithIncompleteIndex(downloadId: String?) {
        val prefs = context.getSharedPreferences("primio-downloads", 0)
        val previousItems = prefs.getString("items", null)
        check(JSONObject(previousItems ?: "{}").length() == 0) { "Use an empty test emulator" }
        open(downloadId = downloadId, deleteWatched = true)
        ui { command("seek", "31.1", "absolute+exact") }
        runUntil { position() >= 30.9 && position() < 32.0 }
        val incomplete = "{\"qa-partial-record\":"
        try {
            check(prefs.edit().putString("items", incomplete).commit())
            ui { player.finish() }
            runUntil { player.isDestroyed }
            assertEquals(incomplete, prefs.getString("items", null))
            assertEquals("", DownloadStore.playingId)
            assertTrue(journal().optBoolean("closed"))
            assertTrue(journal().optDouble("position") >= 30.9)
        } finally {
            check(prefs.edit().putString("items", previousItems).commit())
        }
    }

    @Test fun completedDownloadsStillFollowTheRetentionPolicy() {
        val prefs = context.getSharedPreferences("primio-downloads", 0)
        val previousItems = prefs.getString("items", null)
        check(JSONObject(previousItems ?: "{}").length() == 0) { "Use an empty test emulator" }
        val folder = context.getExternalFilesDir(Environment.DIRECTORY_MOVIES)!!
        val manager = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        val fixture = File(context.getExternalFilesDir(null), "validation.mp4")
        for (remove in listOf(false, true)) {
            val id = UUID.randomUUID().toString()
            val file = fixture.copyTo(File(folder, "$id.media"))
            var systemId: Long? = null
            try {
                @Suppress("DEPRECATION")
                val row = manager.addCompletedDownload("QA", "QA", false, "video/mp4",
                    file.absolutePath, file.length(), true)
                systemId = row
                val record = JSONObject().put("id", id).put("downloadId", row)
                check(prefs.edit().putString("items", JSONObject().put(id, record).toString()).commit())
                open(downloadId = id, deleteWatched = remove, file = file)
                ui { command("seek", "31.1", "absolute+exact") }
                runUntil { position() >= 30.9 && position() < 32.0 }
                ui { player.finish() }
                runUntil { player.isDestroyed }
                val saved = JSONObject(prefs.getString("items", "{}")!!)
                if (remove) assertFalse(saved.has(id)) else assertTrue(saved.getJSONObject(id).getBoolean("watched"))
                assertEquals(!remove, file.exists())
                assertEquals("", DownloadStore.playingId)
                assertTrue(journal().optBoolean("closed"))
            } finally {
                systemId?.let { manager.remove(it) }
                file.delete()
                check(prefs.edit().putString("items", previousItems).commit())
            }
        }
    }
}
