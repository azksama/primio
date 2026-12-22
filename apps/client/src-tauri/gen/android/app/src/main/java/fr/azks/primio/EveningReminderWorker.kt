package fr.azks.primio

import android.content.Context
import androidx.work.*
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/** WorkManager receives opaque event IDs only. The current schedule and session stay in the vault. */
class EveningReminderWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    companion object {
        private const val schedule = "eveningReminders"
        private fun entries(config: JSONObject) = config.getJSONArray("entries").let { array ->
            (0 until array.length()).map { array.getJSONObject(it) }.associateBy { it.getString("id") }
        }

        fun configure(context: Context, config: JSONObject) {
            val current = entries(config)
            require(current.size <= 400 && current.keys.all { it.matches(Regex("[a-zA-Z0-9_-]{1,80}")) })
            val old = PrimioStore.read(context, schedule)?.let { JSONObject(it) }
            val previous = old?.let { entries(it) }.orEmpty()
            if (old?.toString() != config.toString()) PrimioStore.write(context, schedule, config.toString())
            val work = WorkManager.getInstance(context)
            val now = System.currentTimeMillis()
            val seen = context.getSharedPreferences("primio-evenings", 0)
            for (id in previous.keys - current.keys) work.cancelUniqueWork("primio-evening-$id")
            val editor = seen.edit()
            seen.all.filterValues { it is Long && it < now - 86400000L }.keys.forEach { editor.remove(it) }
            editor.apply()
            for ((id, item) in current) {
                if (seen.contains(id) || item.getLong("until") <= now) continue
                val delay = (item.getLong("at") - now).coerceAtLeast(0)
                val job = OneTimeWorkRequestBuilder<EveningReminderWorker>()
                    .setInputData(workDataOf("id" to id))
                    .setInitialDelay(delay, TimeUnit.MILLISECONDS)
                    .build()
                val policy = if (item.optLong("at") == previous[id]?.optLong("at"))
                    ExistingWorkPolicy.KEEP else ExistingWorkPolicy.REPLACE
                work.enqueueUniqueWork("primio-evening-$id", policy, job)
            }
        }
    }

    override fun doWork(): Result = synchronized(PrimioNotifications) {
        try {
            val id = inputData.getString("id") ?: return Result.success()
            val config = JSONObject(PrimioStore.read(applicationContext, schedule) ?: return Result.success())
            val session = JSONObject(PrimioStore.read(applicationContext, "session") ?: return Result.success())
            if (config.getString("account") != session.getString("email")) return Result.success()
            val item = entries(config)[id] ?: return Result.success()
            val seen = applicationContext.getSharedPreferences("primio-evenings", 0)
            val now = System.currentTimeMillis()
            if (now < item.getLong("at")) return Result.retry()
            if (!seen.contains(id) && now < item.getLong("until") &&
                PrimioNotifications.post(applicationContext, "evening:$id", item.getString("title"), item.getString("body"))) {
                seen.edit().putLong(id, now).commit()
            }
            Result.success()
        } catch (_: Exception) {
            if (runAttemptCount < 3) Result.retry() else Result.failure()
        }
    }
}
