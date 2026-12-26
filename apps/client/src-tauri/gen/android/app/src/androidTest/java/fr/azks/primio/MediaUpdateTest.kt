package fr.azks.primio

import android.content.Intent
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

@RunWith(AndroidJUnit4::class)
class MediaUpdateTest {
    @Test fun queuedAndLateUpdatesStayWithTheRightPlayer() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        System.loadLibrary("primio_lib")
        val previous = PrimioStore.read(context, "playerProgress")
        val video = File(context.getExternalFilesDir(null), "validation.mp4")
        assertTrue(video.isFile)
        val options = JSONObject().put("url", video.absolutePath).put("offline", true)
            .put("title", "Test").put("mediaSession", "current").put("showSubtitles", false)
            .put("hardwareDecoding", false).put("cacheSizeGb", 0).put("reduceMotion", true)
            .put("context", JSONObject().put("videoId", "qa").put("profileId", "qa"))
        fun patch(id: String, url: String) = JSONObject().put("session", id)
            .put("subtitles", JSONArray().put(JSONObject().put("url", url).put("lang", "fra")))
        var activity: PlayerActivity? = null
        try {
            instrumentation.runOnMainSync {
                PlayerActivity.openingSession("current")
                PlayerActivity.updateSession(patch("old", "stale"))
                PlayerActivity.updateSession(patch("current", "queued"))
            }
            val player = instrumentation.startActivitySync(Intent(context, PlayerActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_MULTIPLE_TASK)
                .putExtra("options", options.toString())) as PlayerActivity
            activity = player
            instrumentation.runOnMainSync {
                val state = PlayerActivity::class.java.getDeclaredField("options")
                    .apply { isAccessible = true }.get(player) as JSONObject
                assertEquals(1, state.getJSONArray("subtitles").length())
                PlayerActivity.updateSession(patch("current", "queued"))
                PlayerActivity.updateSession(patch("old", "stale"))
                PlayerActivity.updateSession(patch("current", "late"))
                PlayerActivity.updateSession(JSONObject().put("session", "current")
                    .put("skipSegments", JSONArray().put(JSONObject().put("start", 12).put("end", 18))))
                val tracks = state.getJSONArray("subtitles")
                assertEquals(2, tracks.length())
                assertEquals("queued", tracks.getJSONObject(0).getString("url"))
                assertEquals("late", tracks.getJSONObject(1).getString("url"))
                assertEquals(12, state.getJSONArray("skipSegments").getJSONObject(0).getInt("start"))
                assertFalse(state.getBoolean("showSubtitles"))
            }
            val duration = PlayerActivity::class.java.getDeclaredField("duration").apply { isAccessible = true }
            val deadline = SystemClock.elapsedRealtime() + 10000
            var mediaReady = false
            while (!mediaReady && SystemClock.elapsedRealtime() < deadline) {
                SystemClock.sleep(100)
                instrumentation.runOnMainSync { mediaReady = duration.getDouble(player) > 0 }
            }
            assertTrue("Local video did not start", mediaReady)
            var terminal: String? = null
            instrumentation.runOnMainSync {
                PlayerActivity::class.java.getDeclaredMethod("requestEpisode", String::class.java,
                    Boolean::class.javaPrimitiveType, Boolean::class.javaPrimitiveType)
                    .apply { isAccessible = true }.invoke(player, "qa:2", false, false)
                terminal = PrimioStore.read(context, "playerProgress")
                assertTrue(JSONObject(terminal!!).getBoolean("closed"))
                assertEquals("qa:2", JSONObject(terminal!!).getString("requestedVideoId"))
            }
            instrumentation.waitForIdleSync()
            assertEquals("Closing callbacks replaced final progress", terminal, PrimioStore.read(context, "playerProgress"))
        } finally {
            instrumentation.runOnMainSync {
                PlayerActivity.openingSession("")
                activity?.finish()
            }
            instrumentation.waitForIdleSync()
            PrimioStore.write(context, "playerProgress", previous ?: "{}")
        }
    }
}
