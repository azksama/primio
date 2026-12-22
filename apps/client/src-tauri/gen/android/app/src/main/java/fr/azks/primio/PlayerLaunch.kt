package fr.azks.primio

import android.app.Activity
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** PlayerActivity runs in the same process. Never send an entire catalogue via Binder. */
internal object PlayerLaunch {
    private const val QUEUE = "primio.episodeQueue"
    private val queues = object : LinkedHashMap<String, JSONArray>() {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, JSONArray>?) = size > 4
    }

    fun start(activity: Activity, options: JSONObject) {
        val intent = prepare(activity, options)
        try {
            activity.startActivity(intent)
        } catch (e: Exception) {
            release(intent)
            throw e
        }
    }

    @Synchronized fun prepare(context: Context, options: JSONObject): Intent {
        val intent = Intent(context, PlayerActivity::class.java)
        val episodes = options.optJSONArray("episodes")
        // Retain small queues across process death. A restored large queue gracefully
        // falls back to playing its current item, with the original progress context.
        if (episodes == null || (episodes.length() <= 32 && episodes.toString().length < 32000)) {
            return intent.putExtra("options", options.toString())
        }
        val payload = playbackOptions(options)
        val key = UUID.randomUUID().toString()
        queues[key] = episodes
        return intent.putExtra("options", payload).putExtra(QUEUE, key)
    }

    fun playbackOptions(options: JSONObject): String {
        val payload = JSONObject()
        options.keys().forEach { key -> if (key != "episodes") payload.put(key, options.get(key)) }
        return payload.toString()
    }

    @Synchronized fun options(intent: Intent): JSONObject {
        val payload = JSONObject(intent.getStringExtra("options") ?: "{}")
        intent.getStringExtra(QUEUE)?.let { key -> queues[key]?.let { payload.put("episodes", it) } }
        return payload
    }

    @Synchronized fun release(intent: Intent) {
        intent.getStringExtra(QUEUE)?.let { queues.remove(it) }
    }
}
