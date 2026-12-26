package fr.azks.primio

import android.app.DownloadManager
import android.content.Context
import android.os.Environment
import android.os.SystemClock
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.UUID

/** Exercise the real OS index with tiny local files on an empty test emulator. */
@RunWith(AndroidJUnit4::class)
class DownloadIndexTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val manager = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
    private val folder = context.getExternalFilesDir(Environment.DIRECTORY_MOVIES)!!
    private val prefs = context.getSharedPreferences("primio-downloads", 0)
    private val original = prefs.getString("items", null)
    private val records = JSONObject()
    private val ids = mutableListOf<Long>()
    private val files = mutableListOf<File>()
    private val store = DownloadStore(context)

    @Before fun requireTestProfile() {
        check(JSONObject(original ?: "{}").length() == 0) { "Use an empty emulator" }
    }
    @After fun cleanup() {
        if (ids.isNotEmpty()) manager.remove(*ids.toLongArray())
        files.forEach { it.delete() }
        if (records.length() > 0) check(prefs.edit().putString("items", original).commit())
    }

    private fun add(text: String = "Sample file for the download index"): String {
        val key = UUID.randomUUID().toString()
        val file = File(folder, "$key.media").apply { writeText(text) }
        files.add(file)
        @Suppress("DEPRECATION")
        val id = manager.addCompletedDownload("QA", "QA", false, "video/mp4",
            file.absolutePath, file.length(), true)
        ids.add(id)
        records.put(key, JSONObject().put("id", key).put("downloadId", id))
        return key
    }

    private fun persist() { check(prefs.edit().putString("items", records.toString()).commit()) }

    @Test fun listKeepsOrderingAndIsolatesMissingRowsAtCapacity() {
        val keys = (0 until 100).map { add() }
        manager.remove(ids[17])
        persist()
        val times = mutableListOf<Long>()
        var correctSizes = true
        repeat(11) { iteration ->
            val start = SystemClock.elapsedRealtimeNanos()
            val state = store.list()
            if (iteration > 0) times.add((SystemClock.elapsedRealtimeNanos() - start) / 1000)
            assertEquals(100, state.length())
            keys.forEachIndexed { index, key ->
                val item = state.getJSONObject(index)
                assertEquals(key, item.getString("id"))
                assertEquals(if (index == 17) "missing" else "complete", item.getString("status"))
                if (index != 17) {
                    if (files[index].length() != item.getLong("bytes")) correctSizes = false
                    assertTrue(item.getLong("completedAt") > 0)
                }
            }
        }
        Log.i("PrimioAudit", "qa_downloads micros=${times.joinToString(",")}")
        assertTrue("The provider may return zero bytes for a completed local file", correctSizes)
        assertEquals(files.last(), store.readyFile(keys.last()))
        assertTrue(runCatching { store.readyFile(keys[17]) }.isFailure)
    }

    @Test fun byteOrderMarkDoesNotTurnAPlaylistIntoAVideo() {
        val normal = add()
        val playlist = add("\uFEFF#EXTM3U\n#EXTINF:4,\nclip.ts\n")
        val html = add("  \uFEFF <!DOCTYPE html><html></html>")
        persist()
        val state = store.list()
        assertEquals("complete", state.getJSONObject(0).getString("status"))
        assertEquals("unsupported", state.getJSONObject(1).getString("status"))
        assertEquals("unsupported", state.getJSONObject(2).getString("status"))
        assertEquals(files.first(), store.readyFile(normal))
        assertTrue(runCatching { store.readyFile(playlist) }.isFailure)
        assertTrue(runCatching { store.readyFile(html) }.isFailure)
    }

    @Test fun aTruncatedFileIsNotReadyAndDoesNotHideHealthyDownloads() {
        val empty = add()
        files.first().writeBytes(byteArrayOf())
        val valid = add()
        val shorter = add()
        files.last().writeBytes(byteArrayOf(1))
        persist()
        val state = store.list()
        assertNotEquals("complete", state.getJSONObject(0).getString("status"))
        assertEquals("complete", state.getJSONObject(1).getString("status"))
        assertNotEquals("complete", state.getJSONObject(2).getString("status"))
        assertTrue(runCatching { store.readyFile(empty) }.isFailure)
        assertTrue(runCatching { store.readyFile(shorter) }.isFailure)
        assertEquals(files[1], store.readyFile(valid))
    }

    @Test fun emptyLibraryHasNoResults() {
        persist()
        assertEquals(0, store.list().length())
    }
}
