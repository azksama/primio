package fr.azks.primio

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.Environment
import org.json.*
import java.io.File
import java.util.UUID
import androidx.work.*
import java.util.concurrent.TimeUnit

class DownloadStore(private val context:Context) {
 private val prefs=context.getSharedPreferences("primio-downloads",Context.MODE_PRIVATE)
 private val manager=context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
 private fun records()=JSONObject(prefs.getString("items","{}")?:"{}")
 private fun save(items:JSONObject){check(prefs.edit().putString("items",items.toString()).commit())}
 fun configure(raw:String)=synchronized(lock){
  val incoming=JSONObject(raw);val policies=JSONObject(PrimioStore.read(context,"downloadPolicies")?:"{}");val account=incoming.getString("accountId")
  policies.put(account,incoming.getJSONArray("profiles"));PrimioStore.write(context,"downloadPolicies",policies.toString())
  WorkManager.getInstance(context).enqueueUniquePeriodicWork("primio-download-cleanup",ExistingPeriodicWorkPolicy.KEEP,PeriodicWorkRequestBuilder<DownloadCleanupWorker>(1,TimeUnit.HOURS).build())
 }
 fun markWatched(id:String)=synchronized(lock){val items=records();items.optJSONObject(id)?.put("watched",true)?:return@synchronized;save(items)}
 private fun cleanup(items:JSONObject,now:Long){
  val policies=JSONObject(PrimioStore.read(context,"downloadPolicies")?:"{}")
  for(id in items.keys().asSequence().toList()){
   val item=items.getJSONObject(id);val meta=item.optJSONObject("meta")?:continue
   val profiles=policies.optJSONArray(meta.optString("accountId"))?:continue
   val policy=(0 until profiles.length()).map{profiles.getJSONObject(it)}.firstOrNull{it.optString("id")==meta.optString("profileId")}?:continue
   val watched=policy.optJSONArray("watched")?:JSONArray()
   val seen=(0 until watched.length()).map{watched.getJSONObject(it)}.firstOrNull{v->v.optString("videoId")==meta.optString("videoId")&&v.optString("type")==meta.optJSONObject("meta")?.optString("type")&&(!v.has("id")||v.optString("id")==meta.optJSONObject("meta")?.optString("id"))}
   val alreadySeen=item.optBoolean("watched")||seen!=null
   val smart=policy.optJSONObject("smart")
   val pins=smart?.optJSONArray("pinned")?:JSONArray()
   if((0 until pins.length()).any{pins.optString(it)==id})continue
   val hours=smart?.optInt("hours",24)?:24
   val completed=item.optLong("completedAt",0)
   val marked=seen?.optLong("at",0)?:0L
   val expireSeen=smart?.optBoolean("cleanup")==true&&meta.optBoolean("automatic")&&completed>0&&marked>0&&hours in 1..168&&now-maxOf(marked,completed)>=hours*3600000L&&id!=playingId&&item.optString("status")=="complete"
   val days=policy.optInt("days",0).coerceIn(0,365)
   if(expireSeen||shouldExpire(item.optString("status"),completed,days,alreadySeen,id==playingId,now)){manager.remove(item.getLong("downloadId"));val file=ownedFile(id);if(file.exists())check(file.delete());items.remove(id)}
  }
 }
 fun start(url:String,title:String,metadata:String,headers:Map<String,String>,wifiOnly:Boolean):String=synchronized(lock){
  require(Uri.parse(url).scheme in listOf("https","http"))
  val meta=JSONObject(metadata);require(meta.toString().length<16000)
  val items=records()
  if(meta.optBoolean("automatic")){
   for(existing in items.keys()){
    val old=items.getJSONObject(existing).getJSONObject("meta")
    if(listOf("profileId","accountId","videoId").all{old.optString(it)==meta.optString(it)}&&listOf("id","type").all{old.getJSONObject("meta").optString(it)==meta.getJSONObject("meta").optString(it)})return@synchronized existing
   }
  }
  require(items.length()<100){"Limite de 100 téléchargements atteinte."}
  val root=context.getExternalFilesDir(Environment.DIRECTORY_MOVIES)?:error("Stockage indisponible.")
  require(root.usableSpace>512_000_000L){"Espace insuffisant : libérez au moins 512 Mo."}
  val id=UUID.randomUUID().toString()
  val request=DownloadManager.Request(Uri.parse(url)).setTitle(title.take(200)).setDescription("Primio · téléchargement interne").setDestinationInExternalFilesDir(context,Environment.DIRECTORY_MOVIES,"$id.media").setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED).setAllowedOverMetered(!wifiOnly).setAllowedOverRoaming(false)
  if(wifiOnly)request.setAllowedNetworkTypes(DownloadManager.Request.NETWORK_WIFI)
  headers.forEach{(name,value)->request.addRequestHeader(name,value)}
  val downloadId=manager.enqueue(request)
  try{items.put(id,JSONObject().put("id",id).put("downloadId",downloadId).put("meta",meta).put("title",title).put("createdAt",System.currentTimeMillis()));save(items)}catch(e:Exception){manager.remove(downloadId);throw e}
  id
 }
 fun list():JSONArray=synchronized(lock){
  val result=JSONArray()
  val items=records()
  if(items.length()==0)return@synchronized result
  val before=items.toString()
  refresh(items)
  cleanup(items,System.currentTimeMillis())
  if(items.toString()!=before)save(items)
  items.keys().forEach{result.put(items.getJSONObject(it))}
  result
 }

 private fun refresh(items:JSONObject){
  // One provider query for the whole library. Preserve the order of the stored
  // items and handle a missing row independently of the remaining files.
  val keys=items.keys().asSequence().associateBy{items.getJSONObject(it).getLong("downloadId")}
  if(keys.isEmpty())return
  val query=DownloadManager.Query().setFilterById(*keys.keys.toLongArray())
  val present=mutableSetOf<Long>()
  val folder=movies()
  val cursor=manager.query(query)?:error("Index des téléchargements indisponible.")
  cursor.use{
   val idColumn=it.getColumnIndexOrThrow(DownloadManager.COLUMN_ID)
   val statusColumn=it.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)
   val sizeColumn=it.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES)
   val bytesColumn=it.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR)
   val dateColumn=it.getColumnIndexOrThrow(DownloadManager.COLUMN_LAST_MODIFIED_TIMESTAMP)
   while(it.moveToNext()){
    val index=it.getLong(idColumn)
    val id=keys[index]?:continue
    present.add(index)
    val item=items.getJSONObject(id)
    var total=it.getLong(sizeColumn).coerceAtLeast(0)
    var bytes=it.getLong(bytesColumn).coerceAtLeast(0)
    val status=when(it.getInt(statusColumn)){
     DownloadManager.STATUS_SUCCESSFUL->{
      if(!item.has("completedAt")){
       val modified=it.getLong(dateColumn)
       item.put("completedAt",if(modified>0)modified else System.currentTimeMillis())
      }
      val file=ownedFile(id,folder)
      bytes=file.length()
      if(total==0L)total=bytes
      fileStatus(file,bytes,total)
     }
     DownloadManager.STATUS_FAILED->"failed"
     DownloadManager.STATUS_PAUSED->"paused"
     DownloadManager.STATUS_RUNNING->"downloading"
     else->"queued"
    }
    item.put("status",status).put("bytes",bytes).put("total",total)
   }
  }
  for((index,id) in keys)if(index !in present)items.getJSONObject(id).put("status","missing")
 }

 private fun fileStatus(file:File,bytes:Long,total:Long):String{
  if(!file.isFile||bytes<=0||bytes<total)return "missing"
  return try{
   val head=file.inputStream().use{stream->
    val buffer=ByteArray(512)
    val count=stream.read(buffer)
    if(count<=0)return "missing"
    String(buffer,0,count,Charsets.UTF_8)
   }.trimStart{it.isWhitespace()||it=='\uFEFF'}
   if(head.startsWith("#EXTM3U")||head.startsWith("<?xml")||head.startsWith("<MPD")||
      head.startsWith("<!DOCTYPE",true)||head.startsWith("<html",true))"unsupported" else "complete"
  }catch(_:java.io.IOException){"missing"}
 }

 private fun movies()=context.getExternalFilesDir(Environment.DIRECTORY_MOVIES)?.canonicalFile
  ?:error("Stockage indisponible")
 private fun ownedFile(id:String,folder:File=movies()):File{
  require(id.matches(Regex("[0-9a-f-]{36}")))
  val file=File(folder,"$id.media")
  check(file.canonicalFile.parentFile==folder)
  return file
 }

 fun inspect(id:String,accountId:String,profileId:String):JSONObject {
  val file=synchronized(lock){
   val item=records().getJSONObject(id)
   val meta=item.getJSONObject("meta")
   check(meta.getString("profileId")==profileId&&meta.getString("accountId")==accountId)
   val file=ownedFile(id)
   val n=file.length()
   check(file.isFile&&file.canonicalFile==file&&n>0&&item.optString("status")=="complete"&&item.optLong("bytes")==n&&item.optLong("total")==n)
   file
  }
  val extractor=android.media.MediaExtractor()
  try {
   file.inputStream().use{extractor.setDataSource(it.fd)}
   val audio=JSONArray();val subs=JSONArray()
   var video=-1;var duration=0L
   for(i in 0 until minOf(extractor.trackCount,128)){
    val format=extractor.getTrackFormat(i)
    val mime=format.getString(android.media.MediaFormat.KEY_MIME).orEmpty()
    val lang=format.getString(android.media.MediaFormat.KEY_LANGUAGE)?.lowercase(java.util.Locale.ROOT)?.takeIf{it.matches(Regex("[a-z][a-z0-9-]{1,15}"))}?:"und"
    when {
     mime.startsWith("video/")&&video<0 -> {
      video=i
      if(format.containsKey(android.media.MediaFormat.KEY_DURATION))duration=format.getLong(android.media.MediaFormat.KEY_DURATION)/1000000L
     }
     mime.startsWith("audio/")->audio.put(lang)
     mime.startsWith("text/")||mime.contains("subrip")||mime.contains("vtt")||mime.contains("ttml")||mime.contains("subtitle")||mime.contains("ssa")->subs.put(lang)
    }
   }
   check(video>=0&&audio.length()>0)
   extractor.selectTrack(video)
   check(extractor.sampleTime>=0)
   if(duration>15){extractor.seekTo((duration-5)*1000000L,android.media.MediaExtractor.SEEK_TO_PREVIOUS_SYNC);check(extractor.sampleTime>0)}
   return JSONObject().put("audio",audio).put("subtitles",subs).put("duration",duration)
  } finally { extractor.release() }
 }
 fun readyFile(id:String):File=synchronized(lock){
  val items=records()
  val item=items.optJSONObject(id)?:error("Téléchargement introuvable")
  val before=item.toString()
  val selected=JSONObject().put(id,item)
  refresh(selected)
  cleanup(selected,System.currentTimeMillis())
  if(!selected.has(id)){
   items.remove(id)
   save(items)
   error("Téléchargement introuvable")
  }
  if(item.toString()!=before)save(items)
  require(item.optString("status")=="complete"){"Le téléchargement n’est pas terminé."}
  ownedFile(id)
 }
 fun remove(id:String)=synchronized(lock){val items=records();val item=items.optJSONObject(id)?:return@synchronized;manager.remove(item.getLong("downloadId"));val file=ownedFile(id);if(file.exists())check(file.delete());items.remove(id);save(items)}
 companion object{
  private val lock=Any()
  @Volatile var playingId=""
  fun shouldExpire(status:String,completedAt:Long,days:Int,watched:Boolean,playing:Boolean,now:Long)=status=="complete"&&completedAt>0&&days in 1..365&&!watched&&!playing&&now-completedAt>=days*86400000L
 }
}
class DownloadCleanupWorker(context:Context,params:WorkerParameters):Worker(context,params){override fun doWork():Result=try{DownloadStore(applicationContext).list();Result.success()}catch(_:Exception){Result.retry()}}
