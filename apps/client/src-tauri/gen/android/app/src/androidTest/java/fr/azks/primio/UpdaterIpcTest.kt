package fr.azks.primio

import android.content.Intent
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
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

@RunWith(AndroidJUnit4::class)
class UpdaterIpcTest {
    @Test fun scannerReturnsOnlyTvReferencesThroughTheRealBridge() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        org.junit.Assume.assumeTrue(instrumentation.targetContext.checkSelfPermission(
            android.Manifest.permission.CAMERA) == android.content.pm.PackageManager.PERMISSION_GRANTED)
        org.junit.Assume.assumeFalse(PrimioStyle.television(instrumentation.targetContext))
        withBridge { _, evaluate, awaitValue ->
            val scanner = "com.journeyapps.barcodescanner.CaptureActivity"
            val scan = "window.__scan='pending'; window.__TAURI_INTERNALS__.invoke('scan_tv_code')" +
                ".then(r => window.__scan=r.status, () => window.__scan='failed')"
            // Start the real camera and close it without needing a TV or a signed-in account.
            val monitor = instrumentation.addMonitor(scanner, null, false)
            try {
                evaluate(scan)
                val camera = instrumentation.waitForMonitorWithTimeout(monitor, 10000)
                assertNotNull("Camera did not open", camera)
                SystemClock.sleep(1200)
                instrumentation.runOnMainSync { camera.finish() }
                awaitValue("window.__scan", "\"cancelled\"", 10000)
            } finally { instrumentation.removeMonitor(monitor) }
            val ref = java.util.UUID.randomUUID().toString()
            for ((raw, expected) in listOf("https://example.org/tv#$ref" to "invalid",
                "https://primio.azks.fr/tv#$ref" to "ok")) {
                val result = Intent().putExtra("SCAN_RESULT", raw).putExtra("SCAN_RESULT_FORMAT", "QR_CODE")
                val answer = android.app.Instrumentation.ActivityResult(android.app.Activity.RESULT_OK, result)
                val fake = instrumentation.addMonitor(scanner, answer, true)
                try {
                    evaluate(scan)
                    awaitValue("window.__scan", "\"$expected\"", 10000)
                } finally { instrumentation.removeMonitor(fake) }
            }
            evaluate("delete window.__scan")
        }
    }

    @Test fun castChooserCanBeDismissedWithoutLoadingMedia() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        org.junit.Assume.assumeTrue(com.google.android.gms.common.GoogleApiAvailability.getInstance()
            .isGooglePlayServicesAvailable(instrumentation.targetContext) == 0)
        withBridge { activity, _, _ ->
            val closed = CountDownLatch(1)
            val state = AtomicReference<PrimioCast.Result>()
            instrumentation.runOnMainSync {
                val sheet = PrimioCast.select(activity, "https://example.org/fixture.mp4", "Test", 25.0) {
                    state.set(it)
                    closed.countDown()
                }
                assertTrue("Cast picker missing", sheet?.isShowing == true)
                sheet?.dismiss()
            }
            assertTrue(closed.await(5, TimeUnit.SECONDS))
            assertEquals(PrimioCast.Result.CANCELLED, state.get())
        }
    }

    private fun withBridge(test: (android.app.Activity, (String) -> String, (String, String, Long) -> Unit) -> Unit) {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val activity = instrumentation.startActivitySync(
            Intent().setClassName(context, "fr.azks.primio.MainActivity")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
        fun findWebView(view: View): WebView? {
            if (view is WebView) return view
            if (view is ViewGroup) for (index in 0 until view.childCount) {
                findWebView(view.getChildAt(index))?.let { return it }
            }
            return null
        }
        val webView = AtomicReference<WebView>()
        instrumentation.runOnMainSync {
            webView.set(findWebView(activity.window.decorView))
        }
        assertNotNull("MainActivity WebView", webView.get())
        fun evaluate(script: String): String {
            val result = AtomicReference<String>()
            val latch = CountDownLatch(1)
            instrumentation.runOnMainSync {
                webView.get().evaluateJavascript(script) { value -> result.set(value); latch.countDown() }
            }
            assertTrue("WebView callback timed out", latch.await(5, TimeUnit.SECONDS))
            return result.get()
        }
        fun awaitValue(script: String, expected: String, timeout: Long) {
            val deadline = SystemClock.elapsedRealtime() + timeout
            while (SystemClock.elapsedRealtime() < deadline) {
                if (evaluate(script) == expected) return
                SystemClock.sleep(100)
            }
            fail("Expected $expected; got ${evaluate(script)}")
        }
        try {
            awaitValue("Boolean(window.__TAURI_INTERNALS__?.invoke)", "true", 20000)
            test(activity, ::evaluate, ::awaitValue)
        } finally {
            instrumentation.runOnMainSync { activity.finish() }
        }
    }

    @Test fun updaterCommandsReturnThroughTheRealWebViewBridge() = withBridge { activity, evaluate, awaitValue ->
        val context = activity.applicationContext
        try {
            assertTrue("Use an empty update cache", java.io.File(context.cacheDir, "updates").listFiles().isNullOrEmpty())
            evaluate("window.__updaterProbe = 'pending'; window.__TAURI_INTERNALS__.invoke('update_check').then(value => window.__updaterProbe = value === null ? 'current' : 'update-available', e => window.__updaterProbe = String(e));")
            awaitValue("window.__updaterProbe", "\"current\"", 45000)
            // Current release and an empty update cache: no installer or download is requested.
            // Both calls still construct and move the full command future through Android IPC.
            evaluate("window.__updaterProbe = 'pending'; window.__TAURI_INTERNALS__.invoke('update_download').then(() => window.__updaterProbe = 'unexpected-download', e => window.__updaterProbe = String(e));")
            awaitValue("window.__updaterProbe", "\"No update available\"", 45000)
            evaluate("window.__updaterProbe = 'pending'; window.__TAURI_INTERNALS__.invoke('update_install').then(() => window.__updaterProbe = 'unexpected-install', e => window.__updaterProbe = String(e));")
            awaitValue("window.__updaterProbe", "\"Download the update first\"", 20000)
            assertFalse(activity.isFinishing)
        } finally {
            evaluate("delete window.__updaterProbe")
        }
    }
}
