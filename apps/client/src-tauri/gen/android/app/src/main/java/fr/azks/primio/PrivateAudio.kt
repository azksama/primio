package fr.azks.primio

import android.content.*
import android.media.*
import android.os.*
import android.util.Base64
import android.view.WindowManager
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import java.io.File
import java.security.KeyStore
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs

@Synchronized internal fun exportPlayerCertificates(context:Context):String {
 val file=File(context.filesDir,"system-ca.pem")
 val store=KeyStore.getInstance("AndroidCAStore").apply{load(null)}
 file.bufferedWriter().use{writer->
  val aliases=store.aliases()
  while(aliases.hasMoreElements()){
   val certificate=store.getCertificate(aliases.nextElement())?:continue
   writer.write("-----BEGIN CERTIFICATE-----\n")
   writer.write(Base64.encodeToString(certificate.encoded,Base64.NO_WRAP).chunked(64).joinToString("\n"))
   writer.write("\n-----END CERTIFICATE-----\n")
  }
 }
 return file.absolutePath
}

// One audio-only mpv instance. All handle access, including the watchdog, uses
// the main looper. It never writes playhead data or participates in handoff.
class PrivateAudio(private val activity:MainActivity) {
 private external fun nativeCreate(owner:Context,context:Context,options:String):Long
 private external fun nativeCommand(handle:Long,command:String)
 private external fun nativeState(handle:Long):String
 private external fun nativeDestroy(handle:Long)
 private val audio=activity.getSystemService(AudioManager::class.java)
 private val handler=Handler(Looper.getMainLooper())
 private val timeout=Runnable{stop()}
 private val unplug=object:BroadcastReceiver(){override fun onReceive(c:Context?,i:Intent?){stop()}}
 private var handle=0L
 private var owner=""
 private var keep=false
 private var focus:AudioFocusRequest?=null
 private var lastSeek=0L
 private val attributes=AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build()
 private val privateRoutes=setOf(AudioDeviceInfo.TYPE_WIRED_HEADSET,AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
  AudioDeviceInfo.TYPE_USB_HEADSET,AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,AudioDeviceInfo.TYPE_BLE_HEADSET,AudioDeviceInfo.TYPE_HEARING_AID)
 // API 26–32 can enumerate connected outputs but not the selected media
 // route. Observe a silent track with the same media attributes before mpv
 // is allowed to unpause. Never change system volume or force an output.
 private var routeTrack:AudioTrack?=null
 private val routeChanged=AudioRouting.OnRoutingChangedListener { track ->
  if(track===routeTrack && track.routedDevice?.type !in privateRoutes)stop()
 }
 private fun watchRoute(){
  if(Build.VERSION.SDK_INT>=33)return
  val frames=4800
  val pcm=ShortArray(frames)
  val track=AudioTrack.Builder().setAudioAttributes(attributes)
   .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
    .setSampleRate(48000).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
   .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(frames*2).build()
  routeTrack=track
  check(track.write(pcm,0,pcm.size)==pcm.size)
  check(track.setLoopPoints(0,frames,-1)==AudioTrack.SUCCESS)
  track.addOnRoutingChangedListener(routeChanged,handler)
  track.play()
 }
 private fun headset():Boolean {
  // A connected Bluetooth device may not be the selected media destination.
  if(Build.VERSION.SDK_INT>=33){
   val routes=audio.getAudioDevicesForAttributes(attributes)
   return routes.isNotEmpty()&&routes.all{it.type in privateRoutes}
  }
  val playing=routeTrack
  if(playing!=null)return playing.routedDevice?.type in privateRoutes
  return audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any{it.type in privateRoutes}
 }
 private fun command(vararg args:String){if(handle!=0L)nativeCommand(handle,JSONArray(args.toList()).toString())}
 private fun open(id:String,args:JSONObject){
  stop()
  check(headset())
  owner=id
  keep=activity.window.attributes.flags and WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON!=0
  activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  val request=AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
   .setAudioAttributes(attributes)
   .setOnAudioFocusChangeListener({if(it<0&&owner==id)stop()},handler).build()
  focus=request
  check(audio.requestAudioFocus(request)==AudioManager.AUDIOFOCUS_REQUEST_GRANTED)
  watchRoute()
  androidx.core.content.ContextCompat.registerReceiver(activity,unplug,IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
   androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED)
  val options=JSONObject().put("url",args.getString("url")).put("headers",args.getJSONObject("headers"))
   .put("privateAudio",true).put("language",args.optString("language")).put("showSubtitles",false)
   .put("caFile",exportPlayerCertificates(activity)).put("position",args.optDouble("position",0.0).coerceIn(0.0,1e7))
  handle=nativeCreate(activity.applicationContext,activity.applicationContext,options.toString())
  check(handle!=0L)
 }
 fun stop(){
  if(owner.isEmpty())return
  owner=""
  val old=handle
  handle=0L
  handler.removeCallbacks(timeout)
  if(old!=0L)runCatching{nativeCommand(old,"[\"set\",\"pause\",\"yes\"]");nativeDestroy(old)}
  val track=routeTrack
  routeTrack=null
  if(track!=null){
   runCatching{track.removeOnRoutingChangedListener(routeChanged)}
   runCatching{track.release()}
  }
  lastSeek=0L
  runCatching{activity.unregisterReceiver(unplug)}
  focus?.let{audio.abandonAudioFocusRequest(it)}
  focus=null
  if(!keep)activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
 }
 fun handle(args:JSONObject,invoke:Invoke){
  val id=args.getString("id")
  try {
   val method=args.getString("action")
   if(method=="stop"){if(owner==id)stop();invoke.resolve();return}
   if(method!="start" && owner!=id){invoke.reject("Listening ended");return}
   if(!headset()){
    stop()
    invoke.resolve(JSObject().apply{put("headset",false)})
    return
   }
   if(method=="start")open(id,args)
   if(owner!=id||handle==0L){invoke.reject("Listening ended");return}
   handler.removeCallbacks(timeout)
   handler.postDelayed(timeout,4200)
   val state=JSONObject(nativeState(handle))
   check(state.isNull("error")&&!state.optBoolean("eof"))
   val duration=state.optDouble("duration",0.0)
   val ready=state.optBoolean("loaded")&&duration>0&&state.optBoolean("hasAudio")&&headset()
   val buffering=state.optBoolean("buffering")
   if(method=="sync"&&ready){
    check(abs(duration-args.getDouble("duration"))<=2.0)
    val diff=args.getDouble("position").coerceIn(0.0,duration)-state.optDouble("position",0.0)
    val paused=args.optBoolean("paused",true)||!args.optBoolean("ack")
    val now=SystemClock.elapsedRealtime()
    val rate=args.optDouble("speed",1.0).coerceIn(.25,4.0)
    val seek=abs(diff)>.42&&now-lastSeek>1400
    if(seek&&!buffering){
     lastSeek=now
     command("seek",args.getDouble("position").coerceIn(0.0,duration).toString(),"absolute+exact")
    }
    val adjustment=if(!seek&&!paused&&abs(diff)>.055)(diff*.18).coerceIn(-.035,.035)else 0.0
    command("set","speed",(rate+adjustment).toString())
    command("set","pause",if(paused)"yes" else "no")
   }
   invoke.resolve(JSObject().apply{
    put("headset",true);put("ready",ready);put("buffering",buffering)
    put("duration",duration);put("position",state.optDouble("position",0.0))
   })
  }catch(_:Exception){if(owner==id)stop();invoke.reject("Private listening unavailable")}
 }
}
