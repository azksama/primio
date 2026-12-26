package fr.azks.primio

import android.app.NotificationManager
import android.content.Intent
import android.net.Uri
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/** Run by itself, on an offline emulator with no account. No external browser needed. */
@RunWith(AndroidJUnit4::class)
class TitleLinkTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private fun <T> ui(block: () -> T): T {
        val task = FutureTask { block() }
        instrumentation.runOnMainSync(task)
        return task.get()
    }

    private fun intent(url: String) = Intent(Intent.ACTION_VIEW, Uri.parse(url))
        .addCategory(Intent.CATEGORY_BROWSABLE).setPackage(context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    private fun find(view: View): WebView? {
        if (view is WebView) return view
        if (view is ViewGroup) for (index in 0 until view.childCount) {
            find(view.getChildAt(index))?.let { return it }
        }
        return null
    }
    private fun evaluate(web: WebView, script: String): String? {
        val result = AtomicReference<String>()
        val latch = CountDownLatch(1)
        ui { web.evaluateJavascript(script) { result.set(it); latch.countDown() } }
        assertTrue("No WebView callback", latch.await(8, TimeUnit.SECONDS))
        return result.get()
    }

    @Test fun theWebViewReceivesBothColdAndWarmTitleLinks() {
        val movie = "primio://detail/movie/qa%3Amovie"
        val series = "primio://detail/series/qa%3Aseries"
        assertEquals(MainActivity::class.java.name, intent(movie).resolveActivity(context.packageManager)?.className)
        val activity = instrumentation.startActivitySync(intent(movie))
        try {
            val deadline = SystemClock.elapsedRealtime() + 30000
            while (ui { find(activity.window.decorView) } == null && SystemClock.elapsedRealtime() < deadline) {
                SystemClock.sleep(80)
            }
            val web = ui { find(activity.window.decorView)!! }
            fun expect(url: String) {
                val end = SystemClock.elapsedRealtime() + 20000
                while (SystemClock.elapsedRealtime() < end) {
                    evaluate(web, """if (window.__TAURI_INTERNALS__?.invoke) {
                        window.__TAURI_INTERNALS__.invoke('plugin:deep-link|get_current')
                          .then(v => window.__titleTest = v?.[0] === '$url');
                    }""")
                    SystemClock.sleep(100)
                    if (evaluate(web, "window.__titleTest === true") == "true") {
                        evaluate(web, "delete window.__titleTest")
                        return
                    }
                }
                fail("Missing synthetic target through the Tauri bridge: $url")
            }
            expect(movie)
            // Report only the local Vite filename, never a URL or its parameters.
            val asset = evaluate(web, """
                Array.from(document.scripts, tag => tag.src.split('/').pop())
                    .find(name => /^index-[a-zA-Z0-9_-]+\.js$/.test(name)) ?? ''
            """)?.trim('"').orEmpty()
            if (asset.matches(Regex("index-[a-zA-Z0-9_-]+\\.js"))) {
                android.util.Log.i("PrimioAudit", "qa_front asset=$asset")
            }
            ui { activity.startActivity(intent(series)) }
            expect(series)
            assertFalse(activity.isFinishing)
            assertSame(web, ui { find(activity.window.decorView) })
            val id = "qa-link-" + java.util.UUID.randomUUID()
            val notifications = context.getSystemService(NotificationManager::class.java)
            try {
                assertTrue(PrimioNotifications.post(context, id, "Test", "Test"))
                val end = SystemClock.elapsedRealtime() + 5000
                while (notifications.activeNotifications.none { it.id == id.hashCode() } && SystemClock.elapsedRealtime() < end) {
                    SystemClock.sleep(80)
                }
                val action = notifications.activeNotifications.single { it.id == id.hashCode() }.notification.contentIntent
                ui { action.send() }
                expect("primio://notifications")
            } finally {
                notifications.cancel(id.hashCode())
            }
        } finally {
            ui { activity.finish() }
        }
    }
}
