package fr.azks.primio

import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import android.os.*
import android.content.Context
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.media.*
import android.view.*
import android.widget.*
import android.util.Base64
import org.json.*
import java.io.File
import java.security.KeyStore
import java.util.Locale
import kotlin.math.*

class PlayerActivity:ComponentActivity(),SurfaceHolder.Callback,PrimioThemeOwner {
 override val primioTheme:JSONObject? get()=if(::options.isInitialized)options.optJSONObject("theme") else null
 override var fixedPalette:PrimioPalette?=null
  private set
 companion object {
  private var active:java.lang.ref.WeakReference<PlayerActivity>?=null
  private var opening=""
  private val pending=mutableListOf<JSONObject>()
  // startActivity can return before onCreate. Buffer only the two optional replies
  // for the pending session, and never apply them to the previous player.
  fun openingSession(id:String){opening=id;pending.clear()}
  // Only a matching handoff may reuse the foreground player as its launch
  // context. Keep the two episodes' playback handles and progress separate.
  fun waitingFor(next:JSONObject):PlayerActivity? {
   val player=active?.get()?:return null
   if(!player.holdingEpisode||player.isFinishing||player.isDestroyed||
      player.requestedVideoId!=next.optString("currentVideoId"))return null
   val from=player.options.optJSONObject("context")?:return null
   val to=next.optJSONObject("context")?:return null
   return player.takeIf { from.optString("profileId")==to.optString("profileId") &&
    from.optString("accountId")==to.optString("accountId") && from.optJSONObject("meta")?.optString("id")==to.optJSONObject("meta")?.optString("id") }
  }
  fun updateSession(update:JSONObject){
   val session=update.optString("session")
   if(session.isBlank())return
   if(session==opening){if(pending.size<2)pending.add(update);return}
   val player=active?.get()?:return
   if(player.isFinishing||player.options.optString("mediaSession")!=session)return
   if(update.optBoolean("releaseEpisode")){
    if(player.holdingEpisode)player.finish()
    return
   }
   player.applyMediaUpdate(update)
  }
 }
 private var chapters=JSONArray()
 private var supplied:JSONArray?=null
 private val recentLines=mutableListOf<Pair<Double,String>>()
 private fun mergeSkips(){
  val list=supplied?:JSONArray()
  val merged=JSONArray()
  for(i in 0 until list.length())merged.put(list.getJSONObject(i))
  for(i in 0 until chapters.length()){
   val c=chapters.getJSONObject(i)
   if((0 until list.length()).none{j->
      val s=list.getJSONObject(j)
      s.optString("kind")==c.optString("kind") || (s.optDouble("start")<c.optDouble("end") && s.optDouble("end")>c.optDouble("start"))
   })merged.put(c)
  }
  options.put("skipSegments",merged)
  val ending=(0 until chapters.length()).map{chapters.getJSONObject(it)}.firstOrNull{it.optString("kind")=="outro"}
  options.optJSONObject("context")?.put("chapterOutro",ending?.opt("start"))
 }
 private var enhancer:android.media.audiofx.AudioEffect?=null
 private fun prepareNightAudio(){
  val session=(getSystemService(Context.AUDIO_SERVICE) as AudioManager).generateAudioSessionId()
  if(session<=0)return
  options.put("audioSession",session)
  if(options.optBoolean("nightAudio"))applyNormalization(true)
 }
 @android.annotation.TargetApi(28)
 private fun compressor(session:Int):android.media.audiofx.AudioEffect{
  val config=android.media.audiofx.DynamicsProcessing.Config.Builder(
   android.media.audiofx.DynamicsProcessing.VARIANT_FAVOR_TIME_RESOLUTION,2,false,0,true,1,false,0,true)
   .setLimiterAllChannelsTo(android.media.audiofx.DynamicsProcessing.Limiter(true,true,0,2f,120f,20f,-1f,0f)).build()
  config.setMbcBandAllChannelsTo(0,android.media.audiofx.DynamicsProcessing.MbcBand(true,20000f,10f,250f,4f,-20f,6f,-80f,1f,0f,6f))
  return android.media.audiofx.DynamicsProcessing(0,session,config)
 }
 private fun applyNormalization(active:Boolean){
  enhancer?.release();enhancer=null
  options.put("nightAudio",false)
  if(!active)return
  val session=options.optInt("audioSession")
  if(session<=0)return
  try{
   enhancer=if(android.os.Build.VERSION.SDK_INT>=28)try{compressor(session)}catch(_:RuntimeException){null} else null
   if(enhancer==null)enhancer=android.media.audiofx.LoudnessEnhancer(session).apply{setTargetGain(400)}
   enhancer?.enabled=true
   options.put("nightAudio",enhancer?.enabled==true)
  }catch(_:RuntimeException){enhancer?.release();enhancer=null}
 }
 private fun applyMediaUpdate(update:JSONObject){
  update.optJSONArray("skipSegments")?.let{segments->
   // Never auto-skip a segment that was already playing when the provider replied.
   if(loaded)for(i in 0 until segments.length()){
    val start=segments.getJSONObject(i).optDouble("start")
    if(start<=position)cancelledSkips.add(start)
   }
   supplied=segments;mergeSkips()
  }
  val incoming=update.optJSONArray("subtitles")?:return
  val subs=options.optJSONArray("subtitles")?:JSONArray()
  val known=(0 until subs.length()).mapTo(mutableSetOf()){subs.getJSONObject(it).optString("url")}
  val preferred=options.optString("subtitleLanguage")
  val hadPreferred=(0 until subs.length()).any{subs.getJSONObject(it).optString("lang")==preferred}
  for(i in 0 until incoming.length()){
   val sub=incoming.getJSONObject(i)
   if(known.add(sub.optString("url")))subs.put(sub)
  }
  options.put("subtitles",subs)
  if(!loaded||!options.optBoolean("showSubtitles",true)||"subtitle" in restoredPreferences)return
  if(options.optJSONObject("trackPreferences")?.optJSONObject("subtitle")!=null)restoreTrackPreferences()
  else if(options.optJSONObject("trackPolicy")?.optBoolean("smart")!=true&&!hadPreferred&&preferred.isNotBlank()){
   (0 until subs.length()).map{subs.getJSONObject(it)}.firstOrNull{it.optString("lang")==preferred}?.let{selectExternalSubtitle(it)}
  }
 }
 class PipReceiver:android.content.BroadcastReceiver(){
  override fun onReceive(context:Context,intent:android.content.Intent){
   val player=active?.get()?:return
   when(intent.action){
    "fr.azks.primio.PIP_PLAY"->player.command("set","pause","no")
    "fr.azks.primio.PIP_PAUSE"->player.command("set","pause","yes")
   }
  }
 }
 private external fun nativeCreate(surface:Surface,context:Context,options:String):Long
 private external fun nativeCommand(handle:Long,command:String)
 private external fun nativeState(handle:Long):String
 private external fun nativeDestroy(handle:Long)
 private external fun nativeProgress(payload:String)
 private external fun nativeSendToTv(context:String):Boolean
 private var receiver=""
 private var receiverUntil=0L
 private var transferring=false
 private external fun nativePollRemote(context:String):String
 private lateinit var buffering:TextView
 private var holdingEpisode=false
 private var resumeReplacement=false
 private var requestedVideoId=""
 private var actionId=""
 private var autoPlay=false
 private var breathing:android.animation.ObjectAnimator?=null
 @Volatile private var handle=0L
 private lateinit var options:JSONObject
 private lateinit var root:FrameLayout
 private lateinit var surface:SurfaceView
 private lateinit var top:FrameLayout
 private lateinit var center:LinearLayout
 private lateinit var playerActions:LinearLayout
 private var scrubbing=false
 private var scrubTarget=0.0
 private var scrubWasPaused=false
 private lateinit var overlay:FrameLayout
 private lateinit var seek:PrimioTimeline
 private lateinit var previewImage:ImageView
 private lateinit var episodeLabel:TextView
 private lateinit var preview:PrimioPreview
 private lateinit var previewPanel:FrameLayout
 private lateinit var previewDelta:TextView
 private lateinit var collapseControls:PrimioIconButton
 private var controlsShader:String?=null
 private var panelShader:String?=null
 private var panelVisible=false
 private fun updateBlur(visible:Boolean){
  val path=when{
   isInPictureInPictureMode->""
   panelVisible->panelShader.orEmpty()
   visible->controlsShader.orEmpty()
   else->""
  }
  command("set","glsl-shaders",path)
  command("set","sub-pos",if(path.isNotEmpty())"78" else "100")
 }
 fun panelBlur(active:Boolean){
  panelVisible=active
  if(active){handler.removeCallbacks(hide);overlay.visibility=View.GONE}
  updateBlur(overlay.visibility==View.VISIBLE)
 }
 private lateinit var previewTime:TextView
 private var fillScreen=false
 private lateinit var time:TextView
 private lateinit var remaining:TextView
 private lateinit var skipButton:PrimioShortcut
 private lateinit var skipCountdown:PrimioShortcut
 private var countdownKey=""
 private var countdownSeekFrom:Double?=null
 private lateinit var nextEpisodeButton:TextView
 private var currentSegment:JSONObject?=null
 private val skipped=mutableSetOf<Double>()
 private val cancelledSkips=mutableSetOf<Double>()
 private var cancelledNext=false
 private val television by lazy { PrimioStyle.television(this) }
 private var screenLocked=false
 private lateinit var unlockButton:TextView
 private val hideUnlock=Runnable{if(::unlockButton.isInitialized)unlockButton.visibility=View.GONE}
 private val imageWorker=java.util.concurrent.ThreadPoolExecutor(2,2,0L,
  java.util.concurrent.TimeUnit.MILLISECONDS,java.util.concurrent.LinkedBlockingQueue())
 private val episodeImages=android.util.LruCache<String,android.graphics.Bitmap>(24)
 private class PendingImage {
  val views=mutableSetOf<ImageView>()
  lateinit var task:Runnable
 }
 private val pendingImages=mutableMapOf<String,PendingImage>()
 private var inferredPrevious=false
 private lateinit var pause:PrimioIconButton
 private var forceSubtitleStyle=false
 private lateinit var loading:LinearLayout
 private lateinit var loadingLabel:TextView
 private lateinit var gestureLabel:TextView
 private lateinit var seekFeedback:TextView
 private lateinit var brightnessIndicator:PrimioLevelIndicator
 private lateinit var volumeIndicator:PrimioLevelIndicator
 private val clearLevels=Runnable{brightnessIndicator.visibility=View.GONE;volumeIndicator.visibility=View.GONE}
 private val watchedChanges=linkedMapOf<String,JSONObject>()
 private fun rememberWatched(id:String,change:JSONObject){
  // Keep the most recent explicit edit at the end, even for an old episode.
  watchedChanges.remove(id)
  watchedChanges[id]=change
  trimWatchedChanges()
 }
 private fun trimWatchedChanges(){
  val current=options.optString("currentVideoId")
  // The current playhead has its own row in the 500-entry profile history.
  val limit=if(duration>0&&!watchedChanges.containsKey(current))499 else 500
  while(watchedChanges.size>limit)watchedChanges.remove(watchedChanges.keys.first{it!=current})
 }
 private fun inferPreviousEpisodes(){
  val queue=options.optJSONArray("episodes")?:return
  val id=options.optString("currentVideoId")
  val current=(0 until queue.length()).asSequence().mapNotNull{queue.optJSONObject(it)}
   .firstOrNull{it.optString("id")==id}?:return
  val season=current.optInt("season",1)
  if(season<=0)return
  // Explicit choices from the gallery take priority over bulk inference.
  val available=499-watchedChanges.keys.count{it!=id}
  val inferred=ArrayDeque<JSONObject>()
  for(i in 0 until queue.length()){
   val ep=queue.optJSONObject(i)?:continue
   val priorSeason=ep.optInt("season",1)
   if(priorSeason<=0||priorSeason>season||(priorSeason==season&&ep.optInt("episode")>=current.optInt("episode")))continue
   val otherId=ep.optString("id")
   if(otherId.isBlank()||otherId==id||ep.optBoolean("watched")||watchedChanges.containsKey(otherId))continue
   ep.put("watched",true)
   if(available>0){
    if(inferred.size==available)inferred.removeFirst()
    inferred.addLast(ep)
   }
  }
  val timestamp=System.currentTimeMillis()
  val explicit=watchedChanges.toMap()
  watchedChanges.clear()
  for(ep in inferred){
   val otherId=ep.getString("id")
   watchedChanges[otherId]=JSONObject().put("videoId",otherId).put("watched",true)
    .put("updatedAt",timestamp).put("season",ep.optInt("season",1)).put("episode",ep.optInt("episode"))
  }
  watchedChanges.putAll(explicit)
 }
 private val clearSeekFeedback=Runnable{if(::seekFeedback.isInitialized)seekFeedback.visibility=View.GONE}
 private val fadeSeekFeedback=Runnable{if(::seekFeedback.isInitialized&&!options.optBoolean("reduceMotion"))seekFeedback.animate().alpha(0f).setDuration(250).start()}
 private var seekBurstAt=0L
 private var seekBurstAhead=false
 private var seekBurstTotal=0
 private lateinit var audio:AudioManager
 private lateinit var focus:AudioFocusRequest
 private var duration=0.0
 private var position=0.0
 private var dragging=false
 private var last=JSONObject()
 private var openedAt=0L
 private var supplyAt=0L
 private var lastSupply=0.0
 private var drops=0
 private var warningAt=-60000L
 private var depleting=false
 private fun checkSupply(now:Long){
  if(!loaded||now-supplyAt<1000)return
  supplyAt=now
  val seconds=last.optJSONObject("info")?.optDouble("buffer",0.0)?:0.0
  val normal=duration-position>12 && !scrubbing && !last.optBoolean("paused")
  drops=if(normal&&seconds>0&&seconds<lastSupply-.25&&seconds>lastSupply-3)drops+1 else 0
  lastSupply=seconds
  val stalled=last.optBoolean("buffering")
  val risk=normal&&(stalled||seconds<6&&drops>=2)
  if(stalled&&now-openedAt>8000)options.optJSONObject("context")?.put("stalled",true)
  if(depleting!=risk){
   depleting=risk
   options.optJSONObject("context")?.put("depleting",risk)
   command("set","cache-pause-wait",if(risk)"5" else "2")
  }
  if(risk&&!stalled&&now-warningAt>40000&&!isInPictureInPictureMode){warningAt=now;feedback(tr("Connexion lente · Tampon faible"))}
 }
 private var stalledAt=0L
 private var resumeAfterPause=false
 @Volatile private var loaded=false
 private var reportedError=false
 private var sheet:android.app.Dialog?=null
 private lateinit var finishAt:TextView
 private var party:PartyOverlay?=null
 private var cacheLimit=0L
 private var cacheActive=false
 private var nextProgress=0L
 private var nextHeartbeat=0L
 private var lastSentPosition=Double.NaN
 private var rewind=10
 private var forward=10
 private val handler=Handler(Looper.getMainLooper())
 @Volatile private var remotePolling=false
 @Volatile private var remoteGeneration=0
 private var remoteThread:Thread?=null
 private val timer=object:Runnable {override fun run(){
  poll()
  val openingNext=options.optBoolean("continuingEpisode")&&!loaded&&SystemClock.elapsedRealtime()-openedAt<800
  handler.postDelayed(this,if(openingNext)50L else 250L)
 }}
 private val hide=Runnable{if(sheet==null&&!dragging)overlay.visibility=View.GONE}
 private var speedBeforeHold:Double?=null
 private val holdSpeed=Runnable{
  if(handle!=0L&&loaded&&party==null&&!scrubbing&&!dragging&&!last.optBoolean("paused")&&!isInPictureInPictureMode&&sheet==null&&hasWindowFocus()){
   speedBeforeHold=last.optDouble("speed",options.optDouble("playbackSpeed",1.0))
   command("set","speed","2")
   haptic(true)
   handler.removeCallbacks(clearGesture)
   gestureLabel.text="▶▶  2×"
   gestureLabel.visibility=View.VISIBLE
  }
 }
 private fun stopHold():Boolean{
  handler.removeCallbacks(holdSpeed)
  val speed=speedBeforeHold?:return false
  speedBeforeHold=null
  command("set","speed",speed.toString())
  gestureLabel.visibility=View.GONE
  return true
 }
 override fun onWindowFocusChanged(hasFocus:Boolean){
  super.onWindowFocusChanged(hasFocus)
  if(!hasFocus&&::gestureLabel.isInitialized)stopHold()
 }
 private val clearGesture=Runnable{gestureLabel.visibility=View.GONE}
 private fun tr(s:String)=PrimioI18n.text(this,s)
 private fun dp(n:Int)=PrimioStyle.dp(this,n)
 private fun haptic(strong:Boolean=false){try{root.performHapticFeedback(if(strong)android.view.HapticFeedbackConstants.LONG_PRESS else android.view.HapticFeedbackConstants.CLOCK_TICK)}catch(_:Exception){}}
 private fun showUnlockToggle(){
  if(!::unlockButton.isInitialized)return
  handler.removeCallbacks(hideUnlock)
  if(unlockButton.visibility==View.VISIBLE)unlockButton.visibility=View.GONE
  else{unlockButton.visibility=View.VISIBLE;unlockButton.bringToFront();handler.postDelayed(hideUnlock,3000)}
 }
 private fun showUnlockBriefly(){
  if(!::unlockButton.isInitialized)return
  unlockButton.visibility=View.VISIBLE;unlockButton.bringToFront()
  handler.removeCallbacks(hideUnlock);handler.postDelayed(hideUnlock,3000)
 }
 private fun text(s:String,size:Float=15f)=PrimioStyle.text(this,s,size)
 private fun button(s:String,description:String=s,action:()->Unit)=PrimioStyle.button(this,s,description){action();showControls()}
 override fun onCreate(savedInstanceState:Bundle?) {
  super.onCreate(savedInstanceState)
  active?.get()?.let{previous->previous.handler.removeCallbacksAndMessages(null);previous.emit(true);previous.release();previous.finish()}
  active=java.lang.ref.WeakReference(this)
  onBackPressedDispatcher.addCallback(this,object:OnBackPressedCallback(true){
   override fun handleOnBackPressed(){
    if(party?.back()==true)return
    if(screenLocked){showUnlockBriefly();return}
    if(sheet!=null){sheet?.dismiss();sheet=null;return}
    if(television && ::overlay.isInitialized && overlay.visibility==View.VISIBLE){
     if(::seek.isInitialized)seek.cancelDrag()
     handler.removeCallbacks(hide)
     overlay.visibility=View.GONE
     return
    }
    leavePlayer()
   }
  })
  window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  requestedOrientation=ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
  window.decorView.systemUiVisibility=View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
  options=PlayerLaunch.options(intent)
  fixedPalette=PrimioPalette.from(this)
  if(opening.isNotEmpty()&&opening==options.optString("mediaSession")){
   pending.forEach{applyMediaUpdate(it)}
   openingSession("")
  }
  options.put("caFile",exportPlayerCertificates(this))
  forceSubtitleStyle=options.optBoolean("forceSubtitleStyle",false)
  DownloadStore.playingId=options.optString("downloadId")
  rewind=options.optInt("seekBackward",10).coerceIn(5,60);forward=options.optInt("seekForward",10).coerceIn(5,60)
  val cache=File(cacheDir,"media").apply{mkdirs()}
  cacheLimit=min((options.optDouble("cacheSizeGb",1.0).coerceIn(0.0,10.0)*1_000_000_000).toLong(),(cache.usableSpace-512_000_000L).coerceAtLeast(0))
  cacheActive=cacheLimit>=128_000_000L&&!options.optBoolean("offline")
  if(cacheActive)options.put("cacheDir",cache.absolutePath)
  audio=getSystemService(AUDIO_SERVICE) as AudioManager
  root=FrameLayout(this).apply{setBackgroundColor(Color.BLACK)}
  surface=SurfaceView(this);surface.holder.addCallback(this);root.addView(surface,FrameLayout.LayoutParams(-1,-1))
  val gestureLayer=View(this);root.addView(gestureLayer,FrameLayout.LayoutParams(-1,-1));installGestures(gestureLayer)
  fun shaderPath(name:String)=runCatching{
   val shader=File(cacheDir,name)
   assets.open(shader.name).use{input->shader.outputStream().use{output->input.copyTo(output)}}
   shader.absolutePath
  }.getOrNull()
  controlsShader=shaderPath("primio-controls.glsl")
  panelShader=shaderPath("primio-panel.glsl")
  overlay=object:FrameLayout(this){
   override fun onVisibilityChanged(changedView:View,visibility:Int){
    super.onVisibilityChanged(changedView,visibility)
    if(changedView===this)updateBlur(visibility==View.VISIBLE)
   }
  }
  root.addView(overlay,FrameLayout.LayoutParams(-1,-1))
  top=FrameLayout(this).apply{setPadding(dp(19),dp(8),dp(12),dp(8))}
  val headerActions=LinearLayout(this).apply{gravity=Gravity.CENTER_VERTICAL}
  headerActions.addView(PrimioIconButton(this,"back",tr("Retour")){leavePlayer()},LinearLayout.LayoutParams(dp(48),dp(48)))
  headerActions.addView(PrimioIconButton(this,"close",tr("Fermer")){finish()},LinearLayout.LayoutParams(dp(48),dp(48)).apply{leftMargin=dp(-4)})
  top.addView(headerActions,FrameLayout.LayoutParams(-2,dp(48),Gravity.START or Gravity.CENTER_VERTICAL))
  val partyActive=options.optJSONObject("party")!=null
  val canCast = options.optBoolean("canCast") && !television && !partyActive &&
   (options.optJSONObject("headers")?.length() ?: 0)==0 && options.optString("url").startsWith("http")
  val canTransfer = options.optBoolean("canTransfer") && !television && !partyActive
  val episodeMenu=(options.optJSONArray("episodes")?.length()?:0)>0
  val titleBlock=LinearLayout(this).apply{
   orientation=LinearLayout.VERTICAL
   gravity=Gravity.CENTER_VERTICAL
   setPadding(dp(14),0,0,0)
   val episode=options.optString("episodeLabel")
   addView(text(options.optString("displayTitle").ifBlank{options.optString("title","Primio")}.uppercase(Locale.ROOT),25f).apply{
    typeface=PrimioStyle.display(this@PlayerActivity)
    setSingleLine()
    ellipsize=android.text.TextUtils.TruncateAt.END
    includeFontPadding=false
    setShadowLayer(4f,0f,1f,Color.BLACK)
   })
   episodeLabel=text(episode,13f).apply{setSingleLine();ellipsize=android.text.TextUtils.TruncateAt.END}
   episodeLabel.visibility=if(episode.isBlank())View.GONE else View.VISIBLE
   addView(episodeLabel)
  }
  top.addView(View(this).apply{setBackgroundColor(PrimioStyle.palette(this@PlayerActivity).accent)},
    FrameLayout.LayoutParams(dp(3),dp(42),Gravity.CENTER_VERTICAL).apply{leftMargin=dp(106)})
  top.addView(titleBlock,FrameLayout.LayoutParams(-1,dp(52),Gravity.CENTER_VERTICAL).apply{
   leftMargin=dp(106);rightMargin=dp((if(partyActive)128 else 0)+(if(episodeMenu)58 else 0)+(if(canCast||canTransfer)52 else 0))
  })
  if(canCast||canTransfer)top.addView(PrimioIconButton(this,"cast",tr("Diffuser")){selectReceiver(canCast,canTransfer)},
    FrameLayout.LayoutParams(dp(48),dp(48),Gravity.END or Gravity.CENTER_VERTICAL).apply{rightMargin=if(episodeMenu)dp(52) else 0})
  if(episodeMenu)top.addView(PrimioIconButton(this,"episodes",tr("Choisir un épisode")){episodes()},
    FrameLayout.LayoutParams(dp(48),dp(48),Gravity.END or Gravity.CENTER_VERTICAL))
  overlay.background=GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
    intArrayOf(0x89000000.toInt(),0x19000000,0x00000000,0x00000000,0x49000000,0x90000000.toInt()))
  overlay.addView(top,FrameLayout.LayoutParams(-1,dp(68),Gravity.TOP))
  center=LinearLayout(this).apply{gravity=Gravity.CENTER}
  center.addView(PrimioIconButton(this,if(rewind==10)"rewind10" else "rewind",PrimioI18n.text(this,"Reculer de {n} secondes",mapOf("n" to rewind))){jump(false)},LinearLayout.LayoutParams(dp(56),dp(56)).apply{setMargins(dp(11),0,dp(11),0)})
  pause=PrimioIconButton(this,"pause",tr("Lecture ou pause")){command("cycle","pause");showControls()}
  val centerSize=dp(if(television)76 else 60)
  center.addView(pause,LinearLayout.LayoutParams(centerSize,centerSize))
  center.addView(PrimioIconButton(this,if(forward==10)"forward10" else "forward",PrimioI18n.text(this,"Avancer de {n} secondes",mapOf("n" to forward))){jump(true)},LinearLayout.LayoutParams(dp(56),dp(56)).apply{setMargins(dp(11),0,dp(11),0)})
  overlay.addView(center,FrameLayout.LayoutParams(-1,dp(92),Gravity.CENTER))
  val bottom=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL;setPadding(dp(22),dp(16),dp(24),dp(18))}
  val labels=LinearLayout(this).apply{gravity=Gravity.CENTER_VERTICAL;setPadding(dp(7),0,dp(5),0)}
  val timerFont=if(television)17f else 13f
  time=text("00:00",timerFont);remaining=text("",timerFont)
  for(label in listOf(time,remaining))label.setShadowLayer(dp(2).toFloat(),0f,dp(1).toFloat(),0xee000000.toInt())
  time.maxLines=1;remaining.maxLines=1
  time.minWidth=dp(41);remaining.minWidth=dp(41);remaining.gravity=Gravity.END
  labels.addView(time,LinearLayout.LayoutParams(-2,-2))
  previewPanel=FrameLayout(this).apply{
   background=GradientDrawable().apply{setColor(0xe6070b11.toInt());cornerRadius=dp(10).toFloat()}
   clipToOutline=true;visibility=View.GONE
  }
  previewImage=ImageView(this).apply{scaleType=ImageView.ScaleType.CENTER_CROP}
  previewPanel.addView(previewImage,FrameLayout.LayoutParams(-1,-1))
  previewPanel.addView(View(this).apply{background=GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
   intArrayOf(Color.TRANSPARENT,0xe6070b11.toInt()))},FrameLayout.LayoutParams(-1,dp(48),Gravity.BOTTOM))
  previewTime=text("",16f)
  previewDelta=text("",12f).apply{setTextColor(PrimioStyle.palette(this@PlayerActivity).accent)}
  previewPanel.addView(previewTime,FrameLayout.LayoutParams(-2,-2,Gravity.START or Gravity.BOTTOM).apply{leftMargin=dp(10);bottomMargin=dp(8)})
  previewPanel.addView(previewDelta,FrameLayout.LayoutParams(-2,-2,Gravity.END or Gravity.BOTTOM).apply{rightMargin=dp(10);bottomMargin=dp(8)})
  preview=PrimioPreview(options,previewImage)
  overlay.addView(previewPanel,FrameLayout.LayoutParams(dp(152),dp(86),Gravity.TOP or Gravity.START))
  seek=PrimioTimeline(this).apply{
   stepFraction={ahead->if(duration>0)((if(ahead)forward else rewind)/duration).toFloat() else 0f}
   onSeek={fraction,done->
    dragging=!done
    handler.removeCallbacks(hide)
    center.visibility=if(done)View.VISIBLE else View.INVISIBLE
    collapseControls.visibility=center.visibility
    remaining.text="−"+format((duration-duration*fraction).coerceAtLeast(0.0))
    if(done){
     preview.hide()
     previewPanel.visibility=View.GONE
     time.text=format(duration*fraction)
     command("seek",(duration*fraction).toString(),"absolute")
     showControls()
    }else if(duration>0)showSeekPreview(fraction)
   }
   onSeekCancelled={
    dragging=false
    center.visibility=View.VISIBLE
    collapseControls.visibility=View.VISIBLE
    remaining.text="−"+format((duration-position).coerceAtLeast(0.0))
    preview.hide()
    previewPanel.visibility=View.GONE
    fraction=if(duration>0)(position/duration).toFloat() else 0f
    time.text=format(position)
    showControls()
   }
  }
  labels.addView(seek,LinearLayout.LayoutParams(0,dp(36),1f))
  labels.addView(remaining,LinearLayout.LayoutParams(-2,-2))
  collapseControls=PrimioIconButton(this,"collapse",tr("Masquer les commandes")){
   if(!dragging){
    handler.removeCallbacks(hide)
    overlay.visibility=View.GONE
    haptic(false)
   }
  }.apply{alpha=.76f}
  bottom.addView(collapseControls,LinearLayout.LayoutParams(dp(48),dp(40)).apply{gravity=Gravity.CENTER_HORIZONTAL;bottomMargin=dp(-10)})
  bottom.addView(labels)
  playerActions=LinearLayout(this).apply{gravity=Gravity.CENTER_VERTICAL}
  playerActions.addView(PrimioIconButton(this,"source",tr("Changer de source")){requestEpisode(options.optString("currentVideoId"),false)},LinearLayout.LayoutParams(dp(48),dp(48)))
  if(!television)playerActions.addView(PrimioIconButton(this,"lock",tr("Verrouiller l’écran")){
   screenLocked=true
   handler.removeCallbacks(hide);handler.removeCallbacks(clearGesture);handler.removeCallbacks(clearLevels)
   handler.removeCallbacks(clearSeekFeedback);handler.removeCallbacks(fadeSeekFeedback)
   stopHold()
   overlay.visibility=View.GONE;skipButton.visibility=View.GONE;nextEpisodeButton.visibility=View.GONE;skipCountdown.visibility=View.GONE
   gestureLabel.visibility=View.GONE;brightnessIndicator.visibility=View.GONE;volumeIndicator.visibility=View.GONE;seekFeedback.visibility=View.GONE
   if(::preview.isInitialized){preview.hide();previewPanel.visibility=View.GONE}
   haptic(false)
   showUnlockBriefly()
  },LinearLayout.LayoutParams(dp(48),dp(48)).apply{leftMargin=dp(4)})
  playerActions.addView(View(this),LinearLayout.LayoutParams(0,1,1f))
  finishAt=text("",13f).apply{
   setSingleLine()
   setPadding(0,0,dp(18),0)
   val clock=PrimioIconDrawable(context,"clock").apply{
    setBounds(0,0,dp(15),dp(15))
    colorFilter=android.graphics.PorterDuffColorFilter(PrimioStyle.palette(context).accent,android.graphics.PorterDuff.Mode.SRC_IN)
   }
   setCompoundDrawablesRelative(clock,null,null,null)
   compoundDrawablePadding=dp(6)
  }
  playerActions.addView(finishAt)
  playerActions.addView(View(this).apply{setBackgroundColor(0x66ffffff)},LinearLayout.LayoutParams(dp(1),dp(14)).apply{rightMargin=dp(6)})
  playerActions.addView(PrimioIconButton(this,"info",tr("Informations du flux")){streamInfo()},LinearLayout.LayoutParams(dp(48),dp(48)).apply{rightMargin=dp(8)})
  playerActions.addView(PrimioIconButton(this,"speed",tr("Vitesse")){val dialog=PrimioSheet(this,tr("Vitesse de lecture"),true);sheet=dialog;dialog.setOnDismissListener{if(sheet===dialog){sheet=null;showControls()}};listOf(0.5,0.75,1.0,1.25,1.5,1.75,2.0).forEach{speed->dialog.option("${speed}×",abs(last.optDouble("speed",1.0)-speed)<.001){options.put("playbackSpeed",speed);command("set","speed",speed.toString());dialog.dismiss()}};dialog.show()},LinearLayout.LayoutParams(dp(48),dp(48)).apply{rightMargin=dp(12)})
  playerActions.addView(PrimioIconButton(this,"subtitles",tr("Audio et sous-titres")){tracks()},LinearLayout.LayoutParams(dp(48),dp(48)))
  bottom.addView(playerActions)
  overlay.addView(bottom,FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM))
  loading=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL;gravity=Gravity.CENTER;contentDescription=tr("Chargement de la vidéo")}
  val artwork=ImageView(this).apply{setImageResource(R.drawable.primio_brand);scaleType=ImageView.ScaleType.FIT_CENTER}
  loading.addView(artwork,LinearLayout.LayoutParams(dp(140),dp(80)))
  loadingLabel=text(options.optString("title","Primio"),13f).apply{gravity=Gravity.CENTER;maxLines=2;setPadding(dp(8),dp(10),dp(8),0)};loading.addView(loadingLabel)
  if(options.optBoolean("continuingEpisode"))loading.visibility=View.GONE
  root.addView(loading,FrameLayout.LayoutParams(min(dp(460),(resources.displayMetrics.widthPixels*.7f).toInt()),-2,Gravity.CENTER))
  buffering=text("···",22f).apply{visibility=View.GONE;contentDescription=tr("Chargement")};root.addView(buffering,FrameLayout.LayoutParams(dp(48),dp(40),Gravity.BOTTOM or Gravity.START).apply{leftMargin=dp(24);bottomMargin=dp(140)})
  breathing=android.animation.ObjectAnimator.ofFloat(loading,View.ALPHA,.35f,1f).apply{duration=1500;repeatMode=android.animation.ValueAnimator.REVERSE;repeatCount=android.animation.ValueAnimator.INFINITE;if(!options.optBoolean("reduceMotion"))start()}
  loadLogo(artwork,options.optString("logo"))
  overlay.visibility=View.GONE
  gestureLabel=text("",16f).apply{gravity=Gravity.CENTER;background=PrimioStyle.glass(this@PlayerActivity);setPadding(dp(24),dp(16),dp(24),dp(16));visibility=View.GONE}
  root.addView(gestureLabel,FrameLayout.LayoutParams(-2,-2,Gravity.CENTER))
  seekFeedback=text("",22f).apply{gravity=Gravity.CENTER;includeFontPadding=false;visibility=View.GONE;setShadowLayer(dp(3).toFloat(),0f,dp(1).toFloat(),Color.BLACK);importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_NO}
  root.addView(seekFeedback,FrameLayout.LayoutParams(dp(144),dp(64),Gravity.CENTER_VERTICAL or Gravity.START))
  brightnessIndicator=PrimioLevelIndicator(this,"brightness",tr("Luminosité"))
  volumeIndicator=PrimioLevelIndicator(this,"volume",tr("Volume"))
  root.addView(brightnessIndicator,FrameLayout.LayoutParams(dp(54),dp(192),Gravity.CENTER_VERTICAL or Gravity.START).apply{leftMargin=dp(28)})
  root.addView(volumeIndicator,FrameLayout.LayoutParams(dp(54),dp(192),Gravity.CENTER_VERTICAL or Gravity.END).apply{rightMargin=dp(28)})
  skipButton=PrimioShortcut(this,tr("Passer l’intro")){currentSegment?.let{command("seek",it.optDouble("end").toString(),"absolute");skipped.add(it.optDouble("start"))}}
  skipButton.visibility=View.GONE
  root.addView(skipButton,FrameLayout.LayoutParams(-2,dp(48),Gravity.BOTTOM or Gravity.END).apply{rightMargin=dp(28);bottomMargin=dp(144)})
  nextEpisodeButton=PrimioShortcut(this,tr(if(options.has("movieNext"))"Film suivant" else "Épisode suivant")){if(party==null)position=duration;requestEpisode(options.optString("nextVideoId"),true)}
  nextEpisodeButton.visibility=View.GONE
  root.addView(nextEpisodeButton,FrameLayout.LayoutParams(-2,dp(48),Gravity.BOTTOM or Gravity.END).apply{rightMargin=dp(28);bottomMargin=dp(144)})
  skipCountdown=PrimioShortcut(this,"",countdown=true){
   if(countdownKey=="next")cancelledNext=true else countdownKey.substringAfter(':',"").toDoubleOrNull()?.let{cancelledSkips.add(it)}
   skipCountdown.visibility=View.GONE;showControls()
  }.apply{visibility=View.GONE}
  root.addView(skipCountdown,FrameLayout.LayoutParams(-2,dp(48),Gravity.BOTTOM or Gravity.END).apply{rightMargin=dp(28);bottomMargin=dp(144)})
  unlockButton=TextView(this).apply{
   text=tr("Déverrouiller l’écran")
   textSize=14f
   typeface=PrimioStyle.body(this@PlayerActivity)
   setTextColor(PrimioStyle.palette(this@PlayerActivity).text)
   gravity=Gravity.CENTER_VERTICAL
   setPadding(dp(18),0,dp(20),0)
   background=PrimioStyle.glass(this@PlayerActivity,24)
   val glyph=PrimioIconDrawable(this@PlayerActivity,"lock").apply{
    setBounds(0,0,dp(18),dp(18))
    colorFilter=android.graphics.PorterDuffColorFilter(PrimioStyle.palette(this@PlayerActivity).text,android.graphics.PorterDuff.Mode.SRC_IN)
   }
   setCompoundDrawablesRelative(glyph,null,null,null)
   compoundDrawablePadding=dp(8)
   minHeight=dp(48)
   isClickable=true;isFocusable=true
   contentDescription=tr("Déverrouiller l’écran")
   visibility=View.GONE
   setOnClickListener{
    screenLocked=false
    unlockButton.visibility=View.GONE
    handler.removeCallbacks(hideUnlock)
    haptic(false)
    showControls()
   }
  }
  root.addView(unlockButton,FrameLayout.LayoutParams(-2,dp(48),Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply{bottomMargin=dp(36)})
  if(partyActive){
   party=PartyOverlay(this,root){command("primio-party",it.toString())}
   party!!.onClosed={
    // Rust ignores party commands after closure. Continue locally, including
    // after a new surface is created with the current options.
    options.remove("party")
    party=null
    (sheet as? EpisodeGallery)?.dismiss()
    showControls()
   }
   if(episodeMenu)top.addView(View(this).apply{setBackgroundColor(0x66ffffff)},FrameLayout.LayoutParams(dp(1),dp(22),Gravity.END or Gravity.CENTER_VERTICAL).apply{rightMargin=dp(61)})
   top.addView(party!!.toggle,FrameLayout.LayoutParams(dp(48),dp(48),Gravity.END or Gravity.CENTER_VERTICAL).apply{rightMargin=if(episodeMenu)dp(70) else 0})
   top.addView(party!!.quick,FrameLayout.LayoutParams(dp(48),dp(48),Gravity.END or Gravity.CENTER_VERTICAL).apply{rightMargin=if(episodeMenu)dp(128) else dp(56)})
   top.addView(party!!.quickTray,FrameLayout.LayoutParams(dp(286),dp(48),Gravity.END or Gravity.CENTER_VERTICAL).apply{rightMargin=if(episodeMenu)dp(179) else dp(106)})
   party!!.onTray={open->titleBlock.visibility=if(open)View.INVISIBLE else View.VISIBLE;handler.removeCallbacks(hide);if(!open)showControls()}
   party!!.onPanel={open->panelBlur(open);if(open){handler.removeCallbacks(hide);overlay.visibility=View.GONE;skipButton.visibility=View.GONE;skipCountdown.visibility=View.GONE;nextEpisodeButton.visibility=View.GONE}else showControls()}
  }
  setContentView(root)
  focus=AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN).setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build()).setOnAudioFocusChangeListener{if(it<0){resumeReplacement=false;command("set","pause","yes")}}.build()
  audio.requestAudioFocus(focus)
 }
 private fun installGestures(layer:View) {
  layer.contentDescription=tr("Écran de lecture")
  layer.isSoundEffectsEnabled=false
  layer.setOnClickListener {
   if(screenLocked)showUnlockToggle()
   else if(!scrubbing){
    if(overlay.visibility==View.VISIBLE)overlay.visibility=View.GONE else showControls()
   }
  }
  // Keep directional focus on the actual controls, not on this full-screen layer.
  layer.isFocusable=false
  var pinching=false
  var scale=1f
  val pinch=ScaleGestureDetector(this,object:ScaleGestureDetector.SimpleOnScaleGestureListener(){
   override fun onScaleBegin(d:ScaleGestureDetector):Boolean{pinching=true;scale=1f;return true}
   override fun onScale(d:ScaleGestureDetector):Boolean{scale*=d.scaleFactor;if(scale>1.12f&&!fillScreen){fillScreen=true;command("set","panscan","1");feedback(tr("Remplir l’écran"))}else if(scale<.88f&&fillScreen){fillScreen=false;command("set","panscan","0");feedback(tr("Ajuster à l’écran"))};return true}
  })
  var startVolume=0;var startBrightness=0.5f;var vertical=false
  var downX=0f;var downY=0f;var downTime=0L;var startPosition=0.0
  var burstTap=false
  val detector=GestureDetector(this,object:GestureDetector.SimpleOnGestureListener(){
   override fun onDown(e:MotionEvent):Boolean {startVolume=audio.getStreamVolume(AudioManager.STREAM_MUSIC);startBrightness=window.attributes.screenBrightness.takeIf{it>=0}?:0.5f;vertical=false;return true}
   override fun onSingleTapConfirmed(e:MotionEvent):Boolean=layer.performClick()
   override fun onDoubleTap(e:MotionEvent):Boolean{
    if(e.x>=root.width/3f&&e.x<=root.width*2f/3f){
     seekBurstAt=0
     command("cycle","pause")
     haptic(false)
     showControls()
    }else if(!burstTap)jump(e.x>root.width/2)
    return true
   }
   override fun onScroll(first:MotionEvent?,e:MotionEvent,dx:Float,dy:Float):Boolean {
    if(first==null||scrubbing)return false
    val delta=first.y-e.y
    if(!vertical&&(abs(delta)<dp(16)||abs(delta)<abs(e.x-first.x)))return true
    vertical=true;handler.removeCallbacks(hide);val change=delta/root.height.coerceAtLeast(1)*1.4f
    if(first.x<root.width/2){val brightness=(startBrightness+change).coerceIn(0.05f,1f);window.attributes=window.attributes.apply{screenBrightness=brightness};showLevel(true,brightness)}
    else{val max=audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);val volume=(startVolume+change*max).roundToInt().coerceIn(0,max);audio.setStreamVolume(AudioManager.STREAM_MUSIC,volume,0);showLevel(false,volume.toFloat()/max.coerceAtLeast(1))};return true
   }
  })
  detector.setIsLongpressEnabled(false)
  layer.setOnTouchListener{view,event->
   if(screenLocked){
    when(event.actionMasked){
     MotionEvent.ACTION_DOWN->{downX=event.x;downY=event.y}
     MotionEvent.ACTION_UP->if(abs(event.x-downX)<=dp(12)&&abs(event.y-downY)<=dp(12))view.performClick()
    }
    return@setOnTouchListener true
   }
   if(event.actionMasked==MotionEvent.ACTION_DOWN){downX=event.x;downY=event.y;downTime=event.eventTime;startPosition=position;burstTap=event.eventTime-seekBurstAt in 0..700&&(event.x<root.width/3f||event.x>root.width*2f/3f)&&seekBurstAhead==(event.x>root.width/2)}
   if(event.actionMasked==MotionEvent.ACTION_DOWN){
    stopHold()
    handler.postDelayed(holdSpeed,450)
   }
   if(event.actionMasked==MotionEvent.ACTION_UP||event.actionMasked==MotionEvent.ACTION_CANCEL){
    if(stopHold()){
     val cancel=MotionEvent.obtain(event)
     cancel.action=MotionEvent.ACTION_CANCEL
     detector.onTouchEvent(cancel)
     cancel.recycle()
     burstTap=false
     return@setOnTouchListener true
    }
   }else if(event.pointerCount>1||abs(event.x-downX)>dp(12)||abs(event.y-downY)>dp(12))stopHold()
   pinch.onTouchEvent(event)
   if(event.pointerCount>1||pinching){
    if(event.actionMasked==MotionEvent.ACTION_POINTER_DOWN){
     pinching=true
     MotionEvent.obtain(event).also{it.action=MotionEvent.ACTION_CANCEL;detector.onTouchEvent(it);it.recycle()}
    }
    burstTap=false;seekBurstAt=0
    if(scrubbing)endScrub(false)
    if(event.actionMasked==MotionEvent.ACTION_UP||event.actionMasked==MotionEvent.ACTION_CANCEL)pinching=false
    true
   }else{
    val dx=event.x-downX;val dy=event.y-downY
    if(event.actionMasked==MotionEvent.ACTION_MOVE&&!scrubbing&&!vertical&&loaded&&duration>0&&event.eventTime-downTime>=350&&abs(dx)>dp(12)&&abs(dx)>abs(dy)*1.5f){
     scrubbing=true;dragging=true;scrubWasPaused=last.optBoolean("paused");command("set","pause","yes")
     center.visibility=View.INVISIBLE;collapseControls.visibility=View.INVISIBLE
     skipButton.visibility=View.GONE;nextEpisodeButton.visibility=View.GONE;skipCountdown.visibility=View.GONE;gestureLabel.visibility=View.GONE;clearLevels.run()
     preview.hide();previewPanel.visibility=View.GONE;overlay.visibility=View.VISIBLE;handler.removeCallbacks(hide)
     val cancel=MotionEvent.obtain(event);cancel.action=MotionEvent.ACTION_CANCEL;detector.onTouchEvent(cancel);cancel.recycle()
    }
    if(scrubbing){
     scrubTarget=(startPosition+dx/dp(8).coerceAtLeast(1)).roundToInt().toDouble().coerceIn(0.0,(duration-0.1).coerceAtLeast(0.0))
     showSeekPreview((scrubTarget/duration).toFloat())
     remaining.text="−"+format(duration-scrubTarget)
     if(event.actionMasked==MotionEvent.ACTION_UP||event.actionMasked==MotionEvent.ACTION_CANCEL)endScrub(event.actionMasked==MotionEvent.ACTION_UP)
     true
    }else{
     if(abs(dx)>dp(12)||abs(dy)>dp(12)||event.actionMasked==MotionEvent.ACTION_CANCEL)burstTap=false
     if(burstTap&&event.actionMasked==MotionEvent.ACTION_UP){
      if(event.eventTime-downTime<300)jump(event.x>root.width/2)
      val cancel=MotionEvent.obtain(event);cancel.action=MotionEvent.ACTION_CANCEL;detector.onTouchEvent(cancel);cancel.recycle();burstTap=false
     }else detector.onTouchEvent(event)
     true
    }
   }
  }
 }
 private fun endScrub(commit:Boolean){
  if(!scrubbing)return
  if(commit)command("seek",scrubTarget.toString(),"absolute+exact")
  command("set","pause",if(scrubWasPaused)"yes" else "no")
  seek.previewFraction=null;preview.hide();previewPanel.visibility=View.GONE
  time.text=format(if(commit)scrubTarget else position)
  remaining.text="−"+format((duration-(if(commit)scrubTarget else position)).coerceAtLeast(0.0))
  scrubbing=false;dragging=false;center.visibility=View.VISIBLE;collapseControls.visibility=View.VISIBLE;showControls()
 }
 private fun jump(ahead:Boolean){
  haptic(false)
  val amount=if(ahead)forward else -rewind
  val impacted=if(duration>0)(position+amount).coerceIn(0.0,duration)-position else amount.toDouble()
  command("seek",amount.toString(),"relative");showControls()
  val now=SystemClock.uptimeMillis();val continuation=now-seekBurstAt in 0..700&&seekBurstAhead==ahead
  seekBurstTotal=(if(continuation)seekBurstTotal else 0)+abs(impacted.roundToInt());seekBurstAt=now;seekBurstAhead=ahead
  seekFeedback.animate().cancel();handler.removeCallbacks(clearSeekFeedback);handler.removeCallbacks(fadeSeekFeedback)
  seekFeedback.text=(if(ahead)"+" else "−")+seekBurstTotal.toString()+" s"
  seekFeedback.layoutParams=FrameLayout.LayoutParams(dp(144),dp(64),Gravity.CENTER_VERTICAL or Gravity.START).apply{leftMargin=(root.width*(if(ahead).75f else .25f)-dp(72)).roundToInt().coerceIn(dp(16),(root.width-dp(160)).coerceAtLeast(dp(16)))}
  seekFeedback.visibility=View.VISIBLE;seekFeedback.alpha=1f
  handler.postDelayed(fadeSeekFeedback,500);handler.postDelayed(clearSeekFeedback,750)
 }
 override fun dispatchTouchEvent(event:MotionEvent):Boolean = holdingEpisode || super.dispatchTouchEvent(event)
 override fun dispatchKeyEvent(event:KeyEvent):Boolean {
  if(holdingEpisode&&event.keyCode!=KeyEvent.KEYCODE_BACK)return true
  // Focused Android views consume directional events before Activity.onKeyDown.
  if(television && event.action==KeyEvent.ACTION_DOWN && sheet==null && party?.showing!=true &&
     ::overlay.isInitialized && event.keyCode in KeyEvent.KEYCODE_DPAD_UP..KeyEvent.KEYCODE_DPAD_CENTER){
   if(overlay.visibility!=View.VISIBLE){
    showControls()
    return true
   }
   if(event.keyCode==KeyEvent.KEYCODE_DPAD_CENTER && event.repeatCount>0)return true
   showControls()
  }
  return super.dispatchKeyEvent(event)
 }
 override fun onKeyDown(keyCode:Int,event:KeyEvent):Boolean {
  if(party?.showing==true)return super.onKeyDown(keyCode,event)
  if(sheet==null){when(keyCode){
   KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,KeyEvent.KEYCODE_SPACE->{if(event.repeatCount==0)command("cycle","pause");showControls();return true}
   KeyEvent.KEYCODE_MEDIA_PLAY,KeyEvent.KEYCODE_MEDIA_PAUSE->{command("set","pause",if(keyCode==KeyEvent.KEYCODE_MEDIA_PAUSE)"yes" else "no");showControls();return true}
   KeyEvent.KEYCODE_MEDIA_REWIND->{jump(false);return true}
   KeyEvent.KEYCODE_MEDIA_FAST_FORWARD->{jump(true);return true}
   KeyEvent.KEYCODE_DPAD_CENTER,KeyEvent.KEYCODE_ENTER->{if(overlay.visibility!=View.VISIBLE){if(!television)command("cycle","pause");showControls();pause.requestFocus();return true}}
   KeyEvent.KEYCODE_DPAD_UP,KeyEvent.KEYCODE_DPAD_DOWN,KeyEvent.KEYCODE_DPAD_LEFT,KeyEvent.KEYCODE_DPAD_RIGHT->{if(overlay.visibility!=View.VISIBLE){showControls();pause.requestFocus();return true};showControls()}
  }}
  return super.onKeyDown(keyCode,event)
 }
 private fun showLevel(brightness:Boolean,value:Float){overlay.visibility=View.GONE;gestureLabel.visibility=View.GONE;handler.removeCallbacks(clearLevels);brightnessIndicator.visibility=View.GONE;volumeIndicator.visibility=View.GONE;(if(brightness)brightnessIndicator else volumeIndicator).showLevel(value);handler.postDelayed(clearLevels,1200)}
 private fun feedback(value:String){gestureLabel.text=value;gestureLabel.visibility=View.VISIBLE;handler.removeCallbacks(clearGesture);handler.postDelayed(clearGesture,1000)}
 private var restorePaused=false
 override fun surfaceCreated(holder:SurfaceHolder){
  if(handle!=0L||isFinishing||holdingEpisode)return
  try{
   loaded=false
   reportedError=false
   restoredPreferences.clear()
   openedAt=SystemClock.elapsedRealtime()
   stalledAt=openedAt
   options.put("audioShift",sleep.optInt("shift"));command("set","audio-delay",(options.optInt("audioShift")/1000.0).toString())
   prepareNightAudio()
   handle=nativeCreate(holder.surface,applicationContext,PlayerLaunch.playbackOptions(options))
   if(overlay.visibility==View.VISIBLE)updateBlur(true)
   if(restorePaused)command("set","pause","yes")
   handler.post(timer)
   showControls()
  }catch(e:Exception){showError(tr("Le lecteur n’a pas pu démarrer."))}
 }
 override fun surfaceChanged(holder:SurfaceHolder,format:Int,width:Int,height:Int){
  // libmpv keeps its old EGL viewport until the embedding app supplies this size.
  // A PiP window otherwise scales the landscape frame, including its side bars.
  if(width>0&&height>0)command("set","android-surface-size","${width}x$height")
 }
 override fun surfaceDestroyed(holder:SurfaceHolder){
  // A user seek to zero is a valid resume point. Keep the requested start only
  // while a surface is lost before the first frame was available.
  if(loaded&&handle!=0L&&!isFinishing){
   options.put("position",position)
   restorePaused=last.optBoolean("paused")&&!resumeAfterPause
  }
  release()
 }
 private fun release(){
  stopHold()
  handler.removeCallbacks(timer)
  pipSnapshot=null
  enhancer?.release();enhancer=null
  if(handle==0L)return
  emit(isFinishing)
  val old=handle
  handle=0
  // SurfaceHolder requires rendering to stop before surfaceDestroyed returns.
  val start=SystemClock.elapsedRealtime()
  nativeDestroy(old)
  val elapsed=SystemClock.elapsedRealtime()-start
  if(elapsed>=250)android.util.Log.w("PrimioPlayer","Surface release took ${elapsed}ms")
 }
 private fun command(vararg args:String){
  if(handle==0L)return
  try{
   nativeCommand(handle,JSONArray(args.toList()).toString())
   if(args.firstOrNull()=="seek")countdownSeekFrom=position
  }catch(e:Exception){feedback("Commande indisponible")}
 }
 private fun applyRemoteCommand(cmd:JSONObject,generation:Int){
  if(!remotePolling||remoteGeneration!=generation||isFinishing||isDestroyed)return
  val type=listOf("type","command","action","name").map{cmd.optString(it)}.firstOrNull{it.isNotBlank()}?:""
  when(type){
   "tv_receiver"->{
    receiver=cmd.optString("id")
    receiverUntil=SystemClock.elapsedRealtime()+6500
   }
   "pause"->command("set","pause","yes")
   "toggle_pause"->{command("cycle","pause");showControls()}
   "seek"->{command("seek",cmd.optDouble("delta",0.0).toString(),"relative");showControls()}
   "volume"->{
    val maxVolume=audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
    val delta=cmd.optDouble("delta",0.0)/10.0
    val steps=if(delta>0)max(1,delta.roundToInt()) else if(delta<0)min(-1,delta.roundToInt()) else 0
    val target=(audio.getStreamVolume(AudioManager.STREAM_MUSIC)+steps).coerceIn(0,maxVolume)
    audio.setStreamVolume(AudioManager.STREAM_MUSIC,target,0)
    if(::volumeIndicator.isInitialized)showLevel(false,target.toFloat()/maxVolume)
   }
   "mute"->command("cycle","mute")
   "next"->options.optString("nextVideoId").takeIf{it.isNotBlank()}?.let{requestEpisode(it,true)}
   "close"->finish()
  }
 }
 private fun startRemotePolling(){
  if(remotePolling&&remoteThread?.isAlive==true)return
  remotePolling=true
  val generation=++remoteGeneration
  val pollContext=try{JSONObject(options.optJSONObject("context")?.toString()?:"{}").put("mediaSession",options.optString("mediaSession")).toString()}catch(_:Exception){options.optString("mediaSession")}
  remoteThread=Thread{
   while(remotePolling&&remoteGeneration==generation){
    try{Thread.sleep(1500)}catch(_:InterruptedException){break}
    if(!remotePolling||remoteGeneration!=generation)break
    try{
     if(handle==0L||!loaded)continue
     val raw=nativePollRemote(pollContext)
     if(raw.isBlank()||raw.trim()=="null")continue
     val commands=JSONArray(raw)
     for(i in 0 until commands.length()){
      val item=commands.opt(i)
      val remoteCommand=when(item){is JSONObject->item;is String->JSONObject().put("type",item);else->null}?:continue
      handler.post{applyRemoteCommand(remoteCommand,generation)}
     }
    }catch(_:UnsatisfiedLinkError){break}
    catch(_:InterruptedException){break}
    catch(_:Exception){}
   }
  }.apply{isDaemon=true;name="primio-remote";start()}
 }
 private fun stopRemotePolling(){remotePolling=false;remoteThread?.interrupt()}
 private fun poll(){if(handle==0L||holdingEpisode)return;try{
  val until=sleep.optLong("until")
  if(until>0&&System.currentTimeMillis()>=until){emit(true);finish();return}
  val deadline=options.optLong("stopAt",0L)
  if(deadline>0 && System.currentTimeMillis()>=deadline){finish();return}
  val wasPaused=last.optBoolean("paused")
  val state=JSONObject(nativeState(handle))
  state.optJSONObject("party")?.let{party?.update(it)}
  if(state.isNull("tracks")&&loaded)state.put("tracks",last.optJSONArray("tracks"))
  if(state.optLong("cueId")!=last.optLong("cueId"))recentLines.clear()
  val line=state.optString("cue").trim()
  val start=state.optDouble("cueStart")
  if(start.isFinite()&&line.isNotEmpty()&&recentLines.firstOrNull()?.first!=start){
   recentLines.add(0,Pair(start,line))
   if(recentLines.size>6)recentLines.removeAt(6)
  }
  if(!state.isNull("alignment"))options.put("subtitleDelay",state.getDouble("alignment"))
  state.optJSONArray("chapterSkips")?.let{
   if(supplied==null)supplied=options.optJSONArray("skipSegments")?:JSONArray()
   chapters=it;mergeSkips()
  }
  last=state
  val nextPosition=last.optDouble("position",position);if(nextPosition!=position)stalledAt=SystemClock.elapsedRealtime();position=nextPosition;duration=last.optDouble("duration",duration)
  if(!last.isNull("partyTransition")){
   requestEpisode(last.getString("partyTransition"),true,true)
   return
  }
  if(!loaded&&last.optBoolean("loaded")&&resumeReplacement){
   // mpv can restore the old file's paused state as it closes. Resume only
   // once the new file is active, unless focus has been lost since the tap.
   resumeReplacement=false
   if(!lifecycleStopped && hasWindowFocus() && last.optBoolean("paused"))command("set","pause","no")
  }
  if(!loaded&&last.optBoolean("loaded")){loaded=true;showControls();if(options.optBoolean("sourceChanged"))feedback(tr("Lecture reprise · Nouvelle source"));if(options.optString("language")=="original"&&options.optJSONObject("trackPolicy")?.optString("fallback").isNullOrEmpty()){val tracks=last.optJSONArray("tracks")?:JSONArray();val original=(0 until tracks.length()).map{tracks.getJSONObject(it)}.firstOrNull{it.optString("type")=="audio"&&Regex("(?i)\\boriginal\\b|\\bVO\\b").containsMatchIn(it.optString("title"))};original?.let{command("set","aid",it.optInt("id").toString())}};val subs=options.optJSONArray("subtitles")?:JSONArray();if(options.optJSONObject("trackPolicy")?.optBoolean("smart")!=true&&options.optBoolean("showSubtitles",true)&&options.optJSONObject("trackPreferences")?.optJSONObject("subtitle")==null){val preferred=options.optString("subtitleLanguage");val sub=(0 until subs.length()).map{subs.getJSONObject(it)}.firstOrNull{it.optString("lang")==preferred};if(sub!=null)selectExternalSubtitle(sub)};restoreTrackPreferences()}
  if(loaded){restoreTrackPreferences();adjustTracks()}
  preview.playbackState(duration,loaded,depleting||last.optBoolean("buffering"),position,last.optDouble("bufferedUntil",position))
  val showLoading=!options.optBoolean("continuingEpisode")||SystemClock.elapsedRealtime()-openedAt>=350
  loading.visibility=if(!reportedError&&!loaded&&showLoading)View.VISIBLE else View.GONE;buffering.visibility=if(loaded&&!scrubbing&&!reportedError&&last.optBoolean("buffering"))View.VISIBLE else View.GONE;if(!loaded)overlay.visibility=View.GONE
  if(!dragging){seek.fraction=if(duration>0)(position/duration).toFloat() else 0f;seek.buffered=if(duration>0)(last.optDouble("bufferedUntil",position)/duration).toFloat() else 0f;time.text=format(position);remaining.text="−"+format((duration-position).coerceAtLeast(0.0));finishAt.text=remainingTime();finishAt.visibility=if(finishAt.text.isNotEmpty())View.VISIBLE else View.GONE}
  if(!last.isNull("error")&&!reportedError){showError(last.getString("error"));return}
  if(reportedError)return
  if(last.optBoolean("eof")){if(duration>0)position=duration;if(!cancelledNext&&autoAdvance()&&options.optString("nextVideoId").isNotBlank())requestEpisode(options.getString("nextVideoId"),true)else{emit(true);finish()};return}
  if(!options.optBoolean("shuffleEpisode")&&!inferredPrevious&&duration>0&&position/duration>0.5){
   inferredPrevious=true
   inferPreviousEpisodes()
  }
  (sheet as? EpisodeGallery)?.updateProgress(position,duration)
  val now=SystemClock.elapsedRealtime()
  checkSupply(now)
  if(!reportedError&&((!loaded&&now-openedAt>45000)||(last.optBoolean("buffering")&&now-stalledAt>60000))){showError(tr("La source ne répond pas. Essayez une autre source."));return}
  val segments=options.optJSONArray("skipSegments")?:JSONArray()
  seek.segments=if(duration>0)(0 until segments.length()).map{segments.getJSONObject(it)}.filter{it.optDouble("start",-1.0)>=0&&it.optDouble("end",0.0)>it.optDouble("start")&&it.optDouble("end")<=duration}.map{Pair((it.optDouble("start")/duration).toFloat(),(it.optDouble("end")/duration).toFloat())}else emptyList()
  val validSegments=(0 until segments.length()).map{segments.getJSONObject(it)}.filter{val start=it.optDouble("start",-1.0);val end=it.optDouble("end",-1.0);val reference=it.optDouble("episodeLength",0.0);start>=0&&end>start&&end<=duration&&!skipped.contains(start)&&(reference==0.0||abs(duration-reference)<max(10.0,duration*0.03))}
  currentSegment=validSegments.firstOrNull{position>=it.optDouble("start")&&position<it.optDouble("end")}
  fun segmentCaption(segment:JSONObject)=segment.optString("label").ifBlank{
   tr(when(segment.optString("kind")){"outro"->"Passer le générique";"recap"->"Passer le récap";else->"Passer l’intro"})
  }
  val upcoming=validSegments.filter{val delta=it.optDouble("start")-position;delta>0&&delta<=3&&!cancelledSkips.contains(it.optDouble("start"))}.minByOrNull{it.optDouble("start")}
  skipButton.visibility=View.GONE
  if(!scrubbing)currentSegment?.let{
   val kind=it.optString("kind")
   val cancelled=cancelledSkips.contains(it.optDouble("start"))
   if(!cancelled&&!cancelledNext&&kind=="outro"&&autoAdvance()&&options.optString("nextVideoId").isNotBlank()){position=duration;requestEpisode(options.getString("nextVideoId"),true);return}
   skipButton.fraction=((position-it.optDouble("start"))/(it.optDouble("end")-it.optDouble("start"))).toFloat()
   val caption=segmentCaption(it)
   if(skipButton.text.toString()!=caption)skipButton.text=caption
   if(!cancelled&&((options.optBoolean("autoSkipIntro")&&kind=="intro")||(options.optBoolean("autoSkipRecap")&&kind=="recap"))){skipped.add(it.optDouble("start"));command("seek",it.optDouble("end").toString(),"absolute")}
  }
  val hasNext=options.optString("nextVideoId").isNotBlank()
  val hasOutro=validSegments.any{it.optString("kind")=="outro"}
  val nextThreshold=if(hasOutro)30.0 else 60.0
  val nextAvailable=loaded&&hasNext&&duration>0&&((duration-position).coerceAtLeast(0.0)<=nextThreshold||currentSegment?.optString("kind")=="outro")
  val fallbackCountdown=!hasOutro&&!cancelledNext&&hasNext&&duration>63&&duration-position>60&&duration-position<=63&&currentSegment==null
  val warningKey=upcoming?.let{it.optString("kind")+":"+it.optDouble("start")}?:if(fallbackCountdown)"next" else ""
  val paused=last.optBoolean("paused")
  // mpv can still report a final frame after pause. Only an explicit seek or a
  // different warning should move the paused countdown. Seeks are asynchronous.
  val seekMoved=countdownSeekFrom?.let{it!=position}==true
  if(!paused||seekMoved)countdownSeekFrom=null
  if(warningKey.isNotEmpty()&&(!paused||!wasPaused||warningKey!=countdownKey||seekMoved)){
   val caption=if(upcoming==null||(upcoming.optString("kind")=="outro"&&hasNext))tr("Épisode suivant") else segmentCaption(upcoming)
   val elapsed=if(upcoming!=null)(3-(upcoming.optDouble("start")-position)).toFloat()
    else (63-(duration-position)).toFloat()
   skipCountdown.showCountdown(caption,elapsed)
  }
  countdownKey=warningKey
  val canShow=loaded&&!screenLocked&&party?.showing!=true&&!scrubbing&&!dragging&&!reportedError&&!last.optBoolean("buffering")&&!isInPictureInPictureMode&&sheet==null&&hasWindowFocus()
  val warning=canShow&&countdownKey.isNotEmpty()&&currentSegment==null
  skipCountdown.visibility=if(warning)View.VISIBLE else View.GONE
  nextEpisodeButton.visibility=if(canShow&&nextAvailable&&!warning&&(party==null||party?.canAdvance==true))View.VISIBLE else View.GONE
  skipButton.visibility=if(canShow&&!nextAvailable&&currentSegment!=null)View.VISIBLE else View.GONE
  if(isInPictureInPictureMode){overlay.visibility=View.GONE;gestureLabel.visibility=View.GONE}
  if(Build.VERSION.SDK_INT>=31||isInPictureInPictureMode)updatePipParams(paused)
  pause.symbol=if(paused)"play" else "pause"
  // mpv's disk cache is append-only. Stop disk writes with headroom for packets in flight.
  if(cacheActive&&(last.optLong("cacheBytes")>=cacheLimit*9/10||cacheDir.usableSpace<256_000_000L)){command("set","cache-on-disk","no");cacheActive=false}
  val elapsed=SystemClock.elapsedRealtime()
  if(loaded&&duration>0&&((position!=lastSentPosition&&((!wasPaused&&last.optBoolean("paused"))||elapsed>=nextProgress))||elapsed>=nextHeartbeat)){
   emit(false)
   nextProgress=elapsed+2000
   nextHeartbeat=elapsed+10000
  }
 }catch(e:Exception){loadingLabel.text=tr("Chargement de la vidéo")}}
 private fun format(seconds:Double):String {val n=seconds.toInt().coerceAtLeast(0);return if(n>=3600)String.format(Locale.ROOT,"%d:%02d:%02d",n/3600,n/60%60,n%60)else String.format(Locale.ROOT,"%02d:%02d",n/60,n%60)}
 private fun selectReceiver(cast:Boolean,transfer:Boolean){
  if(!loaded || sheet!=null || transferring || isFinishing || reportedError)return
  if(!transfer){if(cast)castFromPlayer();return}
  val dialog=PrimioSheet(this,tr("Diffuser"),true)
  sheet=dialog
  dialog.setOnDismissListener{if(sheet===dialog){sheet=null;showControls()}}
  val target=receiver
  if(target.isNotBlank() && SystemClock.elapsedRealtime()<receiverUntil){
   dialog.option(tr("Reprendre sur TV"),false,"cast"){
    dialog.dismiss()
    transferToTv(target)
   }
  }else dialog.section(tr("Ouvrez Primio sur la TV avec le même profil."))
  if(cast)dialog.option("Chromecast",false,"chevron"){dialog.dismiss();sheet=null;castFromPlayer()}
  dialog.show()
 }
 private fun transferToTv(target:String){
  if(transferring || isFinishing || !loaded)return
  val context=options.optJSONObject("context")?:return
  val payload=JSONObject(context.toString()).put("receiver",target).put("position",position).toString()
  val resume=!last.optBoolean("paused")
  transferring=true
  command("set","pause","yes")
  feedback(tr("Envoi vers la TV…"))
  Thread({
   val accepted=runCatching{nativeSendToTv(payload)}.getOrDefault(false)
   handler.post{
    transferring=false
    if(!isFinishing && !isDestroyed){
     if(accepted){
      emit(true)
      finish()
     }else{
      if(resume && !lifecycleStopped)command("set","pause","no")
      feedback(tr("TV indisponible"))
      showControls()
     }
    }
   }
  },"primio-tv-transfer").start()
 }
 private fun castFromPlayer() {
  if(!loaded || sheet!=null || isFinishing || reportedError)return
  val resume = !last.optBoolean("paused")
  command("set","pause","yes")
  handler.removeCallbacks(hide)
  val picker = PrimioCast.select(this,options.getString("url"),options.optString("title","Primio"),position) { result ->
   sheet=null
   if(!isFinishing && !isDestroyed){
    if(result==PrimioCast.Result.STARTED){
     options.optJSONObject("context")?.put("castConnected","google")
     emit(true)
     finish()
    }else{
     if(resume){
      if(lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED))command("set","pause","no")
      else resumeAfterPause=true
     }
     if(result==PrimioCast.Result.FAILED)feedback(tr("Diffusion impossible. Vérifiez le réseau et la compatibilité de la source avec le téléviseur."))
     showControls()
    }
   }
  }
  if(picker!=null && picker.isShowing)sheet=picker
 }
 private fun showControls(){
  if(holdingEpisode||screenLocked||party?.showing==true||panelVisible||sheet is EpisodeGallery||scrubbing||isInPictureInPictureMode||!loaded||last.optBoolean("buffering")||reportedError)return
  val opening=overlay.visibility!=View.VISIBLE
  overlay.visibility=View.VISIBLE
  if(television && sheet==null && (opening||currentFocus==null) && pause.isShown)pause.requestFocus()
  handler.removeCallbacks(hide)
  handler.postDelayed(hide,if(television)6500L else 4500L)
 }
 // A final episode request can be followed by onPause, surfaceDestroyed and
 // onDestroy. Persist it once and never replace it with a non-terminal event.
 private var finalProgressSent=false
 private fun emit(closed:Boolean){
  if(finalProgressSent)return
  if(loaded&&duration>0)lastSentPosition=position
  if(watchedChanges.size>=500)trimWatchedChanges()
  val sourceFailed=reportedError||(closed&&!loaded)
  if(requestedVideoId.isNotBlank())options.optJSONObject("context")?.put("sleepSession",JSONObject()
   .put("until",sleep.optLong("until")).put("count",(sleep.optInt("count")-1).coerceAtLeast(0)).put("shift",options.optInt("audioShift")))
  val payload=JSONObject().put("context",options.optJSONObject("context")?:JSONObject()).put("position",position).put("duration",duration).put("updatedAt",System.currentTimeMillis()).put("closed",closed).put("paused",last.optBoolean("paused")).put("requestedVideoId",requestedVideoId).put("actionId",actionId).put("autoPlay",autoPlay).put("sourceFailed",sourceFailed).put("watchedChanges",JSONArray(watchedChanges.values.toList()))
  val json=payload.toString()
  var durable=true
  if((duration>0||sourceFailed||watchedChanges.isNotEmpty())&&position.isFinite())try{
   if(options.optJSONObject("context")?.optBoolean("guest")!=true)PrimioStore.write(this,"playerProgress",json)
  }catch(e:Exception){
   durable=false
   android.util.Log.e("PrimioPlayer","Progress persistence failed",e)
  }
  nativeProgress(json)
  if(closed&&durable)finalProgressSent=true
 }
 private fun showError(message:String){
  reportedError=true
  val context=options.optJSONObject("context")
  if(context!=null&&context.optString("sessionId").isNotBlank()){
   context.put("sourceError",true)
   if(!loaded)duration=0.0
   emit(true)
   finish()
   return
  }
  emit(false);command("set","pause","yes");loading.visibility=View.GONE;skipCountdown.visibility=View.GONE;nextEpisodeButton.visibility=View.GONE;skipButton.visibility=View.GONE;sheet?.dismiss();sheet=PrimioSheet(this,tr("Lecture indisponible")).apply{section(message);option(tr("Revenir aux sources")){requestEpisode(options.optString("currentVideoId"),false)};show()}}
 private fun loadLogo(view:ImageView,url:String){
  if(!url.startsWith("https://"))return
  Thread{
   try{
    var target=java.net.URI(url);var redirects=0
    var connection:java.net.HttpURLConnection
    while(true){
     if(target.scheme!="https"||target.userInfo!=null||target.host.isNullOrBlank())throw java.io.IOException()
     connection=target.toURL().openConnection() as java.net.HttpURLConnection
     connection.connectTimeout=4000;connection.readTimeout=4000;connection.instanceFollowRedirects=false
     if(connection.responseCode !in listOf(301,302,303,307,308))break
     val location=connection.getHeaderField("Location");connection.disconnect()
     if(location.isNullOrBlank()||redirects++>=3)throw java.io.IOException()
     target=target.resolve(location)
    }
    connection.connectTimeout=4000;connection.readTimeout=4000;connection.instanceFollowRedirects=false
    try{if(BuildConfig.DEBUG)android.util.Log.d("PrimioPlayer","Content logo HTTP ${connection.responseCode}");if(connection.responseCode==200){val bytes=connection.inputStream.use{stream->
      val output=java.io.ByteArrayOutputStream();val buffer=ByteArray(8192)
      while(output.size()<=2_000_000){val count=stream.read(buffer);if(count<0)break;output.write(buffer,0,count)}
      output.toByteArray()
     };if(bytes.size<=2_000_000){
      val bounds=android.graphics.BitmapFactory.Options().apply{inJustDecodeBounds=true}
      android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.size,bounds)
      val decoding=android.graphics.BitmapFactory.Options().apply{inSampleSize=1};while(max(bounds.outWidth,bounds.outHeight)/decoding.inSampleSize>1024)decoding.inSampleSize*=2
      val bitmap=android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.size,decoding);val trimmed=bitmap?.let{trimLogo(it)};if(trimmed!=null)runOnUiThread{if(!isFinishing&&!isDestroyed){view.setImageBitmap(trimmed);view.layoutParams=LinearLayout.LayoutParams(-1,min(dp(190),(resources.displayMetrics.heightPixels*.4f).toInt()));loadingLabel.visibility=View.GONE}}}}}finally{connection.disconnect()}
   }catch(e:Exception){if(BuildConfig.DEBUG)android.util.Log.d("PrimioPlayer","Content logo unavailable: "+e.javaClass.simpleName)}
  }.start()
 }
 private fun trimLogo(bitmap:android.graphics.Bitmap):android.graphics.Bitmap{
  if(!bitmap.hasAlpha())return bitmap
  var left=bitmap.width;var top=bitmap.height;var right=-1;var bottom=-1
  val pixels=IntArray(bitmap.width*bitmap.height);bitmap.getPixels(pixels,0,bitmap.width,0,0,bitmap.width,bitmap.height)
  for(y in 0 until bitmap.height)for(x in 0 until bitmap.width)if(Color.alpha(pixels[y*bitmap.width+x])>16){left=min(left,x);top=min(top,y);right=max(right,x);bottom=max(bottom,y)}
  return if(right>=left&&bottom>=top)android.graphics.Bitmap.createBitmap(bitmap,left,top,right-left+1,bottom-top+1)else bitmap
 }
 // Reuse the decoder surface only for the same queue, session owner and
 // playback configuration. A resume, changed headers or a different player
 // setup still receives an isolated native player.
 internal fun advanceEpisode(next:JSONObject,launch:android.content.Intent):Boolean {
  if(!holdingEpisode||!finalProgressSent||handle==0L||!loaded||!surface.holder.surface.isValid||
     lifecycleStopped||isInPictureInPictureMode||sheet!=null||scrubbing||dragging||
     next.optDouble("position",0.0)!=0.0||next.has("party")||next.optLong("stopAt")>0||
     options.has("downloadId")||next.has("downloadId")||options.optBoolean("ultrawide")||
     (options.optJSONObject("headers")?.length()?:0)>0||(next.optJSONObject("headers")?.length()?:0)>0)return false
  val stable=listOf("offline","hardwareDecoding","language","subtitleLanguage","showSubtitles",
   "cacheSizeGb","syncCues","chapterIntros","chapterRecaps","nightAudio","ultrawide",
   "displayTitle","canCast","canTransfer","canLearn","logo","subtitleFont","customFont",
   "subtitleColor","subtitleOutline","subtitleSize","subtitleBackground","forceSubtitleStyle")
  if(stable.any{options.optString(it)!=next.optString(it)})return false
  try{
   nativeCommand(handle,JSONArray().put("primio-next").put(next.getString("url")).toString())
  }catch(_:Exception){return false}
  handler.removeCallbacks(timer)
  PlayerLaunch.release(intent)
  intent=launch
  for(key in listOf("caFile","cacheDir","audioSession"))if(options.has(key))next.put(key,options.get(key))
  options=next
  options.put("audioShift",sleep.optInt("shift"));command("set","audio-delay",(options.optInt("audioShift")/1000.0).toString())
  smartAudioDone=false;smartCueKey="";rateChecked=false
  holdingEpisode=false
  resumeReplacement=true
  requestedVideoId="";actionId="";autoPlay=false;finalProgressSent=false
  loaded=false;reportedError=false;restorePaused=false;resumeAfterPause=false
  last=JSONObject();duration=0.0;position=0.0;lastSentPosition=Double.NaN
  nextProgress=0L;nextHeartbeat=0L;openedAt=SystemClock.elapsedRealtime();stalledAt=openedAt
  supplyAt=0L;lastSupply=0.0;drops=0;depleting=false
  currentSegment=null;chapters=JSONArray();supplied=null;countdownKey="";countdownSeekFrom=null
  skipped.clear();cancelledSkips.clear();cancelledNext=false
  watchedChanges.clear();inferredPrevious=false;restoredPreferences.clear();recentLines.clear()
  stopHold();seekBurstAt=0L
  episodeLabel.text=options.optString("episodeLabel")
  episodeLabel.visibility=if(episodeLabel.text.isBlank())View.GONE else View.VISIBLE
  loadingLabel.text=options.optString("title","Primio")
  buffering.visibility=View.GONE
  preview.close()
  preview=PrimioPreview(options,previewImage)
  preview.setActive(true)
  command("set","speed",options.optDouble("playbackSpeed",1.0).toString())
  command("set","aid","auto")
  command("set","sid","auto")
  command("set","secondary-sid","no")
  command("set","sub-visibility",if(options.optBoolean("showSubtitles",true))"yes" else "no")
  if(opening==options.optString("mediaSession"))pending.forEach{applyMediaUpdate(it)}
  openingSession("")
  startRemotePolling()
  handler.post(timer)
  return true
 }
 private fun requestEpisode(id:String,automatic:Boolean,fromParty:Boolean=false){
  if(requestedVideoId.isNotBlank()||id.isBlank())return
  if(!fromParty&&party!=null&&id!=options.optString("currentVideoId")){
   command("primio-party",JSONObject().put("action","episode").put("videoId",id).toString())
   return
  }
  requestedVideoId=id;autoPlay=automatic;actionId=java.util.UUID.randomUUID().toString()
  holdingEpisode=automatic && !fromParty && party==null && !isInPictureInPictureMode &&
   options.optBoolean("allowEpisodeHandoff") && options.optString("mediaSession").isNotBlank() &&
   id==options.optString("nextVideoId") && id!=options.optString("currentVideoId")
  if(holdingEpisode){
   // Keep the last frame on screen while the client resolves the next session.
   // A suspended WebView can also recover the final request from its journal.
   command("set","pause","yes")
   stopRemotePolling()
   handler.removeCallbacks(hide)
   overlay.visibility=View.GONE
   nextEpisodeButton.visibility=View.GONE
   skipCountdown.visibility=View.GONE
   skipButton.visibility=View.GONE
   if(supportsPip && Build.VERSION.SDK_INT>=31)runCatching{setPictureInPictureParams(pipParams(false))}
   val request=actionId
   handler.postDelayed({if(actionId==request&&holdingEpisode&&!isFinishing)buffering.visibility=View.VISIBLE},350)
   handler.postDelayed({if(actionId==request&&holdingEpisode&&!isFinishing)finish()},2000)
  }
  emit(true)
  if(!holdingEpisode)finish()
 }
 private fun episodes(){
  handler.removeCallbacks(hide)
  sheet?.dismiss()
  val queue=options.optJSONArray("episodes")?:return
  if(queue.length()==0)return
  val current=options.optString("currentVideoId")
  val gallery=EpisodeGallery(this,queue,current,party,::loadEpisodeImage,{ep->
   val id=ep.getString("id")
   val next=!ep.optBoolean("watched")
   ep.put("watched",next)
   rememberWatched(id,JSONObject().put("videoId",id).put("watched",next)
    .put("updatedAt",System.currentTimeMillis()).put("episode",ep.optInt("episode")).put("season",ep.optInt("season",1))
    .apply{if(id==current){put("position",position);put("duration",duration)}})
   emit(false)
  },{id->requestEpisode(id,false)})
  sheet=gallery
  overlay.visibility=View.GONE
  gallery.setOnDismissListener{if(sheet===gallery){cancelEpisodeImages();sheet=null;showControls()}}
  gallery.show()
 }
 // Only the UI thread changes subscribers. A running decode may finish but
 // queued requests no longer needed by any visible card are dropped now.
 private fun cancelEpisodeImages(view:ImageView?=null,except:String?=null){
  val iterator=pendingImages.iterator()
  while(iterator.hasNext()){
   val (url,request)=iterator.next()
   if(url==except)continue
   if(view==null)request.views.clear() else request.views.remove(view)
   if(request.views.isEmpty()&&imageWorker.remove(request.task))iterator.remove()
  }
 }
 private fun loadEpisodeImage(view:ImageView,url:String,fallback:String=""){
  val target=when{url.startsWith("https://")->url;fallback.startsWith("https://")->fallback;else->null}
  cancelEpisodeImages(view,target)
  if(target==null||isFinishing||isDestroyed||view.tag==target)return
  val uri=try{java.net.URI(target)}catch(_:Exception){return};if(uri.userInfo!=null)return
  episodeImages.get(target)?.let{view.tag=target;view.scaleType=ImageView.ScaleType.CENTER_CROP;view.setImageBitmap(it);return}
  view.tag=target
  pendingImages[target]?.let{it.views.add(view);return}
  val request=PendingImage()
  request.views.add(view)
  request.task=Runnable{
   var bitmap:android.graphics.Bitmap?=null
   try{
    var imageUrl=java.net.URL(target)
    for(redirect in 0..3){
    val imageUri=imageUrl.toURI();if(imageUri.scheme!="https"||imageUri.userInfo!=null)break
    val connection=imageUrl.openConnection() as java.net.HttpURLConnection
    connection.connectTimeout=8000;connection.readTimeout=8000;connection.instanceFollowRedirects=false
    connection.setRequestProperty("User-Agent","Primio/"+BuildConfig.VERSION_NAME)
    connection.setRequestProperty("Accept","image/*")
    try{val status=connection.responseCode
     if(status in listOf(301,302,303,307,308)&&redirect<3){val location=connection.getHeaderField("Location")?:break;imageUrl=java.net.URL(imageUrl,location);continue}
     if(status==200){val bytes=connection.inputStream.use{stream->val out=java.io.ByteArrayOutputStream();val buffer=ByteArray(8192);while(out.size()<=4_000_000){val n=stream.read(buffer);if(n<0)break;out.write(buffer,0,n)};out.toByteArray()}
     if(bytes.size<=4_000_000){val bounds=android.graphics.BitmapFactory.Options().apply{inJustDecodeBounds=true};android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.size,bounds)
      if(bounds.outWidth in 1..4096&&bounds.outHeight in 1..4096){val decoding=android.graphics.BitmapFactory.Options().apply{inSampleSize=1};while(max(bounds.outWidth,bounds.outHeight)/decoding.inSampleSize>512)decoding.inSampleSize*=2;bitmap=android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.size,decoding)}
     }
    }
    break
    }finally{connection.disconnect()}
    }
   }catch(e:Exception){if(BuildConfig.DEBUG)android.util.Log.d("PrimioArtwork",e.javaClass.simpleName)}
   if(bitmap==null&&fallback.startsWith("https://")&&fallback!=target){
    handler.post{val views=pendingImages.remove(target)?.views.orEmpty();if(!isFinishing&&!isDestroyed)views.forEach{v->if(v.tag==target){v.tag=null;loadEpisodeImage(v,fallback,"")}}}
    return@Runnable
   }
   handler.post{val views=pendingImages.remove(target)?.views.orEmpty();if(!isFinishing&&!isDestroyed&&views.isNotEmpty()){bitmap?.let{episodeImages.put(target,it);views.forEach{v->if(v.tag==target){v.scaleType=ImageView.ScaleType.CENTER_CROP;v.setImageBitmap(it)}}}}}
  }
  pendingImages[target]=request
  imageWorker.execute(request.task)
 }
 private fun trackName(track:JSONObject,index:Int):String {
  val raw=track.optString("lang");val aliases=mapOf("fre" to "fr","fra" to "fr","eng" to "en","jpn" to "ja","deu" to "de","ger" to "de","spa" to "es","por" to "pt","ita" to "it","kor" to "ko","zho" to "zh","chi" to "zh")
  val language=if(raw.isBlank()||raw=="und")tr("Langue non précisée") else Locale.forLanguageTag(aliases[raw]?:raw).getDisplayLanguage(Locale.forLanguageTag(PrimioI18n.locale(this))).replaceFirstChar{it.uppercase()}
  val title=track.optString("title").takeIf{it.isNotBlank()};val codec=track.optString("codec").uppercase().takeIf{it.isNotBlank()};val channels=track.optInt("channels").takeIf{it>0}?.let{PrimioI18n.text(this,"{n} canaux",mapOf("n" to it))}
  val details=listOfNotNull(title?.takeUnless{it==language},channels,codec).joinToString(" · ")
    val main=if(raw.isBlank()||raw=="und")PrimioI18n.text(this,"Piste {n}",mapOf("n" to index+1)) else language
    return if(details.isEmpty())main else main+"\n"+details
 }
 private fun selectExternalSubtitle(sub:JSONObject){
  val url=sub.optString("url");if(!url.startsWith("https://")&&!url.startsWith("http://"))return
  val all=last.optJSONArray("tracks")?:JSONArray();val existing=(0 until all.length()).map{all.getJSONObject(it)}.firstOrNull{it.optString("externalUrl")==url}
  if(existing!=null)command("set","sid",existing.optInt("id").toString())else command("sub-add",url,"select",sub.optString("lang"),sub.optString("lang"))
  command("set","sub-visibility","yes")
 }
 private fun languageCode(value:String):String {val v=value.lowercase(Locale.ROOT);return mapOf("fra" to "fr","fre" to "fr","eng" to "en","jpn" to "ja","kor" to "ko","zho" to "zh","chi" to "zh","deu" to "de","ger" to "de","spa" to "es","por" to "pt")[v]?:v}
 private fun forcedTrack(track:JSONObject)=track.optBoolean("forced")||Regex("(?i)forced|forc[ée]s?|signs|songs").containsMatchIn(track.optString("title"))
 private val restoredPreferences=mutableSetOf<String>()
 private fun rememberTrack(type:String,track:JSONObject?,off:Boolean=false){
  restoredPreferences.add(if(type=="audio")"audio" else "subtitle")
  val context=options.optJSONObject("context")
  val preferences=context?.optJSONObject("trackPreferences")?:options.optJSONObject("trackPreferences")?:JSONObject()
  preferences.put(if(type=="audio")"audio" else "subtitle",JSONObject().put("language",languageCode(track?.optString("lang")?:"")).put("title",(track?.optString("title")?:"").take(200)).put("forced",track?.let{forcedTrack(it)}?:false).put("off",off))
  options.put("trackPreferences",preferences);context?.put("trackPreferences",preferences);emit(false)
 }
 private fun restoreTrackPreferences(){
  val preferences=options.optJSONObject("trackPreferences")?:return
  val tracks=last.optJSONArray("tracks")?:return
  val entries=(0 until tracks.length()).map{tracks.getJSONObject(it)}
  for((kind,type) in listOf("audio" to "audio","subtitle" to "sub")){
   if(restoredPreferences.contains(kind))continue
   val pref=preferences.optJSONObject(kind)?:continue
   if(type=="sub"&&pref.optBoolean("off")){command("set","sid","no");restoredPreferences.add(kind);continue}
   val lang=languageCode(pref.optString("language"));val title=pref.optString("title")
   val match=entries.filter{it.optString("type")==type&&(if(lang.isNotBlank())languageCode(it.optString("lang"))==lang else title.isNotBlank()&&it.optString("title")==title)&&(type!="sub"||forcedTrack(it)==pref.optBoolean("forced"))}.maxByOrNull{if(title.isNotBlank()&&it.optString("title")==title)2 else 1}
   if(match!=null){restoredPreferences.add(kind);command("set",if(type=="audio")"aid" else "sid",match.optInt("id").toString());if(type=="sub")command("set","sub-visibility","yes")}
   else if(type=="sub"&&lang.isNotBlank()){
    val external=options.optJSONArray("subtitles")?:JSONArray()
    val sub=(0 until external.length()).map{external.getJSONObject(it)}.firstOrNull{languageCode(it.optString("lang"))==lang&&forcedTrack(it)==pref.optBoolean("forced")}
    if(sub!=null){restoredPreferences.add(kind);selectExternalSubtitle(sub)}
   }
  }
 }
 private fun remainingTime():String {
  if(duration<=position)return ""
  val remaining=duration-position
  val end=System.currentTimeMillis()+(remaining*1000/last.optDouble("speed",1.0).coerceIn(.1,8.0)).toLong()
  val clock=java.text.SimpleDateFormat("HH:mm",Locale.getDefault()).format(java.util.Date(end))
  return tr("Fin à")+" "+clock
 }
 private fun streamInfo(){
  sheet?.dismiss()
  val dialog=PrimioSheet(this,tr("Informations du flux"),true)
  val rows=listOf(tr("Vidéo"),"FPS","Audio",tr("Débit vidéo"),tr("Réseau"),tr("Tampon")).map{
   val row=LinearLayout(this).apply{gravity=Gravity.CENTER_VERTICAL}
   row.addView(text(it,14f).apply{setTextColor(0xffcecece.toInt())},LinearLayout.LayoutParams(0,-2,1f))
   dialog.content.addView(row,LinearLayout.LayoutParams(-1,dp(48)))
   text("—",15f).also{v->v.gravity=Gravity.END;row.addView(v,LinearLayout.LayoutParams(0,-2,1.35f))}
  }
  val refresh=object:Runnable {
   override fun run(){
    if(!dialog.isShowing)return
    val info=last.optJSONObject("info")?:JSONObject()
    fun field(key:String)=if(info.isNull(key))"—" else info.optString(key).take(100)
    fun metric(key:String,scale:Double,unit:String)=if(info.isNull(key))"—" else String.format(Locale.getDefault(),"%.1f %s",info.optDouble(key)*scale,unit)
    rows[0].text=field("video")+"   ·   "+field("width")+" × "+field("height")
    rows[1].text=metric("fps",1.0,"")
    rows[2].text=field("audio")+"   ·   "+field("channels")
    rows[3].text=metric("bps",1e-6,"Mb/s")
    rows[4].text=metric("rate",8e-6,"Mb/s")
    rows[5].text=metric("buffer",1.0,"s")
    handler.postDelayed(this,1000)
   }
  }
  dialog.setOnDismissListener{handler.removeCallbacks(refresh);if(sheet===dialog)sheet=null;showControls()}
  sheet=dialog;dialog.show();refresh.run()
 }
 private fun tracks(){
  handler.removeCallbacks(hide);sheet?.dismiss()
  val dialog=PrimioSheet(this,tr("Audio et sous-titres"),resources.configuration.orientation==android.content.res.Configuration.ORIENTATION_LANDSCAPE)
  val all=last.optJSONArray("tracks")?:JSONArray();val entries=(0 until all.length()).map{all.getJSONObject(it)}
  val columns=LinearLayout(this).apply{orientation=LinearLayout.HORIZONTAL}
  fun option(column:LinearLayout,label:String,selected:Boolean=false,action:()->Unit){
   column.addView(dialog.row(label,selected,action=action).apply{
    textSize=13f;maxLines=2;ellipsize=android.text.TextUtils.TruncateAt.END
   },LinearLayout.LayoutParams(-1,-2).apply{bottomMargin=dp(2)})
  }
  for(type in listOf("audio","sub")){
   val column=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL}
   columns.addView(column,LinearLayout.LayoutParams(0,-2,1f).apply{if(type=="audio")rightMargin=dp(12)})
   column.addView(text(if(type=="audio")"Audio" else tr("Sous-titres"),14f).apply{
    setPadding(dp(6),dp(10),0,dp(8))
    val glyph=PrimioIconDrawable(context,if(type=="audio")"audio" else "subtitles")
    glyph.setBounds(0,0,dp(18),dp(18));setCompoundDrawablesRelative(glyph,null,null,null);compoundDrawablePadding=dp(8)
   })
   val tracks=entries.filter{it.optString("type")==type&&it.optString("externalUrl").isBlank()}
   if(type=="sub")option(column,tr("Désactivés"),entries.none{it.optString("type")=="sub"&&it.optBoolean("selected")}){command("set","sid","no");rememberTrack("sub",null,true);dialog.dismiss()}
   if(tracks.isEmpty())column.addView(text(tr(if(type=="audio")"Aucune piste audio disponible" else "Aucun sous-titre disponible"),12f))
   tracks.forEachIndexed{i,track->option(column,trackName(track,i),track.optBoolean("selected")){command("set",if(type=="audio")"aid" else "sid",track.getInt("id").toString());if(type=="sub")command("set","sub-visibility","yes");rememberTrack(type,track);dialog.dismiss()}}
   if(type=="sub"){
    val external=options.optJSONArray("subtitles")?:JSONArray()
    for(i in 0 until external.length()){val sub=external.getJSONObject(i);val selected=entries.any{it.optString("externalUrl")==sub.optString("url")&&it.optBoolean("selected")};option(column,trackName(JSONObject().put("lang",sub.optString("lang")),i),selected){selectExternalSubtitle(sub);rememberTrack("sub",sub);dialog.dismiss()}}
   }
  }
  dialog.content.addView(columns)
  dialog.link("clock",tr("Minuteur"),sleepLabel()){dialog.dismiss();sleepMenu()}
  dialog.link("clock",tr("Décalage audio"),options.optInt("audioShift").toString()+" ms"){dialog.dismiss();audioShift()}
  dialog.link("subtitles",tr("Ouvrir un fichier de sous-titres"),"SRT · ASS"){dialog.dismiss();pickSubtitle()}
  dialog.link("audio",tr("Normaliser le volume"),tr(if(options.optBoolean("nightAudio"))"Activé" else "Désactivé")){
   val enable=!options.optBoolean("nightAudio")
   applyNormalization(enable)
   dialog.dismiss()
   if(enable&&!options.optBoolean("nightAudio"))feedback(tr("Indisponible"))
   tracks()
  }
  dialog.link("subtitles",tr("Mode apprentissage"),if(secondTrack>0)tr("Activé") else ""){dialog.dismiss();study()}
  dialog.link("style",tr("Style des sous-titres"),if(forceSubtitleStyle)"Primio" else tr("Style intégré")){dialog.dismiss();subtitleStyle()}
  dialog.link("clock",tr("Décalage des sous-titres"),String.format(Locale.forLanguageTag(PrimioI18n.locale(this)),"%+.1f s",options.optDouble("subtitleDelay",0.0))){dialog.dismiss();subtitleDelay()}
  showPlayerSheet(dialog)
 }
 private fun showPlayerSheet(dialog:PrimioSheet){
  dialog.setOnDismissListener{if(sheet===dialog){sheet=null;showControls()}}
  sheet=dialog;dialog.show()
 }
 private var secondTrack=0
 private fun study(){
  val dialog=PrimioSheet(this,tr("Mode apprentissage"),true)
  dialog.backTo{tracks()}
  dialog.section(tr("Deuxième piste de sous-titres"))
  val all=last.optJSONArray("tracks")?:JSONArray()
  val primary=last.optInt("cueId",0)
  dialog.option(tr("Désactivés"),secondTrack==0){secondTrack=0;command("primio-lesson","0");dialog.dismiss()}
  if(primary<=0)dialog.section(tr("Sélectionnez d’abord les sous-titres."))
  else for(i in 0 until all.length()){
   val track=all.getJSONObject(i)
   val id=track.optInt("id")
   if(track.optString("type")!="sub"||id==primary)continue
   dialog.option(trackName(track,i),secondTrack==id){secondTrack=id;command("primio-lesson",id.toString());dialog.dismiss()}
  }
  dialog.section(tr("Répéter une réplique"))
  val lines=recentLines.toList().filter{kotlin.math.abs(it.first-position)<90}
  if(lines.isEmpty())dialog.section(tr("Aucune réplique récente."))
  lines.forEach{(start,line)->
   dialog.option(line){dialog.dismiss();studyLine(start,line)}
  }
  showPlayerSheet(dialog)
 }
 private fun studyLine(start:Double,line:String){
  val dialog=PrimioSheet(this,tr("Mode apprentissage"),true)
  dialog.backTo{study()}
  dialog.section(line)
  if(party==null)dialog.option(tr("Répéter une réplique")){
   val at=(start+options.optDouble("subtitleDelay",0.0)-0.25).coerceAtLeast(0.0)
   command("seek",at.toString(),"absolute+exact");command("set","pause","no");dialog.dismiss()
  }
  if(options.optBoolean("canLearn")){
   dialog.section(tr("Choisir un mot"))
   Regex("[\\p{L}\\p{M}][\\p{L}\\p{M}’'-]{0,62}").findAll(line).map{it.value}.distinct().take(32).forEach{word->
    dialog.option(word){dialog.dismiss();studyWord(word)}
   }
  }
  showPlayerSheet(dialog)
 }
 private fun studyWord(word:String){
  val dialog=PrimioSheet(this,word,true)
  dialog.backTo{study()}
  fun action(translate:Boolean){
   val ctx=options.optJSONObject("context")?:return
   if(!options.optBoolean("canLearn")||ctx.optBoolean("guest"))return
   nativeProgress(JSONObject().put("lesson",JSONObject().put("word",word).put("translate",translate).put("profileId",ctx.optString("profileId")).put("accountId",ctx.optString("accountId"))).toString())
   dialog.dismiss()
  }
  dialog.option(tr("Enregistrer dans mon vocabulaire")){action(false)}
  dialog.section(tr("Seul le mot sélectionné est transmis à Google Traduction à votre demande."))
  dialog.option(tr("Traduire")){action(true)}
  showPlayerSheet(dialog)
 }
 private var smartAudioDone=false
 private var smartCueKey=""
 private var rateChecked=false
 private val localSubs=mutableListOf<File>()
 private val sleep get()=options.optJSONObject("sleepSession")?:JSONObject().also {options.put("sleepSession",it)}
 private fun autoAdvance()=sleep.optInt("count")!=1 && options.optBoolean("autoNextEpisode",true)
 private fun sleepLabel():String {
  val until=sleep.optLong("until")
  return when {
   until>0 -> (((until-System.currentTimeMillis()).coerceAtLeast(0)+59999)/60000).toString()+" min"
   sleep.optInt("count")==1 -> tr("Fin de la lecture")
   sleep.optInt("count")==2 -> tr("Après deux épisodes")
   else -> tr("Désactivé")
  }
 }
 private fun sleepMenu(){
  val d=PrimioSheet(this,tr("Minuteur"),true)
  d.backTo{tracks()}
  fun set(minutes:Int=0,count:Int=0){
   options.put("sleepSession",JSONObject().put("until",if(minutes>0)System.currentTimeMillis()+minutes*60000L else 0L).put("count",count))
   d.dismiss();feedback(sleepLabel())
  }
  d.option(tr("Désactivé")){set()}
  if(party==null){
   d.option(tr("Fin de la lecture")){set(count=1)}
   if(options.optString("nextVideoId").isNotEmpty())d.option(tr("Après deux épisodes")){set(count=2)}
  }
  listOf(15,30,60).forEach{m->d.option("$m min"){set(m)}}
  showPlayerSheet(d)
 }
 private fun audioShift(){
  val d=PrimioSheet(this,tr("Décalage audio"),true)
  d.backTo{tracks()}
  val label=text("",23f).apply{gravity=Gravity.CENTER;accessibilityLiveRegion=View.ACCESSIBILITY_LIVE_REGION_POLITE}
  fun change(delta:Int){
   val ms=if(delta==0)0 else (options.optInt("audioShift")+delta).coerceIn(-10000,10000)
   options.put("audioShift",ms)
   command("set","audio-delay",(ms/1000.0).toString())
   label.text="$ms ms"
  }
  label.text=options.optInt("audioShift").toString()+" ms";d.content.addView(label)
  for(delta in listOf(-50,50))d.option(if(delta<0)"− 50 ms" else "+ 50 ms"){change(delta)}
  d.option(tr("Réinitialiser")){change(0)}
  showPlayerSheet(d)
 }
 private fun pickSubtitle(){
  val intent=android.content.Intent(android.content.Intent.ACTION_OPEN_DOCUMENT).apply{
   addCategory(android.content.Intent.CATEGORY_OPENABLE);type="*/*"
  }
  try{startActivityForResult(intent,925)}catch(_:Exception){feedback(tr("Indisponible"))}
 }
 override fun onActivityResult(requestCode:Int,resultCode:Int,data:android.content.Intent?){
  super.onActivityResult(requestCode,resultCode,data)
  if(requestCode!=925||resultCode!=RESULT_OK)return
  val uri=data?.data?:return
  if(uri.scheme!="content")return
  val owner=options
  Thread{
   var temp:File?=null
   try{
    val ext=contentResolver.query(uri,arrayOf(android.provider.OpenableColumns.DISPLAY_NAME),null,null,null)?.use{c->if(c.moveToFirst())c.getString(0)?.substringAfterLast('.')?.lowercase() else null}
    require(ext=="srt"||ext=="ass")
    val file=File.createTempFile("primio-sub-","."+ext,cacheDir);temp=file
    requireNotNull(contentResolver.openInputStream(uri)).use{input->
     file.outputStream().use{out->
      val buf=ByteArray(16384);var total=0
      while(true){val n=input.read(buf);if(n<0)break;total+=n;require(total<=8*1024*1024);out.write(buf,0,n)}
      require(total>0)
     }
    }
    runOnUiThread{
     if(isDestroyed||isFinishing||owner!==options){file.delete();return@runOnUiThread}
     localSubs.add(file);restoredPreferences.add("subtitle")
     command("sub-add",file.absolutePath,"select",tr("Fichier local"))
     command("set","sub-visibility","yes")
    }
   }catch(_:Exception){temp?.delete();runOnUiThread{if(!isDestroyed)feedback(tr("Choisissez un fichier SRT ou ASS de moins de 8 Mio."))}}
  }.start()
 }
 private fun adjustTracks(){
  val policy=options.optJSONObject("trackPolicy")?:return
  if(policy.optBoolean("rate") && !rateChecked){
   val fps=last.optJSONObject("info")?.optDouble("fps")?.toFloat()?:0f
   if(fps in 10f..120f && surface.holder.surface.isValid){
    rateChecked=true
    runCatching{
     val target=surface.holder.surface
     if(Build.VERSION.SDK_INT>=31)target.setFrameRate(fps,Surface.FRAME_RATE_COMPATIBILITY_FIXED_SOURCE,Surface.CHANGE_FRAME_RATE_ALWAYS)
     else if(Build.VERSION.SDK_INT>=30)target.setFrameRate(fps,Surface.FRAME_RATE_COMPATIBILITY_FIXED_SOURCE)
     else {
      @Suppress("DEPRECATION") val screen=windowManager.defaultDisplay
      val mode=screen.mode
      val best=screen.supportedModes.filter{it.physicalWidth==mode.physicalWidth&&it.physicalHeight==mode.physicalHeight&&abs(it.refreshRate/fps-round(it.refreshRate/fps))<0.005f}.minByOrNull{abs(it.refreshRate-mode.refreshRate)}
      if(best!=null)window.attributes=window.attributes.apply{preferredDisplayModeId=best.modeId}
     }
    }
   }
  }
  val list=last.optJSONArray("tracks")?:return
  val entries=(0 until list.length()).map{list.getJSONObject(it)}
  val active=entries.firstOrNull{it.optString("type")=="audio" && it.optBoolean("selected")}?:return
  if(!smartAudioDone){
   smartAudioDone=true
   if("audio" !in restoredPreferences && options.optJSONObject("trackPreferences")?.has("audio")!=true){
    val choice=TrackPolicy.audio(entries,options)
    if(choice!=null && choice!==active){command("set","aid",choice.getInt("id").toString());return}
   }
  }
  if(!policy.optBoolean("smart")||!options.optBoolean("showSubtitles",true)||"subtitle" in restoredPreferences||options.optJSONObject("trackPreferences")?.has("subtitle")==true)return
  val preferred=options.optString("subtitleLanguage")
  if(preferred.isBlank()||preferred=="auto")return
  val ext=options.optJSONArray("subtitles")?:JSONArray()
  val key=active.optString("id")+":"+entries.size+":"+ext.length()
  if(key==smartCueKey)return
  smartCueKey=key
  val selected=TrackPolicy.subtitle(entries.filter{it.optString("type")=="sub"}+(0 until ext.length()).map{ext.getJSONObject(it)},active.optString("lang"),preferred)
  if(selected==null){command("set","sub-visibility","no");return}
  if(selected.has("url"))selectExternalSubtitle(selected)
  else{command("set","sid",selected.getInt("id").toString());command("set","sub-visibility","yes")}
 }
 private fun subtitleDelay(){
  val dialog=PrimioSheet(this,tr("Décalage des sous-titres"),true)
  dialog.backTo{tracks()}
  val delayValue=text("",25f).apply{setTextColor(PrimioStyle.palette(this@PlayerActivity).accent);gravity=Gravity.CENTER;setPadding(0,dp(6),0,dp(10));accessibilityLiveRegion=View.ACCESSIBILITY_LIVE_REGION_POLITE}
  fun refreshDelay(){delayValue.text=String.format(Locale.forLanguageTag(PrimioI18n.locale(this)),"%+.1f s",options.optDouble("subtitleDelay",0.0))}
  fun adjustDelay(delta:Double?){
   val value=if(delta==null)0.0 else (options.optDouble("subtitleDelay",0.0)+delta).coerceIn(-60.0,60.0)
   options.put("subtitleDelay",value);command("set","sub-delay",value.toString());refreshDelay()
  }
  refreshDelay()
  val delayControls=LinearLayout(this).apply{gravity=Gravity.CENTER_VERTICAL}
  delayControls.addView(PrimioStyle.button(this,"−  "+tr("Plus tôt")){adjustDelay(-0.5)},LinearLayout.LayoutParams(0,-2,1f))
  delayControls.addView(delayValue,LinearLayout.LayoutParams(0,-2,1.3f))
  delayControls.addView(PrimioStyle.button(this,"+  "+tr("Plus tard")){adjustDelay(0.5)},LinearLayout.LayoutParams(0,-2,1f))
  dialog.content.addView(delayControls,LinearLayout.LayoutParams(-1,-2).apply{topMargin=dp(12)})
  dialog.content.addView(dialog.row(tr("Réinitialiser")){adjustDelay(null)}.apply{gravity=Gravity.CENTER})
  dialog.content.addView(text(tr("Un décalage positif affiche les sous-titres plus tard."),12f).apply{setPadding(0,dp(8),0,dp(12))})
  if(recentLines.isNotEmpty()){
   dialog.section(tr("Recaler sur une réplique"))
   recentLines.toList().forEach{(start,line)->
    if(abs(position-start)<=60)dialog.option(format(start)+"   "+line){
     val delay=(position-start).coerceIn(-60.0,60.0)
     options.put("subtitleDelay",delay);command("set","sub-delay",delay.toString());dialog.dismiss()
    }
   }
  }
  showPlayerSheet(dialog)
 }
 private fun subtitleStyle(){
  val dialog=PrimioSheet(this,tr("Style des sous-titres"),true)
  dialog.backTo{tracks()}
  val optionsToRefresh=mutableListOf<()->Unit>()
  fun refreshChoices(){optionsToRefresh.forEach{it()}}
  val accent=PrimioStyle.palette(this).accent
  fun segment(row:LinearLayout,name:String,chosen:()->Boolean,action:()->Unit){
   val option=PrimioStyle.button(this,name){action();refreshChoices()}.apply{
    textSize=12f;gravity=Gravity.CENTER;setPadding(dp(4),dp(4),dp(4),dp(4))
   }
   row.addView(option,LinearLayout.LayoutParams(0,-2,1f).apply{rightMargin=dp(2)})
   optionsToRefresh.add{
    option.isSelected=chosen()
    option.setTextColor(if(option.isSelected)accent else Color.WHITE)
    option.background=GradientDrawable().apply{
     cornerRadius=dp(9).toFloat()
     setColor(if(option.isSelected)androidx.core.graphics.ColorUtils.setAlphaComponent(accent,50) else 0x14ffffff)
     if(option.isFocused)setStroke(dp(1),Color.WHITE)
    }
   }
   option.setOnFocusChangeListener{_,_->refreshChoices()}
  }
  val modes=LinearLayout(this)
  for(force in listOf(false,true))segment(modes,tr(if(force)"Style Primio" else "Style intégré"),{forceSubtitleStyle==force}){
   forceSubtitleStyle=force;options.put("forceSubtitleStyle",force);command("set","sub-ass-override",if(force)"force" else "no")
  }
  dialog.content.addView(modes,LinearLayout.LayoutParams(-1,-2).apply{topMargin=dp(10);bottomMargin=dp(8)})
  val preview=text(tr("Votre histoire commence."),options.optInt("subtitleSize",40)/2f).apply{gravity=Gravity.CENTER;setPadding(dp(12),dp(14),dp(12),dp(14))}
  fun applyStyle(updatePlayer:Boolean=true){
   if(updatePlayer){forceSubtitleStyle=true;options.put("forceSubtitleStyle",true)}
   val custom=options.optJSONObject("customFont")
   val font=when(options.optString("subtitleFont")){"custom"->custom?.optString("family","Roboto")?:"Roboto";"serif"->"Noto Serif";"monospace"->"Droid Sans Mono";else->"Roboto"}
   if(updatePlayer){command("set","sub-ass-override","force");command("set","sub-font-size",options.optInt("subtitleSize",40).toString());command("set","sub-font",font);command("set","sub-color",options.optString("subtitleColor","#FFFFFF"));command("set","sub-border-size",options.optInt("subtitleOutline",2).toString());command("set","sub-back-color",if(options.optBoolean("subtitleBackground"))"#99000000" else "#00000000")}
   preview.textSize=options.optInt("subtitleSize",40)/2f;preview.typeface=if(options.optString("subtitleFont")=="custom"&&custom!=null)runCatching{android.graphics.Typeface.createFromFile(custom.getString("path"))}.getOrDefault(android.graphics.Typeface.DEFAULT) else android.graphics.Typeface.create(font,android.graphics.Typeface.NORMAL);preview.setTextColor(Color.parseColor(options.optString("subtitleColor","#FFFFFF")));preview.setBackgroundColor(if(options.optBoolean("subtitleBackground"))0x99000000.toInt() else Color.TRANSPARENT);preview.setShadowLayer(options.optInt("subtitleOutline",2).toFloat(),0f,0f,Color.BLACK)
  }
  applyStyle(false)
  fun choices(label:String,key:String,values:List<Pair<Any,String>>){
   val line=LinearLayout(this).apply{gravity=Gravity.CENTER_VERTICAL}
   val row=LinearLayout(this)
   line.addView(text(tr(label),13f),LinearLayout.LayoutParams(dp(85),-2))
   val fallback=when(key){"subtitleOutline"->"2";"subtitleSize"->"40";"subtitleBackground"->"false";else->values.first().first.toString()}
   values.forEach{(value,name)->segment(row,name,{options.optString(key,fallback)==value.toString()}){options.put(key,value);applyStyle()}}
   line.addView(row,LinearLayout.LayoutParams(0,-2,1f))
   dialog.content.addView(line,LinearLayout.LayoutParams(-1,-2).apply{bottomMargin=dp(5)})
  }
  choices("Taille","subtitleSize",listOf(32 to tr("Petite"),40 to tr("Moyenne"),48 to tr("Grande"),56 to tr("Très grande")))
  choices("Police","subtitleFont",listOf("sans-serif" to tr("Sans empattement"),"serif" to tr("Avec empattement"),"monospace" to tr("Monospace")))
  options.optJSONObject("customFont")?.let{custom->dialog.content.addView(PrimioStyle.button(this,custom.optString("family")){options.put("subtitleFont","custom");applyStyle();refreshChoices()})}
  choices("Couleur","subtitleColor",listOf("#FFFFFF" to tr("Blanc"),"#F5DE93" to tr("Ivoire"),"#BDE6FF" to tr("Bleu clair"),"#BFE3C2" to tr("Vert clair")))
  choices("Contour","subtitleOutline",listOf(0 to tr("Aucun"),1 to tr("Fin"),2 to tr("Moyen"),4 to tr("Épais")))
  choices("Fond","subtitleBackground",listOf(false to tr("Aucun"),true to tr("Noir")))
  dialog.content.addView(preview)
  refreshChoices()
  showPlayerSheet(dialog)
 }
 private fun unfinished():Boolean {
  if(holdingEpisode)return false
  if(!loaded||reportedError||duration<=0||position/duration>=0.99||last.optBoolean("eof"))return false
  val segments=options.optJSONArray("skipSegments")?:JSONArray()
  return (0 until segments.length()).none{val s=segments.getJSONObject(it);val start=s.optDouble("start",-1.0);val end=s.optDouble("end",-1.0);val reference=s.optDouble("episodeLength",0.0);s.optString("kind")=="outro"&&!cancelledSkips.contains(start)&&start>=0&&end>start&&end<=duration&&position>=start&&(reference==0.0||abs(duration-reference)<max(10.0,duration*0.03))}
 }
 private data class PipSnapshot(val paused:Boolean,val autoEnter:Boolean,val aspect:Double,val fill:Boolean,val left:Int,val top:Int,val width:Int,val height:Int)
 private val supportsPip by lazy{packageManager.hasSystemFeature(android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE)}
 private val surfaceLocation=IntArray(2)
 private var pipSnapshot:PipSnapshot?=null
 private fun updatePipParams(paused:Boolean){
  if(!supportsPip)return
  surface.getLocationInWindow(surfaceLocation)
  val current=PipSnapshot(paused,unfinished(),last.optDouble("videoAspect",16.0/9.0),fillScreen,surfaceLocation[0],surfaceLocation[1],surface.width,surface.height)
  if(current==pipSnapshot)return
  setPictureInPictureParams(pipParams(current.autoEnter))
  pipSnapshot=current
 }
 private fun pipParams(autoEnter:Boolean=unfinished()):android.app.PictureInPictureParams {
  val aspect=last.optDouble("videoAspect",16.0/9.0).takeIf{it.isFinite()&&it>0}?:16.0/9.0
  val builder=android.app.PictureInPictureParams.Builder().setAspectRatio(android.util.Rational((aspect.coerceIn(1.0/2.39,2.39)*10000).roundToInt(),10000))
  val paused=last.optBoolean("paused")
  val action=android.content.Intent(this,PipReceiver::class.java).setAction(if(paused)"fr.azks.primio.PIP_PLAY" else "fr.azks.primio.PIP_PAUSE")
  val pending=android.app.PendingIntent.getBroadcast(this,if(paused)1 else 2,action,android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE)
  val label=tr(if(paused)"Lecture" else "Pause")
  builder.setActions(listOf(android.app.RemoteAction(android.graphics.drawable.Icon.createWithResource(this,if(paused)android.R.drawable.ic_media_play else android.R.drawable.ic_media_pause),label,label,pending)))
  if(::surface.isInitialized&&surface.width>0&&surface.height>0){
   val location=IntArray(2);surface.getLocationInWindow(location)
   val w=surface.width;val h=surface.height
   val videoW=if(fillScreen)w else min(w,(h*aspect).roundToInt())
   val videoH=if(fillScreen)h else min(h,(w/aspect).roundToInt())
   val x=location[0]+(w-videoW)/2;val y=location[1]+(h-videoH)/2
   builder.setSourceRectHint(android.graphics.Rect(x,y,x+videoW,y+videoH))
  }
  if(Build.VERSION.SDK_INT>=31)builder.setAutoEnterEnabled(autoEnter).setSeamlessResizeEnabled(true)
  return builder.build()
 }
 private fun enterPip():Boolean {
  if(!unfinished()||!supportsPip)return false
  return try{sheet?.dismiss();emit(false);enterPictureInPictureMode(pipParams())}catch(e:Exception){false}
 }
 private fun leavePlayer(){if(reportedError||!enterPip())finish()}
 override fun onUserLeaveHint(){super.onUserLeaveHint();if(Build.VERSION.SDK_INT<31)enterPip()}
 override fun onPictureInPictureModeChanged(inPip:Boolean,configuration:android.content.res.Configuration){
  stopHold()
  super.onPictureInPictureModeChanged(inPip,configuration)
  party?.pictureInPicture(inPip)
  updateBlur(!inPip&&overlay.visibility==View.VISIBLE)
  command("set","panscan",if(inPip)"0" else if(fillScreen)"1" else "0")
  if(::surface.isInitialized){surface.holder.setSizeFromLayout();surface.requestLayout()}
  if(inPip){skipCountdown.visibility=View.GONE;overlay.visibility=View.GONE;skipButton.visibility=View.GONE;nextEpisodeButton.visibility=View.GONE;gestureLabel.visibility=View.GONE;clearLevels.run();seekFeedback.visibility=View.GONE}else{if(lifecycleStopped){finish()}else showControls()}
 }
 private var lifecycleStopped=false
 override fun onStart(){super.onStart();lifecycleStopped=false;startRemotePolling()}
 override fun onStop(){super.onStop();lifecycleStopped=true;stopRemotePolling();if(isInPictureInPictureMode){command("set","pause","yes");emit(false)}}
 override fun onPause(){resumeReplacement=false;stopHold();if(::seek.isInitialized)seek.cancelDrag();if(::preview.isInitialized)preview.setActive(false);endScrub(false);if(isInPictureInPictureMode){emit(false);super.onPause();return};resumeAfterPause=!holdingEpisode&&handle!=0L&&!last.optBoolean("paused");command("set","pause","yes");emit(false);super.onPause()}
 override fun onResume(){super.onResume();if(::preview.isInitialized)preview.setActive(true);if(resumeAfterPause){command("set","pause","no");resumeAfterPause=false}}
 private fun showSeekPreview(fraction:Float){
  seek.previewFraction=fraction
  previewTime.text=format(duration*fraction)
  val delta=duration*fraction-position
  previewDelta.text=(if(delta>=0)"+ " else "− ")+format(abs(delta))
  val trackLocation=IntArray(2);val overlayLocation=IntArray(2)
  seek.getLocationOnScreen(trackLocation);overlay.getLocationOnScreen(overlayLocation)
  val cursorX=trackLocation[0]-overlayLocation[0]+dp(14)+(seek.width-dp(28))*fraction
  val cursorY=trackLocation[1]-overlayLocation[1]+seek.height/2f
  previewPanel.layoutParams=FrameLayout.LayoutParams(dp(152),dp(86),Gravity.TOP or Gravity.START).apply{
   leftMargin=(cursorX-dp(76)).toInt().coerceIn(dp(8),(overlay.width-dp(160)).coerceAtLeast(dp(8)))
   topMargin=(cursorY-dp(108)).toInt().coerceAtLeast(dp(8))
  }
  previewPanel.visibility=View.VISIBLE;previewPanel.bringToFront();preview.show(duration*fraction)
 }
 private fun updateFinishedDownload(id:String,delete:Boolean):Boolean{
  // An unreadable index or unavailable volume must not interrupt player teardown.
  // Never delete the file if the watched flag could not be persisted first.
  return try{
   val store=DownloadStore(this)
   if(delete)store.remove(id) else store.markWatched(id)
   true
  }catch(error:Exception){
   val action=if(delete)"removal" else "mark"
   android.util.Log.w("PrimioPlayer","Download $action failed: ${error.javaClass.simpleName}")
   false
  }
 }
 override fun onDestroy(){
  localSubs.forEach{it.delete()}
  stopRemotePolling()
  if(isFinishing)PlayerLaunch.release(intent)
  imageWorker.shutdownNow()
  pendingImages.clear()
  episodeImages.evictAll()
  if(::preview.isInitialized)preview.close()
  val download=(options.opt("downloadId") as? String).orEmpty()
  val marked=download.isNotBlank()&&duration>0&&position/duration>=0.95&&
   updateFinishedDownload(download,false)
  if(active?.get()===this){active=null;DownloadStore.playingId=""}
  breathing?.cancel()
  handler.removeCallbacksAndMessages(null)
  sheet?.dismiss()
  emit(true)
  release()
  if(marked&&options.optBoolean("deleteWatched"))updateFinishedDownload(download,true)
  if(::focus.isInitialized)audio.abandonAudioFocusRequest(focus)
  super.onDestroy()
 }
}
