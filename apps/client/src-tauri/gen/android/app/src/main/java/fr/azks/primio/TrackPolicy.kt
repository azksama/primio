package fr.azks.primio

import org.json.JSONObject
import java.util.Locale

internal object TrackPolicy {
 private val codes = Locale.getISOLanguages().associateBy { runCatching { Locale(it).isO3Language }.getOrDefault(it) } +
   mapOf("fre" to "fr","ger" to "de","chi" to "zh","dut" to "nl","gre" to "el","cze" to "cs")
 fun lang(raw:String):String {
   val base=raw.lowercase(Locale.ROOT).substringBefore('-').substringBefore('_')
   return codes[base]?:base
 }
 fun audio(tracks:List<JSONObject>,options:JSONObject):JSONObject? {
   val policy=options.optJSONObject("trackPolicy")?:return null
   val description=policy.optString("description","auto")
   val region=policy.optString("region","auto")
   val quality=policy.optBoolean("quality")
   val fallback=listOf(policy.optString("fallback"),policy.optString("third"))
   if(!quality && description=="auto" && region=="auto" && fallback.all{it.isBlank()||it=="auto"})return null
   val order=(listOf(options.optString("language"))+fallback).map{
     lang(if(it=="original")options.optString("originalTrackLanguage").ifBlank{"original"} else it)
   }.filterNot{it in listOf("","auto","und")}.distinct()
   return tracks.filter{it.optString("type")=="audio"}.maxByOrNull { track ->
     val title=track.optString("title").lowercase(Locale.ROOT)
     val name=track.optString("lang").lowercase(Locale.ROOT)
     val language=lang(name)
     val index=order.indexOfFirst {it==language || (it=="original" && Regex("\\b(original|vo)\\b").containsMatchIn(title))}
     var score=if(index<0)0 else (4-index)*10000
     val ad=track.optBoolean("descriptive") || Regex("audio[ -]?description|descriptive|visually impaired|\\bad\\b").containsMatchIn(title)
     if(ad)score+=when(description){"prefer"->3000;"avoid"->-3000;else->0}
     if(language=="fr" && region!="auto"){
       val ca=Regex("canad|québec|quebec|vfq|fr-ca|fra-ca").containsMatchIn("$name $title")
       val fr=Regex("france|vff|truefrench|fr-fr|fra-fr").containsMatchIn("$name $title")
       if(ca||fr) score+=if((region=="ca")==ca)1000 else -1000
     }
     if(quality) {
       score+=track.optInt("channels").coerceIn(0,16)*10
       val format = "$title "+track.optString("codec").lowercase(Locale.ROOT)
       if(Regex("truehd|dts-hd|atmos|flac").containsMatchIn(format))score+=200
     }
     if(track.optBoolean("selected"))score++
     score
   }
 }
 fun forced(t:JSONObject)=t.optBoolean("forced")||Regex("(?i)forced|forc[ée]s?|signs|songs").containsMatchIn(t.optString("title"))
 fun subtitle(items:List<JSONObject>,audio:String,sub:String):JSONObject? {
   val wanted=lang(sub)
   return items.firstOrNull{lang(it.optString("lang"))==wanted && forced(it)==(lang(audio)==wanted)}
 }
}
