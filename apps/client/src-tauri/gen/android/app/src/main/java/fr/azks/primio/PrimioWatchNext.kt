package fr.azks.primio

import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.tvprovider.media.tv.TvContractCompat.WatchNextPrograms
import androidx.tvprovider.media.tv.WatchNextProgram
import org.json.JSONArray
import java.util.concurrent.Executors

internal object PrimioWatchNext {
 val worker = Executors.newSingleThreadExecutor()
 // Only manipulate rows inserted by Primio. A profile change produces new opaque IDs.
 fun update(context:Context, entries:JSONArray) {
  val resolver=context.contentResolver
  val uri=WatchNextPrograms.CONTENT_URI
  val existing=mutableMapOf<String,Long>()
  resolver.query(uri,arrayOf("_id","internal_provider_id","package_name"),null,null,null)?.use{c->
   while(c.moveToNext()){
    val id=c.getString(1)?:continue
    if(c.getString(2)==context.packageName && id.startsWith("primio."))existing[id]=c.getLong(0)
   }
  }
  val wanted=(0 until minOf(entries.length(),16)).map{entries.getJSONObject(it)}
    .filter{it.optString("key").matches(Regex("[a-f0-9]{64}"))}.associateBy{"primio."+it.getString("key")}
  for((key,id) in existing)if(key !in wanted)resolver.delete(ContentUris.withAppendedId(uri,id),null,null)
  for((key,row) in wanted) {
   val episode=row.has("episode")
   val launch=Intent(Intent.ACTION_VIEW,Uri.parse("primio://resume/"+row.getString("key"))).setPackage(context.packageName)
   val builder=WatchNextProgram.Builder()
    .setInternalProviderId(key).setTitle(row.getString("title")).setIntent(launch)
    .setType(if(episode)WatchNextPrograms.TYPE_TV_EPISODE else WatchNextPrograms.TYPE_MOVIE)
    .setWatchNextType(if(row.optBoolean("next"))WatchNextPrograms.WATCH_NEXT_TYPE_NEXT else WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE)
    .setLastEngagementTimeUtcMillis(row.optLong("updated"))
    .setLastPlaybackPositionMillis(row.optInt("position")).setDurationMillis(row.optInt("duration"))
   if(episode)builder.setEpisodeNumber(row.optInt("episode")).setSeasonNumber(row.optInt("season",1))
   val poster=Uri.parse(row.optString("poster"))
   if(poster.scheme=="https"&&poster.userInfo==null&&poster.query==null)builder.setPosterArtUri(poster)
   val values=builder.build().toContentValues()
   val previous=existing[key]
   if(previous==null)resolver.insert(uri,values) else resolver.update(ContentUris.withAppendedId(uri,previous),values,null,null)
  }
 }
}
