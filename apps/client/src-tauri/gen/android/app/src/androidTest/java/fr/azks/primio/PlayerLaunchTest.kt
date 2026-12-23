package fr.azks.primio

import android.content.Intent
import android.os.Parcel
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PlayerLaunchTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test fun playerLabelsFollowTheSelectedLanguage() {
        val settings = context.getSharedPreferences("primio-settings", 0)
        val before = settings.getString("language", null)
        try {
            settings.edit().putString("language", "es").apply()
            assertEquals("Reproducir con", PrimioI18n.text(context, "Lire avec"))
            assertEquals("En curso", PrimioI18n.text(context, "En cours"))
            assertEquals("Cambiar de fuente", PrimioI18n.text(context, "Changer de source"))
            settings.edit().putString("language", "ja").apply()
            assertEquals("視聴中", PrimioI18n.text(context, "En cours"))
            settings.edit().putString("language", "fr").apply()
            assertEquals("Lire avec", PrimioI18n.text(context, "Lire avec"))
        } finally {
            settings.edit().putString("language", before).apply()
        }
    }

    @Test fun largeQueuesStayLocalAndAreIsolated() {
        val rows = JSONArray()
        repeat(2400) { i ->
            rows.put(JSONObject().put("id","e$i").put("season",1+i/40).put("title","Épisode "+i+"x".repeat(300)))
        }
        val options = JSONObject().put("episodes",rows).put("currentVideoId","e2039").put("nextVideoId","e2040")
        val first = PlayerLaunch.prepare(context, options)
        val second = PlayerLaunch.prepare(context, options)
        val parcel = Parcel.obtain()
        try {
            first.writeToParcel(parcel,0)
            assertTrue(parcel.dataSize() < 8192)
            parcel.setDataPosition(0)
            val restored = Intent.CREATOR.createFromParcel(parcel)
            val playback = PlayerLaunch.options(restored)
            assertEquals(2400,playback.getJSONArray("episodes").length())
            assertEquals(52,playback.getJSONArray("episodes").getJSONObject(2040).getInt("season"))
            assertFalse(JSONObject(PlayerLaunch.playbackOptions(playback)).has("episodes"))
            PlayerLaunch.release(first)
            assertFalse(PlayerLaunch.options(restored).has("episodes"))
            assertEquals("e2039",PlayerLaunch.options(restored).getString("currentVideoId"))
            assertEquals("e2040",PlayerLaunch.options(restored).getString("nextVideoId"))
            assertEquals(2400,PlayerLaunch.options(second).getJSONArray("episodes").length())
        } finally {
            PlayerLaunch.release(first)
            PlayerLaunch.release(second)
            parcel.recycle()
        }
    }

    @Test fun shortQueueSurvivesProcessRecreation() {
        val small = JSONObject().put("episodes",JSONArray().put(JSONObject().put("id","e1")))
        val intent = PlayerLaunch.prepare(context,small)
        PlayerLaunch.release(intent)
        assertEquals(1, PlayerLaunch.options(intent).getJSONArray("episodes").length())
    }
}
