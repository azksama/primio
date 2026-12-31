package fr.azks.primio

import android.app.Activity
import android.content.Intent
import android.net.Uri
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import app.tauri.plugin.Invoke

@InvokeArg class NotificationArgs { var request:Boolean=false }
@InvokeArg class AuthArgs { var register:Boolean=false;var success:Boolean=false;var message:String="" }
@InvokeArg class StoreArgs { var key:String=""; var value:String="" }
@InvokeArg class LinkArgs { var url:String="";var browser:Boolean=false }

// Resolve a neutral HTTPS address so a domain-specific app link cannot take
// over sign-in. Only the chosen browser receives the authorization request.
internal fun signInBrowser(context:android.content.Context,uri:Uri):Intent {
 require(uri.scheme=="https" && uri.host=="auth.openai.com")
 val probe=Intent(Intent.ACTION_VIEW,Uri.parse("https://browser.invalid/")).addCategory(Intent.CATEGORY_BROWSABLE)
 val pm=context.packageManager
 val flags=android.content.pm.PackageManager.MATCH_DEFAULT_ONLY
 val preferred=pm.resolveActivity(probe,flags)?.activityInfo?.packageName
 val browsers=pm.queryIntentActivities(probe,flags).map{it.activityInfo.packageName}.distinct()
 val choices=browsers.map{Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE).setPackage(it)}
 return choices.find{it.`package`==preferred} ?: choices.singleOrNull()
   ?: Intent.createChooser(choices.first(),null).putExtra(Intent.EXTRA_INITIAL_INTENTS,choices.drop(1).toTypedArray())
}
@InvokeArg class PlayArgs {
 var playerExtra:String="{}"
 var progressContext:String="{}"
 var url:String=""; var title:String=""; var external:Boolean=false; var position:Double=0.0
 var headers:Map<String,String> = emptyMap()
 var subtitles:List<Map<String,String>> = emptyList()
 var language:String="fra"; var showSubtitles:Boolean=true
 var skipSegments:List<Map<String,Any>> = emptyList();var autoSkipIntro:Boolean=false
 var subtitleLanguage:String="fra";var seekBackward:Int=10;var seekForward:Int=10
 var subtitleSize:Int=40;var playbackSpeed:Double=1.0;var hardwareDecoding:Boolean=true;var cacheSizeGb:Double=1.0
}
@InvokeArg class DownloadArgs {var url:String="";var title:String="";var metadata:String="{}";var headers:Map<String,String> = emptyMap();var wifiOnly:Boolean=true}
@InvokeArg class InspectArgs{ var id:String="";var profileId:String="";var accountId:String="" }
@InvokeArg class IdArgs {var id:String="";var options:String="{}"}
@InvokeArg class UpdateArgs {var path:String=""}
@InvokeArg class TextArgs {var text:String=""}
@InvokeArg class MediaUpdateArgs {var value:String=""}
@InvokeArg class CastArgs {var action:String="";var data:String="{}"}
@TauriPlugin
class PrimioPlugin(private val activity:Activity):Plugin(activity) {
 @Command fun setTheme(invoke:Invoke){val args=invoke.parseArgs(StoreArgs::class.java);activity.runOnUiThread{try{require(args.value.length<=4096);(activity as? MainActivity)?.applyTheme(org.json.JSONObject(args.value));invoke.resolve()}catch(_:Exception){invoke.reject("Invalid theme")}}}
 @Command fun privateAudio(invoke:Invoke){
  val input=org.json.JSONObject(invoke.parseArgs(TextArgs::class.java).text)
  activity.runOnUiThread{(activity as? MainActivity)?.headphones?.handle(input,invoke)?:invoke.reject("No audio output")}
 }
 @Command fun exportPreferences(invoke:Invoke){
  (activity as MainActivity).savePreferences(invoke,invoke.parseArgs(TextArgs::class.java).text)
 }
 @Command fun television(invoke:Invoke){
  val params=invoke.parseArgs(CastArgs::class.java)
  PrimioWatchNext.worker.execute{
   try{PrimioWatchNext.update(activity,org.json.JSONArray(params.data));invoke.resolve(JSObject())}
   catch(_:Exception){invoke.reject("Watch Next unavailable")}
  }
 }
 @Command fun voiceReply(invoke:Invoke){
  val a=org.json.JSONObject(invoke.parseArgs(TextArgs::class.java).text)
  (activity as? MainActivity)?.say(invoke,a.optString("text"),a.optString("language"))?:invoke.reject("Voice unavailable")
 }
 @Command fun voiceSearch(invoke:Invoke){val a=invoke.parseArgs(TextArgs::class.java);(activity as? MainActivity)?.recognizeSpeech(invoke,a.text)?:invoke.reject("Voice recognition unavailable")}
 @Command fun scanTvCode(invoke:Invoke) {
  (activity as? MainActivity)?.scanTvCode(invoke) ?: invoke.reject("Scanner unavailable")
 }
 @Command fun googleCast(invoke:Invoke){val args=invoke.parseArgs(CastArgs::class.java);PrimioCast.execute(activity,args.action,org.json.JSONObject(args.data),invoke)}
 @Command fun unmetered(invoke:Invoke){
  val connection=activity.getSystemService(android.net.ConnectivityManager::class.java)
  val allowed=runCatching{connection.activeNetwork!=null&&!connection.isActiveNetworkMetered}.getOrDefault(false)
  invoke.resolve(JSObject().put("ok",allowed) as JSObject)
 }
 @Command fun openingPolicy(invoke: Invoke) {
  val tv = PrimioStyle.television(activity)
  val config = activity.resources.configuration
  val policy = JSObject()
  policy.put("play", android.animation.ValueAnimator.areAnimatorsEnabled() &&
   activity.intent?.action != Intent.ACTION_VIEW)
  policy.put("tablet", !tv && config.smallestScreenWidthDp >= 600)
  invoke.resolve(policy)
 }
 @Command fun tvNavigationSound(invoke:Invoke){
  val sound=when(invoke.parseArgs(TextArgs::class.java).text){
   "ArrowLeft" -> android.view.SoundEffectConstants.NAVIGATION_LEFT
   "ArrowRight" -> android.view.SoundEffectConstants.NAVIGATION_RIGHT
   "ArrowUp" -> android.view.SoundEffectConstants.NAVIGATION_UP
   "ArrowDown" -> android.view.SoundEffectConstants.NAVIGATION_DOWN
   else -> return invoke.reject("Invalid direction")
  }
  activity.runOnUiThread{
   if(activity.hasWindowFocus()) activity.window.decorView.playSoundEffect(sound)
   invoke.resolve()
  }
 }
 @Command fun tvDevice(invoke:Invoke){val tv=PrimioStyle.television(activity);invoke.resolve(JSObject().put("tv",tv) as JSObject)}
 @Command fun crashReport(invoke:Invoke){try{invoke.resolve(JSObject().put("report",PrimioDiagnostics.report(activity)) as JSObject)}catch(_:Exception){invoke.reject("Diagnostic unavailable")}}
 private fun tr(s:String)=PrimioI18n.text(activity,s)
 private var auth:PrimioAuth?=null
 @Command fun installUpdate(invoke:Invoke){val args=invoke.parseArgs(UpdateArgs::class.java);activity.runOnUiThread{try{PrimioUpdate.install(activity,args.path);invoke.resolve()}catch(e:Exception){invoke.reject(e.message?:"Installation impossible")}}}
 @Command fun notificationConfig(invoke:Invoke){try{PrimioNotifications.configure(activity,invoke.parseArgs(StoreArgs::class.java).value);invoke.resolve()}catch(e:Exception){invoke.reject("Notification configuration failed")}}
 @Command fun notificationPermission(invoke:Invoke){val request=invoke.parseArgs(NotificationArgs::class.java).request;activity.runOnUiThread{if(request&&!PrimioNotifications.allowed(activity)){val preferences=activity.getSharedPreferences("primio-notification-permission",0);if(android.os.Build.VERSION.SDK_INT>=33&&activity.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=android.content.pm.PackageManager.PERMISSION_GRANTED&&(!preferences.getBoolean("asked",false)||activity.shouldShowRequestPermissionRationale(android.Manifest.permission.POST_NOTIFICATIONS))){preferences.edit().putBoolean("asked",true).apply();activity.requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS),904)}else activity.startActivity(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,activity.packageName))};invoke.resolve(JSObject().put("enabled",PrimioNotifications.allowed(activity)) as JSObject)}}
 @Command fun authForm(invoke:Invoke){val args=invoke.parseArgs(AuthArgs::class.java);activity.runOnUiThread{val dialog=auth?.takeIf{it.isShowing}?:PrimioAuth(activity,args.register).also{auth=it;it.show()};dialog.awaitSubmission(invoke)}}
 @Command fun authComplete(invoke:Invoke){val args=invoke.parseArgs(AuthArgs::class.java);activity.runOnUiThread{auth?.complete(args.success,args.message);if(args.success)auth=null;invoke.resolve()}}
 @Command fun detailCache(invoke:Invoke) {
  try {
   val args=invoke.parseArgs(StoreArgs::class.java)
   val result=JSObject()
   result.put("size", PrimioStore.detailCache(activity,args.value=="true"))
   invoke.resolve(result)
  } catch(_:Exception){invoke.reject("Cache unavailable")}
 }
 @Command fun secureRead(invoke:Invoke) {try{val args=invoke.parseArgs(StoreArgs::class.java);val result=JSObject();PrimioStore.read(activity,args.key)?.let{result.put("value",it)};invoke.resolve(result)}catch(e:Exception){invoke.reject("Impossible de lire le coffre local.")}}
 @Command fun secureWrite(invoke:Invoke) {try{val args=invoke.parseArgs(StoreArgs::class.java);PrimioStore.write(activity,args.key,args.value);if(args.key=="downloadPolicy")DownloadStore(activity).configure(args.value);if(args.key=="state"){val language=org.json.JSONObject(args.value).optJSONObject("settings")?.optString("uiLanguage","en")?:"en";activity.getSharedPreferences("primio-settings",0).edit().putString("language",language).apply()};invoke.resolve()}catch(e:Exception){invoke.reject(tr("Impossible d’enregistrer les données locales."))}}
 @Command fun openLink(invoke:Invoke){
  val args=invoke.parseArgs(LinkArgs::class.java)
  activity.runOnUiThread {try{
   require(Uri.parse(args.url).scheme=="https")
   val uri=Uri.parse(args.url)
   activity.startActivity(if(args.browser) signInBrowser(activity,uri) else Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE))
   invoke.resolve()
  }catch(e:Exception){invoke.reject("Aucun navigateur disponible.")}}
 }
 @Command fun updateMedia(invoke:Invoke){
  val data=invoke.parseArgs(MediaUpdateArgs::class.java).value
  activity.runOnUiThread{
   try{PlayerActivity.updateSession(org.json.JSONObject(data));invoke.resolve()}
   catch(_:Exception){invoke.reject("Invalid player update")}
  }
 }
 @Command fun play(invoke:Invoke){
  val args=invoke.parseArgs(PlayArgs::class.java)
  activity.runOnUiThread {try{
   val uri=Uri.parse(args.url);require(uri.scheme=="https"||uri.scheme=="http")
   if(args.external){
    val intent=Intent(Intent.ACTION_VIEW).setDataAndType(uri,"video/*")
      .putExtra("title",args.title).putExtra("position",(args.position*1000).toInt())
    // Widely supported Android player convention (VLC / MX).
    if(args.headers.isNotEmpty())intent.putExtra("headers",args.headers.flatMap{listOf(it.key,it.value)}.toTypedArray())
    val targets=activity.packageManager.queryIntentActivities(intent,0).filter{it.activityInfo.packageName!=activity.packageName}
    require(targets.isNotEmpty())
    val chooser=PrimioSheet(activity,tr("Lire avec"))
    targets.forEach{info->chooser.option(info.loadLabel(activity.packageManager).toString()){activity.startActivity(Intent(intent).setClassName(info.activityInfo.packageName,info.activityInfo.name));chooser.dismiss()}}
    chooser.show()
   }else{
    val options=org.json.JSONObject().put("context",org.json.JSONObject(args.progressContext)).put("url",args.url).put("title",args.title).put("position",args.position)
      .put("language",args.language).put("showSubtitles",args.showSubtitles)
      .put("skipSegments",org.json.JSONArray(args.skipSegments)).put("autoSkipIntro",args.autoSkipIntro)
      .put("subtitleLanguage",args.subtitleLanguage).put("seekBackward",args.seekBackward).put("seekForward",args.seekForward)
      .put("subtitleSize",args.subtitleSize).put("playbackSpeed",args.playbackSpeed).put("hardwareDecoding",args.hardwareDecoding).put("cacheSizeGb",args.cacheSizeGb)
      .put("headers",org.json.JSONObject(args.headers)).put("subtitles",org.json.JSONArray(args.subtitles))
    val extra=org.json.JSONObject(args.playerExtra)
    PlayerActivity.openingSession(extra.optString("mediaSession"))
    for(key in listOf("resumePercent","trackPolicy","originalTrackLanguage","movieNext","sleepSession","mediaSession","allowEpisodeHandoff","canCast","canTransfer","canLearn","stopAt","ultrawide","sourceChanged","displayTitle","episodeLabel","party","nightAudio","syncCues","chapterIntros","chapterRecaps","shuffleEpisode","theme","episodes","currentVideoId","nextVideoId","logo","reduceMotion","autoNextEpisode","forceSubtitleStyle","autoSkipRecap","trackPreferences","subtitleFont","customFont","subtitleColor","subtitleOutline","subtitleBackground")){if(extra.has(key))options.put(key,extra.get(key))}
    PlayerLaunch.start(activity,options)
   }
   invoke.resolve()
  }catch(e:Exception){invoke.reject(if(args.external)tr("Aucun lecteur externe compatible n’est installé.") else "Impossible d’ouvrir le lecteur.")}}
 }

 @Command fun copyText(invoke:Invoke){val args=invoke.parseArgs(TextArgs::class.java);(activity.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager).setPrimaryClip(android.content.ClipData.newPlainText("Manifeste Primio",args.text));invoke.resolve()}
 @Command fun downloadStart(invoke:Invoke){try{val a=invoke.parseArgs(DownloadArgs::class.java);require(!Uri.parse(a.url).path.orEmpty().matches(Regex(".*\\.(m3u8|mpd)$",RegexOption.IGNORE_CASE))){"Téléchargez une source fichier MP4, MKV ou WebM. Les playlists HLS/DASH ne sont pas des fichiers hors connexion."};val id=DownloadStore(activity).start(a.url,a.title,a.metadata,a.headers,a.wifiOnly);invoke.resolve(JSObject().put("id",id) as JSObject)}catch(e:Exception){invoke.reject(e.message?:"Téléchargement impossible.")}}
 @Command fun inspectDownload(invoke:Invoke) {
  val args=invoke.parseArgs(InspectArgs::class.java)
  Thread({
   try{
    val info=DownloadStore(activity.applicationContext).inspect(args.id,args.accountId,args.profileId)
    val result=JSObject()
    for(k in listOf("duration","audio","subtitles"))result.put(k,info.get(k))
    invoke.resolve(result)
   }catch(_:Exception){invoke.reject("Download unavailable")}
  },"primio-travel").start()
 }
 @Command fun downloadList(invoke:Invoke){try{invoke.resolve(JSObject().put("items",DownloadStore(activity).list()) as JSObject)}catch(e:Exception){invoke.reject(tr("Téléchargements indisponibles."))}}
 @Command fun downloadRemove(invoke:Invoke){try{DownloadStore(activity).remove(invoke.parseArgs(IdArgs::class.java).id);invoke.resolve()}catch(e:Exception){invoke.reject("Suppression impossible.")}}
 @Command fun playDownload(invoke:Invoke){val a=invoke.parseArgs(IdArgs::class.java);activity.runOnUiThread{try{val file=DownloadStore(activity).readyFile(a.id);val options=org.json.JSONObject(a.options).put("url",file.absolutePath).put("offline",true).put("downloadId",a.id).put("headers",org.json.JSONObject()).put("subtitles",org.json.JSONArray());PlayerLaunch.start(activity,options);invoke.resolve()}catch(e:Exception){invoke.reject(e.message?:"Fichier indisponible.")}}}
}
