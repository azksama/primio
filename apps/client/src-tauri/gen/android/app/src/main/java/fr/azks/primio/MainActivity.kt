package fr.azks.primio
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
class MainActivity:TauriActivity(),PrimioThemeOwner {
 val headphones by lazy {PrivateAudio(this)}
 override fun onStop(){headphones.stop();super.onStop()}
 private var appWebView:WebView?=null
 override var primioTheme:org.json.JSONObject?=null
 fun applyTheme(value:org.json.JSONObject){
  primioTheme=value
  val palette=PrimioPalette.from(this)
  window.decorView.setBackgroundColor(palette.background)
  WindowInsetsControllerCompat(window,window.decorView).apply{isAppearanceLightStatusBars=palette.light;isAppearanceLightNavigationBars=palette.light}
  getSharedPreferences("primio-appearance",0).edit().putString("theme",value.toString()).apply()
 }
 private var tvScan:app.tauri.plugin.Invoke?=null
 private val scanTv=registerForActivityResult(com.journeyapps.barcodescanner.ScanContract()){ result ->
  val pending=tvScan ?: return@registerForActivityResult
  tvScan=null
  val raw=result.contents
  // Only release the public TV lookup to the WebView, never a scanned link or text.
  val reference=raw?.let { PrimioTvCode.reference(it) }
  val reply=app.tauri.plugin.JSObject()
  reply.put("status",when {
   reference!=null -> "ok"
   raw!=null -> "invalid"
   checkSelfPermission(android.Manifest.permission.CAMERA)!=android.content.pm.PackageManager.PERMISSION_GRANTED -> "denied"
   else -> "cancelled"
  })
  if(reference!=null)reply.put("reference",reference)
  pending.resolve(reply)
 }
 fun scanTvCode(invoke:app.tauri.plugin.Invoke)=runOnUiThread{
  if(tvScan!=null || isFinishing || isDestroyed || PrimioStyle.television(this) ||
     !packageManager.hasSystemFeature(android.content.pm.PackageManager.FEATURE_CAMERA_ANY)){
   invoke.reject("Scanner unavailable")
   return@runOnUiThread
  }
  tvScan=invoke
  try {
   val scan=com.journeyapps.barcodescanner.ScanOptions()
    .setDesiredBarcodeFormats(com.journeyapps.barcodescanner.ScanOptions.QR_CODE)
    .setPrompt(PrimioI18n.text(this,"Scannez le QR code affiché sur la TV"))
    .setBeepEnabled(false).setBarcodeImageEnabled(false).setOrientationLocked(false)
   scanTv.launch(scan)
  } catch (_:Exception) {
   tvScan=null
   invoke.reject("Scanner unavailable")
  }
 }
 private var speech:app.tauri.plugin.Invoke?=null
 private val speechHandler=android.os.Handler(android.os.Looper.getMainLooper())
 private val speechTimeout=Runnable{speech?.reject("Voice recognition timed out");speech=null}
 fun recognizeSpeech(invoke:app.tauri.plugin.Invoke,language:String){runOnUiThread{
  if(speech!=null){invoke.reject("Voice recognition is already active");return@runOnUiThread}
  try{val intent=android.content.Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL,android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE,language).putExtra(android.speech.RecognizerIntent.EXTRA_MAX_RESULTS,1)
   speech=invoke;startActivityForResult(intent,913);speechHandler.postDelayed(speechTimeout,60000)
  }catch(_:Exception){speech=null;invoke.reject("Voice recognition unavailable")}
 }}
 private var saving:Pair<app.tauri.plugin.Invoke,String>?=null
 fun savePreferences(call:app.tauri.plugin.Invoke,content:String)=runOnUiThread{
  if(saving!=null){call.reject("Export en cours");return@runOnUiThread}
  saving=Pair(call,content)
  try {
   startActivityForResult(android.content.Intent(android.content.Intent.ACTION_CREATE_DOCUMENT)
    .addCategory(android.content.Intent.CATEGORY_OPENABLE).setType("application/json")
    .putExtra(android.content.Intent.EXTRA_TITLE,"Primio.json"),924)
  } catch(_:Exception){saving=null;call.reject("Export indisponible")}
 }
 override fun onActivityResult(requestCode:Int,resultCode:Int,data:android.content.Intent?){
  super.onActivityResult(requestCode,resultCode,data)
  if(requestCode==924){
   val (call,content)=saving?:return
   saving=null
   val uri=data?.data
   if(resultCode!=RESULT_OK||uri==null){call.resolve(app.tauri.plugin.JSObject());return}
   Thread{try{
    require(uri.scheme=="content")
    requireNotNull(contentResolver.openOutputStream(uri,"wt")).use{it.write(content.toByteArray())}
    call.resolve(app.tauri.plugin.JSObject().apply{put("saved",true)})
   }catch(_:Exception){call.reject("Écriture impossible")}}.start()
   return
  }
  if(requestCode==913){speechHandler.removeCallbacks(speechTimeout);val result=data?.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS)?.firstOrNull().orEmpty();speech?.resolve(app.tauri.plugin.JSObject().put("text",if(resultCode==RESULT_OK)result else "") as app.tauri.plugin.JSObject);speech=null}
 }
 private var reader:android.speech.tts.TextToSpeech?=null
 private var reading:app.tauri.plugin.Invoke?=null
 private fun stopReader(){
  reader?.stop();reader?.shutdown();reader=null
  reading?.resolve();reading=null
 }
 fun say(call:app.tauri.plugin.Invoke,text:String,language:String){runOnUiThread{
  stopReader()
  if(text.isBlank()){
   if(speech!=null){finishActivity(913);speechHandler.removeCallbacks(speechTimeout);speech?.resolve();speech=null}
   call.resolve()
   return@runOnUiThread
  }
  reading=call
  fun finish(ok:Boolean){runOnUiThread{
   if(reading===call){
    reading=null;stopReader()
    if(ok)call.resolve() else call.reject("Voice unavailable")
   }
  }}
  reader=android.speech.tts.TextToSpeech(this){status->
   if(reading===call){
    val engine=reader
    if(status!=android.speech.tts.TextToSpeech.SUCCESS||engine==null||engine.setLanguage(java.util.Locale.forLanguageTag(language))<0)finish(false)
    else{
     // Keep the installed regional voice, preferring higher quality offline variants.
     runCatching {
      val region=engine.voice?.locale ?: java.util.Locale.forLanguageTag(language)
      engine.voices?.filter { it.locale==region && !it.isNetworkConnectionRequired &&
       !it.features.orEmpty().contains(android.speech.tts.TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) }
       ?.maxByOrNull { it.quality }?.let { engine.voice=it }
     }
     engine.setOnUtteranceProgressListener(object:android.speech.tts.UtteranceProgressListener(){
      override fun onStart(id:String?){}
      override fun onDone(id:String?){finish(true)}
      override fun onError(id:String?){finish(false)}
     })
     if(engine.speak(text.take(3800),android.speech.tts.TextToSpeech.QUEUE_FLUSH,null,"primio")<0)finish(false)
    }
   }
  }
 }}
 override fun onDestroy(){saving?.first?.reject("Activity closed");saving=null;tvScan?.reject("Activity closed");tvScan=null;stopReader();speechHandler.removeCallbacks(speechTimeout);speech?.reject("Activity closed");speech=null;super.onDestroy()}

 override fun onWebViewCreate(webView:WebView){
  super.onWebViewCreate(webView)
  appWebView=webView
  if(PrimioStyle.television(this)){
   // Hand the first D-pad event to the web app, not Android's default
   // centre-of-document search across the entire catalogue.
   webView.isFocusableInTouchMode=true
   webView.post{if(!isFinishing && !webView.hasFocus())webView.requestFocus()}
  }
  webView.setBackgroundColor(getColor(R.color.primio_background))
  WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
  // App chrome is fixed-size; PlayerActivity handles video pinch gestures separately.
  webView.settings.setSupportZoom(false)
  webView.settings.builtInZoomControls=false
  webView.settings.displayZoomControls=false
 }
 override fun onCreate(savedInstanceState:Bundle?){
  PrimioDiagnostics.install(applicationContext)
  enableEdgeToEdge();super.onCreate(savedInstanceState)
  onBackPressedDispatcher.addCallback(this,object:OnBackPressedCallback(true){
   override fun handleOnBackPressed(){
    val tv=PrimioStyle.television(this@MainActivity)
    appWebView?.evaluateJavascript("window.dispatchEvent(new Event('primio:back',{cancelable:true})) && document.documentElement.classList.contains('tv-mode')"){result->
     if(tv && result=="true" && !isFinishing)moveTaskToBack(true)
    }
   }
  })
  PrimioUpdate.cleanup(this)
  WindowInsetsControllerCompat(window,window.decorView).isAppearanceLightStatusBars=false
  runCatching{org.json.JSONObject(getSharedPreferences("primio-appearance",0).getString("theme","{}")?:"{}")}.getOrNull()?.let{applyTheme(it)}
  val content=findViewById<View>(android.R.id.content)
  ViewCompat.setOnApplyWindowInsetsListener(content){view,insets->val bars=insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout());view.setPadding(bars.left,bars.top,bars.right,bars.bottom);WindowInsetsCompat.CONSUMED}
 }
}
