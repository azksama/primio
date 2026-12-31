package fr.azks.primio

import android.app.Activity
import android.content.Intent
import android.os.SystemClock
import android.view.View
import android.view.MotionEvent
import android.view.KeyEvent
import android.widget.ImageView
import android.view.ViewGroup
import android.view.inspector.WindowInspector
import android.widget.TextView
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

@RunWith(AndroidJUnit4::class)
class PlayerFlowTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private var activity: Activity? = null
    private var previousJournal: String? = null
    private var previousLanguage: String? = null

    @Before fun prepare() {
        previousLanguage = context.getSharedPreferences("primio-settings",0).getString("language",null)
        context.getSharedPreferences("primio-settings",0).edit().putString("language","fr").commit()
        System.loadLibrary("primio_lib")
        previousJournal = PrimioStore.read(context, "playerProgress")
        PrimioStore.write(context, "playerProgress", "{}")
    }

    @After fun restore() {
        activity?.let { current -> instrumentation.runOnMainSync { current.finish() } }
        instrumentation.waitForIdleSync()
        PrimioStore.write(context, "playerProgress", previousJournal ?: "{}")
        context.getSharedPreferences("primio-settings",0).edit().putString("language",previousLanguage).commit()
    }

    private fun start(position: Double = 0.0, automatic: Boolean = false, outro: Boolean = false, next: Boolean = true, multiTrack: Boolean = false, externalUrl: String = "", forceStyle: Boolean = false, previewFrame: Boolean = false, intro: Boolean = false, customFont: Boolean = false, segmentKind: String = "intro", secondSeason:Boolean=false, tools:Boolean=false, party:Boolean=false, handoff:Boolean=false) {
        val file = File(context.getExternalFilesDir(null), if(tools) "validation-tools.mkv" else if(previewFrame) "validation-preview.mp4" else if(multiTrack) "validation.mkv" else "validation.mp4")
        assertTrue("Run scripts/test-android-player.ps1 to install the video fixture", file.isFile)
        val episodes = JSONArray().put(JSONObject().put("id", "qa:1").put("title", "Premier épisode").put("season", 1).put("episode", 1))
            .put(JSONObject().put("id", "qa:2").put("title", "Deuxième épisode").put("season", 1).put("episode", 2))
        if(secondSeason)episodes.put(JSONObject().put("id","qa:3").put("title","Nouvelle saison").put("season",2).put("episode",1))
        val options = JSONObject().put("url", file.absolutePath).put("offline", true).put("title", "Validation du lecteur")
            .put("position", position).put("hardwareDecoding", false).put("cacheSizeGb", 0).put("reduceMotion", true)
            .put("subtitleFont", "serif").put("subtitleColor", "#F5DE93").put("subtitleOutline", 3).put("subtitleBackground", true)
            .put("episodes", episodes).put("currentVideoId", "qa:1").put("nextVideoId", if (next) "qa:2" else "")
            .put("autoNextEpisode", automatic).put("forceSubtitleStyle", forceStyle)
            .put("context", JSONObject().put("videoId", "qa:1").put("profileId", "qa"))
        if(handoff) options.put("allowEpisodeHandoff",true).put("mediaSession","episode-one")
        if(party) options.put("party", JSONObject().put("revision",1))
        if(tools)options.put("syncCues",true).put("chapterIntros",true).put("nightAudio",true)
        if(externalUrl.isNotBlank()) options.put("subtitles",JSONArray().put(JSONObject().put("url",externalUrl).put("lang","jpn")))
        if(intro) options.put("skipSegments",JSONArray().put(JSONObject().put("start",10).put("end",20).put("kind",segmentKind)))
        if(customFont){
            val directory=File(context.cacheDir,"qa-fonts").apply{mkdirs()}
            val font=File(directory,"cormorant.ttf")
            context.assets.open("fonts/cormorant-garamond.ttf").use{input->font.outputStream().use{input.copyTo(it)}}
            options.put("subtitleFont","custom").put("customFont",JSONObject().put("family","Cormorant Garamond Light").put("directory",directory.absolutePath).put("path",font.absolutePath))
        }
        if (outro) options.put("skipSegments", JSONArray().put(JSONObject().put("start", 10).put("end", 20).put("kind", "outro")))
        activity = instrumentation.startActivitySync(Intent(context, PlayerActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_MULTIPLE_TASK).putExtra("options", options.toString()))
    }

    private fun views(): List<View> {
        val found = mutableListOf<View>()
        fun visit(view: View) {
            if (view.isShown) found.add(view)
            if (view is ViewGroup) for (i in 0 until view.childCount) visit(view.getChildAt(i))
        }
        instrumentation.runOnMainSync { WindowInspector.getGlobalWindowViews().forEach(::visit) }
        return found
    }
    private fun find(label: String) = views().firstOrNull { it.contentDescription?.toString() == label || (it as? TextView)?.text?.toString() == label }
    private fun waitUntil(message: String, timeout: Long = 12000, predicate: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + timeout
        while (SystemClock.elapsedRealtime() < deadline) {
            if (predicate()) return
            SystemClock.sleep(100)
        }
        fail(message)
    }
    private fun click(label: String) {
        waitUntil("Missing visible control: $label") { find(label) != null }
        val target = find(label)!!
        instrumentation.runOnMainSync {
            // A sheet link exposes its label inside the actionable row.
            val action = generateSequence(target) { it.parent as? View }.first { it.isClickable }
            action.requestRectangleOnScreen(android.graphics.Rect(0, 0, action.width, action.height), true)
            assertTrue(action.performClick())
        }
    }
    private fun capture(name: String) {
        instrumentation.waitForIdleSync()
        SystemClock.sleep(350) // Allow the dialog/window transition to render before capture.
        val bitmap = instrumentation.uiAutomation.takeScreenshot() ?: return
        File(context.getExternalFilesDir(null), "$name.png").outputStream().use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
        bitmap.recycle()
    }
    private fun journal() = JSONObject(PrimioStore.read(context, "playerProgress") ?: "{}")
    private fun waitForNext() = waitUntil("No next episode request") { journal().optString("requestedVideoId") == "qa:2" }

    @Test fun watchPartyOverlay() {
        // A local file with no account or invitation. Feed snapshots at the native UI boundary.
        start(party = true)
        waitUntil("Player not ready") { playerState().optBoolean("loaded") }
        assertTrue("A party opens paused", playerState().optBoolean("paused"))
        val overlay = PlayerActivity::class.java.getDeclaredField("party").apply {
            isAccessible = true
        }.get(activity) as PartyOverlay
        val owner = JSONObject().put("id","a").put("name","Mina").put("host",true)
            .put("control",true).put("state","ready").put("eligible",true)
        val guest = JSONObject().put("id","b").put("name","Sam").put("state","choosing").put("eligible",true)
        val state = JSONObject().put("participants",JSONArray().put(owner).put(guest)).put("host",true)
            .put("me","a").put("count",2).put("readyCount",1).put("waiting",true)
        instrumentation.runOnMainSync { overlay.update(state) }
        waitUntil("No waiting panel") { find("En attente des participants") != null }
        capture("party-wait")
        guest.put("state","ready")
        state.put("readyCount",2).put("waiting",false)
        instrumentation.runOnMainSync { overlay.update(state) }
        assertFalse(overlay.showing)
        val title = find("VALIDATION DU LECTEUR")!!
        val close = find("Fermer")!!
        val left = IntArray(2)
        val start = IntArray(2)
        instrumentation.runOnMainSync { title.getLocationOnScreen(left); close.getLocationOnScreen(start) }
        assertTrue("Header overlaps close", left[0] >= start[0]+close.width)
        val line = JSONObject().put("name","Sam").put("author","b").put("sentAt",System.currentTimeMillis()).put("text","Vous êtes prêts ?")
        state.put("messages",JSONArray().put(line)).put("notices",JSONArray().put(line))
        instrumentation.runOnMainSync { overlay.update(state) }
        waitUntil("No bubble") { find("Vous êtes prêts ?") != null }
        capture("party-bubble")
        waitUntil("Bubble did not expire",6000) { find("Vous êtes prêts ?") == null }
        state.remove("notices")
        val reaction = JSONObject().put("id",1).put("emoji","🔥")
        state.put("canAdvance",true).put("reduceMotion",true).put("reactions", JSONArray().put(reaction).put(reaction))
        instrumentation.runOnMainSync { overlay.update(state) }
        waitUntil("No floating emoji") { find("🔥") != null }
        capture("party-reaction")
        waitUntil("Reaction did not expire",4000) { find("🔥") == null }
        instrumentation.runOnMainSync { overlay.update(state) }
        assertNull("A repeated snapshot replayed an emoji",find("🔥"))
        instrumentation.runOnMainSync { overlay.toggle.performClick() }
        waitUntil("Missing history") { find("Vous êtes prêts ?") != null }
        assertNull(find("😂"))
        val field = views().filterIsInstance<android.widget.EditText>().first()
        instrumentation.runOnMainSync { field.setText("Salut !") }
        capture("party-chat")
        click("Réagir")
        assertNotNull(find("😂"))
        click("Envoyer")
        assertTrue(field.text.isEmpty())
        click("Participants")
        assertNotNull(find("Épisode suivant"))
        click("Options · Sam")
        waitUntil("No delegation control") { find("Donner le contrôle") != null }
        capture("party-roster")
        click("Retirer")
        assertNotNull(find("Confirmer"))
        instrumentation.runOnMainSync { overlay.update(JSONObject().put("closed",true)) }
        assertFalse(overlay.showing)
    }

    @Test fun audioPriorityAndForcedSubtitles() {
        val options=JSONObject().put("language","fra").put("trackPolicy",JSONObject()
            .put("fallback","eng").put("third","jpn").put("region","fr").put("quality",true).put("description","avoid"))
        fun track(lang:String,title:String)=JSONObject().put("lang",lang).put("title",title).put("type","audio")
        val audio=listOf(track("fra","VFQ"),track("fre","VFF Audiodescription"),track("fr","VFF"),track("eng","Atmos"))
        assertSame(audio[2],TrackPolicy.audio(audio,options))
        assertSame(audio[3],TrackPolicy.audio(audio.takeLast(1)+track("jpn","VO"),options))
        val forced=JSONObject().put("lang","fre").put("title","Signs & Songs")
        val full=JSONObject().put("lang","fra").put("title","Français")
        assertSame(forced,TrackPolicy.subtitle(listOf(full,forced),"fr-CA","fra"))
        assertSame(full,TrackPolicy.subtitle(listOf(forced,full),"jpn","fra"))
        assertNull(TrackPolicy.subtitle(listOf(full),"fra","fra"))
    }
    @Test fun chatSignInTargetsTheBrowserAndReturnsToPrimio() {
        val uri = android.net.Uri.parse("https://auth.openai.com/")
        val browser = signInBrowser(context,uri)
        assertNotNull(browser.resolveActivity(context.packageManager))
        if (browser.action != Intent.ACTION_CHOOSER) {
            assertEquals(Intent.ACTION_VIEW,browser.action)
            assertNotNull(browser.getPackage())
            assertEquals(uri,browser.data)
            assertTrue(browser.hasCategory(Intent.CATEGORY_BROWSABLE))
        }
        assertTrue(runCatching { signInBrowser(context,android.net.Uri.parse("https://example.invalid/")) }.isFailure)
        val back = Intent(Intent.ACTION_VIEW,android.net.Uri.parse("primio://chatgpt-return"))
            .addCategory(Intent.CATEGORY_BROWSABLE).setPackage(context.packageName)
        assertEquals(MainActivity::class.java.name,back.resolveActivity(context.packageManager)?.className)
    }
    private fun checkAction(label:String) {
        waitUntil("Missing action: $label"){find(label)?.isLaidOut==true}
        val item=find(label)!!
        instrumentation.runOnMainSync {
            val row=generateSequence(item){it.parent as? View}.first{it.isClickable}
            val side=(48 * row.resources.displayMetrics.density).toInt()
            assertTrue("Small touch target: $label",row.width >= side && row.height >= side)
            assertTrue("No accessible label: $label",row.contentDescription?.contains(label)==true)
            if(item is TextView)assertTrue("Text clipped: $label",item.layout.height<=item.height)
        }
    }
    @Test fun timerAndAudioDelayAreAccessibleDuringPlayback(){
        start(multiTrack=true)
        waitUntil("Player not ready"){playerState().optBoolean("loaded")}
        click("Audio et sous-titres")
        waitUntil("Missing file picker"){find("Ouvrir un fichier de sous-titres")!=null}
        listOf("Minuteur","Décalage audio","Ouvrir un fichier de sous-titres").forEach(::checkAction)
        click("Minuteur")
        listOf("Désactivé","Fin de la lecture","Après deux épisodes","15 min","30 min","60 min").forEach(::checkAction)
        click("30 min")
        val opts=PlayerActivity::class.java.getDeclaredField("options").apply{isAccessible=true}.get(activity) as JSONObject
        waitUntil("Timer did not start"){opts.optJSONObject("sleepSession")?.optLong("until")?.let{it>System.currentTimeMillis()}==true}
        click("Audio et sous-titres")
        click("Décalage audio")
        listOf("− 50 ms","+ 50 ms","Réinitialiser").forEach(::checkAction)
        click("+ 50 ms")
        val options=PlayerActivity::class.java.getDeclaredField("options").apply{isAccessible=true}.get(activity) as JSONObject
        waitUntil("Shift not applied"){options.optInt("audioShift")==50}
        click("− 50 ms")
        waitUntil("Shift not reset"){options.optInt("audioShift")==0}
        click("− 50 ms")
        click("Réinitialiser")
        waitUntil("Reset not applied"){options.optInt("audioShift")==0}
    }
    @Test fun timingAndStreamInfo(){
        start(next=false,tools=true)
        waitUntil("Missing actual video width"){playerState().optJSONObject("info")?.optInt("width",0)?.let{it>0}==true}
        assertTrue(views().any{(it as? TextView)?.text?.contains("Fin à")==true})
        click("Informations du flux")
        waitUntil("No buffer row"){find("Tampon")!=null}
        val opts=PlayerActivity::class.java.getDeclaredField("options").apply{isAccessible=true}.get(activity) as JSONObject
        assertTrue(opts.optInt("audioSession")>0)
        assertEquals("intro",opts.optJSONArray("skipSegments")?.optJSONObject(0)?.optString("kind"))
    }
    @Test fun externalCaptionsFollowEmbeddedTrack(){
        start(next=false,tools=true)
        waitUntil("Missing video"){playerState().optBoolean("loaded")}
        val handle=playerHandle()
        val path=File(context.getExternalFilesDir(null),"validation-offset.srt").absolutePath
        instrumentation.runOnMainSync{
            val method=PlayerActivity::class.java.getDeclaredMethod("nativeCommand",Long::class.javaPrimitiveType,String::class.java)
            method.isAccessible=true
            method.invoke(activity,handle,JSONArray(listOf("sub-add",path,"select","External","eng")).toString())
        }
        waitUntil("External track not aligned",24500){
            val opts=PlayerActivity::class.java.getDeclaredField("options").apply{isAccessible=true}.get(activity) as JSONObject
            kotlin.math.abs(opts.optDouble("subtitleDelay",0.0)+1.3)<0.1
        }
    }

    @Test fun failedStreamClosesWithSessionAndNoSpuriousProgress() {
        val options = JSONObject().put("url", "http://127.0.0.1:1/unavailable.mkv")
            .put("position", 193.0).put("title", "Validation").put("mediaSession", "qa-missing")
            .put("hardwareDecoding", false).put("cacheSizeGb", 0).put("currentVideoId", "qa:1")
            .put("context", JSONObject().put("videoId", "qa:1").put("profileId", "qa").put("sessionId", "qa-missing"))
        activity = instrumentation.startActivitySync(Intent(context, PlayerActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_MULTIPLE_TASK).putExtra("options", options.toString()))
        waitUntil("Player did not hand off the failed stream") { journal().optBoolean("closed") }
        val value = journal()
        assertTrue(value.getBoolean("sourceFailed"))
        assertTrue(value.getJSONObject("context").getBoolean("sourceError"))
        assertEquals("qa-missing", value.getJSONObject("context").getString("sessionId"))
        assertEquals(0.0, value.getDouble("duration"), 0.0)
        assertFalse(value.optBoolean("autoPlay"))
    }

    @Test fun seekPreviewFollowsCursorWithoutSeekingUntilRelease() {
        start(previewFrame = true)
        waitUntil("Player did not load") { find("Audio et sous-titres") != null }
        click("Lecture ou pause")
        val timeline = views().filterIsInstance<PrimioTimeline>().single()
        val density = context.resources.displayMetrics.density
        val down = SystemClock.uptimeMillis()
        fun touch(action: Int, fraction: Float) {
            instrumentation.runOnMainSync {
                val x = 14 * density + (timeline.width - 28 * density) * fraction
                val event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, x, timeline.height / 2f, 0)
                timeline.dispatchTouchEvent(event)
                event.recycle()
            }
            instrumentation.waitForIdleSync()
        }
        touch(MotionEvent.ACTION_DOWN, .25f)
        waitUntil("Preview frame did not load") { views().filterIsInstance<ImageView>().any { it.drawable != null } }
        val preview = views().filterIsInstance<ImageView>().first { it.drawable != null }.parent as View
        val first = IntArray(2)
        instrumentation.runOnMainSync { preview.getLocationOnScreen(first) }
        touch(MotionEvent.ACTION_MOVE, .7f)
        val moved = IntArray(2); val track = IntArray(2)
        instrumentation.runOnMainSync { preview.getLocationOnScreen(moved); timeline.getLocationOnScreen(track) }
        assertTrue("Preview must move with the cursor", moved[0] > first[0])
        assertTrue("Image and time must remain above the track", moved[1] + preview.height < track[1] + timeline.height / 2)
        val cursorX = track[0] + 14 * density + (timeline.width - 28 * density) * .7f
        assertTrue("Preview must be centered on the cursor", kotlin.math.abs(moved[0] + preview.width / 2f - cursorX) < 2 * density)
        waitUntil("Updated preview frame did not load") { views().filterIsInstance<ImageView>().any { it.drawable != null } }
        capture("native-seek-preview")
        touch(MotionEvent.ACTION_UP, .7f)
        waitUntil("Preview must hide after seeking") { !preview.isShown }
    }

    @Test fun episodeDrawerAndAudioPlacement() {
        start()
        waitUntil("Player did not load") { find("Audio et sous-titres") != null }
        val audio = find("Audio et sous-titres")!!
        val point = IntArray(2)
        instrumentation.runOnMainSync { audio.getLocationOnScreen(point) }
        assertTrue("Audio must be on the right", point[0] > context.resources.displayMetrics.widthPixels / 2)
        assertTrue("Audio must be at the bottom", point[1] > context.resources.displayMetrics.heightPixels / 2)
        click("Lecture ou pause")
        capture("native-player")
        click("Choisir un épisode")
        waitUntil("Episode drawer did not open") { find("2. Deuxième épisode") != null }
        capture("native-episodes")
        assertNull("One season must not have a selector", find("Saison 1  ⌄"))
        click("2. Deuxième épisode")
        assertNotNull(find("Épisode 2"))
        click("Regarder")
        waitForNext()
        assertFalse("Manual episode selection must open sources", journal().getBoolean("autoPlay"))
    }

    private fun seekTo(seconds:Double){
        val timeline=views().filterIsInstance<PrimioTimeline>().single()
        val duration=playerState().optDouble("duration")
        instrumentation.runOnMainSync{timeline.onSeek((seconds/duration).toFloat(),true)}
        waitUntil("Seek did not settle"){kotlin.math.abs(playerState().optDouble("position")-seconds)<.2}
    }
    @Test fun seasonSelectorStaysBesideEpisodeHeading() {
        start(secondSeason=true)
        waitUntil("Player did not load"){find("Lecture ou pause")!=null}
        click("Lecture ou pause")
        click("Choisir un épisode")
        waitUntil("Season selector missing"){find("Saison 1")!=null}
        val selector=find("Saison 2")!!;val title=find("Saison 1")!!
        val a=IntArray(2);val b=IntArray(2)
        instrumentation.runOnMainSync{title.getLocationOnScreen(a);selector.getLocationOnScreen(b)}
        assertTrue("Season follows Episodes on the right",b[0]>=a[0]+title.width)
        assertTrue("Season shares the header row",kotlin.math.abs(a[1]+title.height/2-b[1]-selector.height/2)<PrimioStyle.dp(context,4))
        capture("native-season-header")
        click("Saison 2")
        waitUntil("Selected season must filter episodes"){find("1. Nouvelle saison")!=null}
        assertNull(find("2. Deuxième épisode"))
        click("1. Nouvelle saison")
        waitUntil("Episode selection must preserve the episode id"){journal().optString("requestedVideoId")=="qa:3"}
    }
    @Test fun segmentWarningsPrecedeStartAndFollowPausedVideo() {
        for((kind,label) in listOf("intro" to "Passer l’intro","recap" to "Passer le récap","outro" to "Passer le générique")){
            // WindowInspector also sees the outgoing activity. Finish that
            // case before looking up the pause button in the next window.
            activity?.let { previous ->
                instrumentation.runOnMainSync { previous.finish() }
                waitUntil("Previous segment player did not close") { previous.isDestroyed }
            }
            start(position=7.5,next=false,intro=true,segmentKind=kind)
            waitUntil("Missing player controls"){find("Lecture ou pause")!=null}
            click("Lecture ou pause")
            waitUntil("Player must pause"){playerState().optBoolean("paused")}
            // The warning and the later skip action share a caption, but only
            // the warning announces a cancellable countdown.
            fun shortcut() = views().filterIsInstance<PrimioShortcut>().singleOrNull { it.text.toString() == label }
            waitUntil("Missing pre-segment warning") {
                shortcut()?.contentDescription?.startsWith("$label, ") == true
            }
            assertTrue(playerState().optDouble("position") < 10)
            val timer = shortcut()!!
            val progress = timer.fraction
            assertTrue(progress > 0f && progress <= 1f)
            SystemClock.sleep(550)
            assertSame(timer, shortcut())
            assertEquals("Paused playback must freeze the countdown", progress, timer.fraction, .01f)
            capture("native-"+kind+"-warning")
            seekTo(12.0)
            waitUntil("Skip must be available immediately inside the segment") {
                shortcut()?.let { it !== timer && it.isClickable } == true
            }
            assertFalse(timer.isShown)
            capture("native-"+kind+"-skip")
            click(label)
            waitUntil("Segment was not skipped"){playerState().optDouble("position")>=19.5}
        }
    }
    @Test fun mediaKeysRespectPauseAndExposeStudyControlsWithoutReplacingPlayback() {
        start(position = 5.0, next = false, multiTrack = true)
        waitUntil("Player not running") { playerState().optBoolean("loaded") && !playerState().optBoolean("paused") }
        val handle = playerHandle()
        fun press(key: Int) {
            instrumentation.runOnMainSync {
                assertTrue(activity!!.onKeyDown(key, KeyEvent(KeyEvent.ACTION_DOWN, key)))
            }
        }
        press(KeyEvent.KEYCODE_MEDIA_PAUSE)
        waitUntil("Pause key did not pause playback") { playerState().optBoolean("paused") }
        press(KeyEvent.KEYCODE_MEDIA_PAUSE)
        press(KeyEvent.KEYCODE_MEDIA_PLAY)
        waitUntil("Play key did not resume playback") { !playerState().optBoolean("paused") }
        press(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE)
        waitUntil("Toggle key did not pause playback") { playerState().optBoolean("paused") }
        click("Audio et sous-titres")
        click("Mode apprentissage")
        waitUntil("Missing study controls") {
            find("Deuxième piste de sous-titres") != null && find("Répéter une réplique") != null
        }
        assertEquals(handle, playerHandle())
        assertTrue(playerState().optBoolean("paused"))
    }

    @Test fun stationaryHoldDoublesSpeedUntilReleaseOrCancel() {
        start(position=5.0,next=false)
        waitUntil("Player not running"){playerState().optBoolean("loaded")&&!playerState().optBoolean("paused")}
        val root=views().filterIsInstance<android.widget.FrameLayout>().first{it.childCount>1&&it.getChildAt(0) is android.view.SurfaceView}
        val layer=root.getChildAt(1)
        val before=playerState().getDouble("speed")
        for (end in listOf(MotionEvent.ACTION_UP,MotionEvent.ACTION_CANCEL)) {
            val down=SystemClock.uptimeMillis()
            fun touch(action:Int){instrumentation.runOnMainSync{
                val e=MotionEvent.obtain(down,SystemClock.uptimeMillis(),action,layer.width*.4f,layer.height*.32f,0)
                layer.dispatchTouchEvent(e);e.recycle()
            }}
            touch(MotionEvent.ACTION_DOWN)
            waitUntil("Hold must play at 2x"){playerState().optDouble("speed")==2.0}
            if(end==MotionEvent.ACTION_UP)capture("native-speed-hold")
            touch(end)
            waitUntil("Release must restore the prior speed"){playerState().optDouble("speed")==before}
            assertFalse(playerState().optBoolean("paused"))
        }
    }

    @Test fun horizontalHoldSeeksPreciselyWithoutOtherControls() {
        start(position=8.0,next=false)
        waitUntil("Player did not load"){find("Lecture ou pause")!=null}
        click("Lecture ou pause");waitUntil("Player must pause"){playerState().optBoolean("paused")}
        val before=playerState().optDouble("position")
        val root=views().filterIsInstance<android.widget.FrameLayout>().first{it.childCount>1&&it.getChildAt(0) is android.view.SurfaceView}
        val layer=root.getChildAt(1);val down=SystemClock.uptimeMillis();val d=context.resources.displayMetrics.density
        fun touch(action:Int,delta:Float){instrumentation.runOnMainSync{
            val e=MotionEvent.obtain(down,SystemClock.uptimeMillis(),action,layer.width*.4f+delta*d,layer.height*.32f,0)
            layer.dispatchTouchEvent(e);e.recycle()
        };instrumentation.waitForIdleSync()}
        touch(MotionEvent.ACTION_DOWN,0f);SystemClock.sleep(400);touch(MotionEvent.ACTION_MOVE,24f)
        assertNull("Hide transport controls while dragging",find("Lecture ou pause"))
        assertNull("Hide source action while dragging",find("Source"))
        assertNotNull(find("Position de lecture"));capture("native-horizontal-seek")
        touch(MotionEvent.ACTION_UP,24f)
        waitUntil("Release must seek exactly three seconds forward"){kotlin.math.abs(playerState().optDouble("position")-kotlin.math.round(before+3))<.2}
        assertTrue(playerState().optBoolean("paused"))
        waitUntil("Restore controls"){find("Lecture ou pause")!=null}
        click("Fermer")
        waitUntil("Close must finish rather than enter PiP"){activity!!.isFinishing}
    }

    @Test fun customFontReachesTheNativeSubtitleRenderer() {
        start(next=false,customFont=true,forceStyle=true,multiTrack=true)
        waitUntil("Custom font was not selected by libass"){playerState().optString("subtitleFont")=="Cormorant Garamond Light"}
        click("Audio et sous-titres")
        click("Style des sous-titres")
        assertNotNull(find("Cormorant Garamond Light"))
        capture("native-custom-font")
    }

    @Test fun offersNextInFinalThirtySecondsWithoutAutoSkipping() {
        start()
        waitUntil("No final thirty-second proposal") { find("Épisode suivant") != null }
        assertEquals("A proposal must not change the episode", "", journal().optString("requestedVideoId"))
        assertFalse(activity!!.isFinishing)
        capture("native-next-episode")
        click("Épisode suivant")
        waitForNext()
        assertTrue(journal().getBoolean("autoPlay"))
        assertEquals(journal().getDouble("duration"), journal().getDouble("position"), .1)
    }

    @Test fun nextKeepsPlayerUntilMatchingLaunch() {
        start(position = 12.0, handoff = true)
        val first = activity as PlayerActivity
        val next = PlayerLaunch.options(first.intent).put("mediaSession", "episode-two")
            .put("currentVideoId", "qa:2").put("nextVideoId", "").put("position", 0.0)
            .put("url", File(context.getExternalFilesDir(null), "validation-preview.mp4").absolutePath)
            .put("context", JSONObject().put("videoId", "qa:2").put("profileId", "qa"))
        waitUntil("Next action missing") { find("Épisode suivant") != null }
        val handle = playerHandle()
        val tap = SystemClock.elapsedRealtime()
        click("Épisode suivant")
        waitForNext()
        val request = journal()
        assertTrue(request.getBoolean("autoPlay"))
        assertEquals("qa:1", request.getJSONObject("context").getString("videoId"))
        assertEquals(request.getDouble("duration"), request.getDouble("position"), .1)
        val ready = SystemClock.elapsedRealtime()
        instrumentation.runOnMainSync {
            assertFalse(first.isFinishing)
            assertFalse(first.isInPictureInPictureMode)
            assertNull(PlayerActivity.waitingFor(JSONObject(next.toString()).put("currentVideoId", "qa:3")))
            assertSame(first, PlayerActivity.waitingFor(next))
            val withHeaders = JSONObject(next.toString()).put("headers", JSONObject().put("Accept", "video/*"))
            assertFalse(first.advanceEpisode(withHeaders, Intent()))
            assertFalse(first.advanceEpisode(JSONObject(next.toString()).put("position", 20.0), Intent()))
            PlayerLaunch.start(first, next)
            assertTrue(PlayerLaunch.options(first.intent).optBoolean("continuingEpisode"))
        }
        val issued = SystemClock.elapsedRealtime()
        val loaded = PlayerActivity::class.java.getDeclaredField("loaded").apply { isAccessible = true }
        waitUntil("Second video not loaded") { loaded.getBoolean(first) }
        val elapsed = SystemClock.elapsedRealtime() - tap
        instrumentation.sendStatus(2, android.os.Bundle().apply {
            putLong("tapToLoadedMs", elapsed)
            putLong("requestMs", ready - tap)
            putLong("switchMs", issued - ready)
        })
        assertEquals("Decoder handle must survive the transition", handle, playerHandle())
        assertTrue("Previous time was reused", playerState().getDouble("position") < 5)
        val deadline = SystemClock.elapsedRealtime() + 6000L
        var state = playerState()
        while (state.optDouble("position", 0.0) <= 0.15 && SystemClock.elapsedRealtime() < deadline) {
            SystemClock.sleep(100)
            state = playerState()
        }
        assertTrue("Second video did not start playing (paused=" + state.optBoolean("paused") +
            ", buffering=" + state.optBoolean("buffering") + ", loaded=" + state.optBoolean("loaded") +
            ", duration=" + state.optDouble("duration") + ", position=" + state.optDouble("position") + ")",
            state.optDouble("position") > 0.15)
        instrumentation.sendStatus(2, android.os.Bundle().apply { putLong("tapToPlayingMs", SystemClock.elapsedRealtime()-tap) })
        instrumentation.runOnMainSync {
            PlayerActivity.updateSession(JSONObject().put("session", "episode-one").put("releaseEpisode", true))
            assertFalse(first.isFinishing)
            first.finish()
        }
        waitUntil("Second episode progress missing") {
            journal().optJSONObject("context")?.optString("videoId") == "qa:2"
        }
        assertEquals("", journal().optString("requestedVideoId"))
    }

    @Test fun nextRevealsPickerOnlyOnMatchingFallback() {
        start(handoff = true)
        click("Épisode suivant")
        waitForNext()
        instrumentation.runOnMainSync {
            val release = JSONObject().put("releaseEpisode", true)
            PlayerActivity.updateSession(release.put("session", "other"))
            assertFalse(activity!!.isFinishing)
            PlayerActivity.updateSession(release.put("session", "episode-one"))
            assertTrue(activity!!.isFinishing)
        }
    }

    @Test fun outroAutomaticallyRequestsNextEpisode() {
        start(position = 8.0, automatic = true, outro = true)
        waitForNext()
        assertTrue(journal().getBoolean("autoPlay"))
        // requestEpisode writes the journal just before calling finish().
        // Check the activity after that main-thread callback returns.
        var finishing = false
        instrumentation.runOnMainSync { finishing = activity!!.isFinishing }
        assertTrue("Automatic outro did not close the player", finishing)
    }

    @Test fun endOfFileAutomaticallyRequestsNextEpisode() {
        start(position = 31.0, automatic = true)
        waitForNext()
        assertTrue(journal().getBoolean("autoPlay"))
    }

    @Test fun finalEpisodeDoesNotOfferANonexistentSuccessor() {
        start(position = 30.0, automatic = true, next = false)
        waitUntil("Final episode did not finish") { activity!!.isFinishing }
        assertEquals("", journal().optString("requestedVideoId"))
    }
    private fun playerState():JSONObject {
        var result=JSONObject()
        instrumentation.runOnMainSync {
            val field=PlayerActivity::class.java.getDeclaredField("last").apply{isAccessible=true}
            result=JSONObject((field.get(activity) as JSONObject).toString())
        }
        return result
    }
    private fun playerHandle():Long {
        var result=0L
        instrumentation.runOnMainSync {result=PlayerActivity::class.java.getDeclaredField("handle").apply{isAccessible=true}.getLong(activity)}
        return result
    }
    private fun selectedTrack(type:String,title:String)=playerState().optJSONArray("tracks")?.let{tracks->
        (0 until tracks.length()).map{tracks.getJSONObject(it)}.any{it.optString("type")==type&&it.optString("title")==title&&it.optBoolean("selected")}
    }?:false
    private fun chooseTrack(title:String){
        click("Audio et sous-titres")
        waitUntil("Missing track $title"){views().any{it.contentDescription?.contains(title)==true}}
        val view=views().first{it.contentDescription?.contains(title)==true}
        instrumentation.runOnMainSync{assertTrue(view.performClick())}
    }
    @Test fun subtitleStyleCanBeOverriddenWithoutReloading() {
        start(position=8.0,next=false,multiTrack=true,forceStyle=true)
        waitUntil("Player did not load"){find("Lecture ou pause")!=null}
        click("Lecture ou pause")
        waitUntil("Player did not pause"){playerState().optBoolean("paused")}
        assertEquals("force",playerState().optString("subtitleStyle"))
        val handle=playerHandle();val position=playerState().getDouble("position")
        click("Audio et sous-titres")
        waitUntil("Style link missing") { (find("Style des sous-titres")?.height ?: 0) > 0 }
        val settings = find("Style des sous-titres")!!
        val delay = find("Décalage des sous-titres")!!
        instrumentation.runOnMainSync {
            val sheet = settings.rootView
            val location = IntArray(2)
            sheet.getLocationOnScreen(location)
            val bounds = activity!!.windowManager.currentWindowMetrics.bounds
            assertTrue("Sheet must stay inside the left player edge", location[0] >= bounds.left)
            assertTrue("Sheet must stay inside the right player edge", location[0] + sheet.width <= bounds.right)
            assertTrue("Sheet must stay inside the bottom player edge", location[1] + sheet.height <= bounds.bottom)
            val settingsRow = settings.parent as View
            val delayRow = delay.parent as View
            assertTrue("Style settings need a full touch target", settingsRow.height >= PrimioStyle.dp(context, 48))
            assertTrue("Style and delay rows must not overlap", settingsRow.bottom < delayRow.top)
        }
        capture("native-audio-sheet")
        click("Style des sous-titres")
        // The segmented control applies changes in place, keeping the sheet open.
        for ((label, mode) in listOf("Style intégré" to "no", "Style Primio" to "force")) {
            click(label)
            waitUntil("Missing selected style") { find(label)?.isSelected == true }
            waitUntil("Style did not apply"){playerState().optString("subtitleStyle")==mode}
            assertEquals(handle,playerHandle())
            assertEquals(position,playerState().getDouble("position"),.5)
        }
        capture("native-style-override")
    }
    @Test fun expiresOnlyUnwatchedCompletedDownloadsInTheRightProfile() {
        val prefs=context.getSharedPreferences("primio-downloads",0)
        val originalItems=prefs.getString("items",null)
        val originalPolicies=PrimioStore.read(context,"downloadPolicies")
        val manager=context.getSystemService(android.content.Context.DOWNLOAD_SERVICE) as android.app.DownloadManager
        val root=context.getExternalFilesDir(android.os.Environment.DIRECTORY_MOVIES)!!
        val ids=mutableListOf<Long>();val files=mutableListOf<File>()
        val items=JSONObject();val now=System.currentTimeMillis()
        fun item(age:Long,watched:Boolean=false,profile:String="qa",playing:Boolean=false):String{
            val id=java.util.UUID.randomUUID().toString();val file=File(root,"$id.media");File(context.getExternalFilesDir(null),"validation.mp4").copyTo(file);files.add(file)
            @Suppress("DEPRECATION") val downloadId=manager.addCompletedDownload("QA cleanup","QA cleanup",false,"video/mp4",file.absolutePath,file.length(),true)
            ids.add(downloadId)
            items.put(id,JSONObject().put("id",id).put("downloadId",downloadId).put("completedAt",now-age).put("watched",watched).put("meta",JSONObject().put("accountId","qa").put("profileId",profile).put("videoId",id).put("meta",JSONObject().put("type","movie"))))
            if(playing)DownloadStore.playingId=id
            return id
        }
        try{
            val expired=item(8*86400000L);val seen=item(8*86400000L,true);val recent=item(86400000L);val other=item(8*86400000L,profile="other");val playing=item(8*86400000L,playing=true)
            prefs.edit().putString("items",items.toString()).commit()
            PrimioStore.write(context,"downloadPolicies",JSONObject().put("qa",JSONArray().put(JSONObject().put("id","qa").put("days",7))).toString())
            val remaining=DownloadStore(context).list();val keys=(0 until remaining.length()).map{remaining.getJSONObject(it).getString("id")}
            assertFalse(keys.contains(expired));assertFalse(File(root,"$expired.media").exists())
            assertTrue(keys.containsAll(listOf(seen,recent,other,playing)))
            assertFalse(DownloadStore.shouldExpire("downloading",now-8*86400000L,7,false,false,now))
            assertFalse(DownloadStore.shouldExpire("complete",now-8*86400000L,0,false,false,now))
        }finally{
            DownloadStore.playingId="";ids.forEach{manager.remove(it)};files.forEach{it.delete()}
            prefs.edit().putString("items",originalItems).commit();PrimioStore.write(context,"downloadPolicies",originalPolicies?:"{}")
        }
    }

    @Test fun audioAndSubtitlesPreserveTheMediaAndPosition() {
        val server=java.net.ServerSocket(0,4,java.net.InetAddress.getByName("127.0.0.1"))
        val requests=java.util.concurrent.atomic.AtomicInteger()
        val body="1\n00:00:00,000 --> 00:00:32,000\nPrimio external subtitle\n".toByteArray()
        val thread=Thread {
            try {while(!server.isClosed){server.accept().use{socket->
                val reader=socket.getInputStream().bufferedReader();while(!reader.readLine().isNullOrEmpty()){}
                requests.incrementAndGet()
                socket.getOutputStream().write(("HTTP/1.1 200 OK\r\nContent-Type: application/x-subrip\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n").toByteArray()+body)
            }}}catch(_:java.io.IOException){}
        }.apply{isDaemon=true;start()}
        try {
            start(position=8.0,next=false,multiTrack=true,externalUrl="http://127.0.0.1:${server.localPort}/sub.srt")
            waitUntil("Player did not load"){find("Lecture ou pause")!=null}
            click("Lecture ou pause")
            waitUntil("Player did not pause"){playerState().optBoolean("paused")}
            val handle=playerHandle();val position=playerState().getDouble("position")
            assertEquals("Embedded subtitle style must be the default","no",playerState().optString("subtitleStyle"))
            assertEquals("External subtitles must load on demand",0,requests.get())
            chooseTrack("QA Audio French")
            waitUntil("Audio did not switch"){selectedTrack("audio","QA Audio French")}
            chooseTrack("QA Subtitle French")
            waitUntil("Subtitle did not switch"){selectedTrack("sub","QA Subtitle French")}
            chooseTrack("Japonais")
            waitUntil("External subtitle did not load"){requests.get()>0&&selectedTrack("sub","jpn")}
            val loadedRequests=requests.get()
            click("Audio et sous-titres");click("Désactivés")
            chooseTrack("Japonais")
            waitUntil("External subtitle did not reselect"){selectedTrack("sub","jpn")}
            assertEquals("Do not download an already loaded subtitle again",loadedRequests,requests.get())
            assertEquals("Do not replace the mpv instance",handle,playerHandle())
            assertEquals("Track changes must preserve playback position",position,playerState().getDouble("position"),.5)
            capture("native-track-switch")
        }finally{server.close();thread.join(1000)}
    }

    @Test fun localNotificationsDeliverOnceAndIgnoreFutureEpisodes() {
        assertTrue("Grant notification permission before this test",PrimioNotifications.allowed(context))
        val previous=PrimioStore.read(context,"notificationConfig")
        val manager=context.getSystemService(android.app.NotificationManager::class.java)
        val now=System.currentTimeMillis()
        val profile="qa-$now"
        val scope="local:$profile"
        val originalState=PrimioStore.read(context,"state")
        val originalSession=PrimioStore.read(context,"session")
        check(JSONObject(originalSession?:"{}").optString("token").isEmpty()){"Use a signed-out emulator"}
        val entries=JSONArray()
            .put(JSONObject().put("id","released").put("title",scope).put("body","New episode").put("at",now-1000))
            .put(JSONObject().put("id","future").put("title",scope+"-future").put("body","Later episode").put("at",now+86400000))
        val config=JSONObject().put("scope",scope).put("episodes",true).put("updates",false).put("since",now-2000).put("entries",entries)
        try {
            PrimioStore.write(context,"state",JSONObject().put("activeProfileId",profile)
                .put("settings",JSONObject().put("episodeNotifications",true)).toString())
            PrimioStore.write(context,"session",JSONObject().put("token","").put("email","").toString())
            PrimioNotifications.configure(context,config.toString())
            waitUntil("Local notification was not delivered",20000){manager.activeNotifications.any{it.notification.extras.getString("android.title")==scope}}
            val first=manager.activeNotifications.single{it.notification.extras.getString("android.title")==scope}
            waitUntil("Worker did not finish"){androidx.work.WorkManager.getInstance(context).getWorkInfosForUniqueWork("primio-notifications-now").get().let{it.isNotEmpty()&&it.all{w->w.state.isFinished}}}
            PrimioNotifications.configure(context,config.toString())
            waitUntil("Second worker did not finish"){androidx.work.WorkManager.getInstance(context).getWorkInfosForUniqueWork("primio-notifications-now").get().let{it.isNotEmpty()&&it.all{w->w.state.isFinished}}}
            assertEquals("Do not post future releases",1,manager.activeNotifications.count{it.notification.extras.getString("android.title")?.startsWith(scope)==true})
            assertEquals("Do not repost the same episode",first.postTime,manager.activeNotifications.single{it.id==first.id}.postTime)
            manager.cancel(first.id)
        }finally{
            for((key,value) in mapOf("state" to originalState,"session" to originalSession)){
                if(value!=null)PrimioStore.write(context,key,value)
                else context.getSharedPreferences("primio-vault",0).edit().remove(key).commit()
            }
            PrimioNotifications.configure(context,previous?:JSONObject().put("episodes",false).put("updates",false).toString())
            val seen=context.getSharedPreferences("primio-notification-seen",0)
            val id=java.security.MessageDigest.getInstance("SHA-256").digest("$scope:released".toByteArray()).joinToString(""){"%02x".format(it)}
            seen.edit().remove(id).commit()
        }
    }

    @Test fun backKeepsUnfinishedVideoPlayingInPip() {
        start(next=false)
        waitUntil("Player did not load") { find("Audio et sous-titres") != null }
        instrumentation.sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK)
        waitUntil("Back did not enter PiP") { activity!!.isInPictureInPictureMode }
        val before=journal().optDouble("position",0.0)
        waitUntil("Playback stopped in PiP") { journal().optDouble("position",0.0)>before+1 }
        assertFalse(activity!!.isFinishing)
        assertNull(find("Audio et sous-titres"))
        capture("native-pip-back")
    }
    @Test fun homeKeepsUnfinishedVideoPlayingInPip() {
        start(next=false)
        waitUntil("Player did not load") { find("Audio et sous-titres") != null }
        instrumentation.uiAutomation.executeShellCommand("input keyevent KEYCODE_HOME").close()
        waitUntil("Home did not enter PiP") { activity!!.isInPictureInPictureMode }
        val before=journal().optDouble("position",0.0)
        waitUntil("Playback stopped in PiP") { journal().optDouble("position",0.0)>before+1 }
        capture("native-pip-home")
    }
    @Test fun backClosesVideoAfterOutroWithoutPip() {
        start(position=11.0,outro=true,next=false)
        waitUntil("Player did not load") { find("Audio et sous-titres") != null }
        instrumentation.sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK)
        waitUntil("Outro should close on back") { activity!!.isFinishing }
        assertFalse(activity!!.isInPictureInPictureMode)
    }
    @Test fun openingAnotherVideoClosesThePreviousPipPlayer() {
        start(next=false)
        waitUntil("Player did not load") { find("Audio et sous-titres") != null }
        val previous=activity!!
        instrumentation.sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK)
        waitUntil("Back did not enter PiP") { previous.isInPictureInPictureMode }
        start(next=false)
        waitUntil("Second player did not load") { find("Audio et sous-titres") != null }
        assertTrue("Previous PiP must close",previous.isFinishing)
        assertFalse(activity!!.isInPictureInPictureMode)
    }

}
