package fr.azks.primio

import android.app.Activity
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.text.InputFilter
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.*
import org.json.JSONArray
import org.json.JSONObject

/** All session data comes from the authenticated native loop. No URLs or credentials. */
class PartyOverlay(
    private val activity: Activity,
    root: FrameLayout,
    private val send: (JSONObject) -> Unit
) {
    private val Int.dp get() = PrimioStyle.dp(activity, this)
    private val palette = PrimioStyle.palette(activity)
    private fun tr(key: String) = PrimioI18n.text(activity, key)
    private fun text(label: String, size: Float = 14f) = PrimioStyle.text(activity, label, size)
    private fun column() = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
    private fun row() = LinearLayout(activity).apply { gravity = Gravity.CENTER_VERTICAL }
    private fun weight() = LinearLayout.LayoutParams(0, -2, 1f)
    private fun button(label: String, click: () -> Unit) =
        PrimioStyle.button(activity, label, label, click).apply {
            minHeight = 42.dp
            setPadding(12.dp, 6.dp, 12.dp, 6.dp)
            textSize = 13f
        }

    private val shade = FrameLayout(activity)
    private val card = column()
    private val title = text("Watch Party", 18f)
    private val subtitle = text("", 12f)
    private val progress = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal)
    private val people = button(tr("Participants")) { select(false) }
    private val chat = button(tr("Discussion")) { select(true) }
    private val list = column()
    private val scroll = ScrollView(activity)
    private val composer = row()
    private val input = EditText(activity)
    private val bubbles = column()
    private val exit = button(tr("Quitter la séance")) { activity.finish() }
    private val close = button("×") { if (waiting) activity.finish() else hide() }
    val toggle = button(tr("Discussion")) { show(true) }
    private var state = JSONObject()
    private var history = JSONArray()
    private var waiting = false
    private var chatting = false
    private var pip = false
    private var confirm: String? = null
    val showing get() = shade.visibility == View.VISIBLE

    init {
        shade.visibility = View.GONE
        shade.isClickable = true
        shade.setOnClickListener { if (!waiting) hide() }
        card.background = PrimioStyle.glass(activity, 22)
        card.isClickable = true
        card.setPadding(16.dp, 8.dp, 16.dp, 10.dp)
        val head = row()
        title.setTypeface(null, Typeface.BOLD)
        title.setSingleLine()
        title.ellipsize = TextUtils.TruncateAt.END
        head.addView(title, weight())
        close.contentDescription = tr("Fermer")
        head.addView(close, LinearLayout.LayoutParams(44.dp, 42.dp))
        card.addView(head)
        subtitle.setTextColor(palette.muted)
        card.addView(subtitle)
        progress.progressTintList = ColorStateList.valueOf(palette.accent)
        card.addView(progress, LinearLayout.LayoutParams(-1, 14.dp))
        val tabs = row()
        tabs.addView(people, weight().apply { rightMargin = 6.dp })
        tabs.addView(chat, weight())
        card.addView(tabs)
        scroll.addView(list)
        card.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
        input.apply {
            background = PrimioStyle.field(activity, 12)
            setPadding(12.dp, 6.dp, 12.dp, 6.dp)
            setTextColor(palette.text)
            setHintTextColor(palette.muted)
            textSize = 14f
            hint = tr("Écrire un message…")
            setSingleLine()
            filters = arrayOf(InputFilter.LengthFilter(240))
            imeOptions = EditorInfo.IME_ACTION_SEND or EditorInfo.IME_FLAG_NO_EXTRACT_UI
            setOnEditorActionListener { _, action, _ ->
                if (action == EditorInfo.IME_ACTION_SEND) { submit(); true } else false
            }
        }
        composer.addView(input, LinearLayout.LayoutParams(0, 44.dp, 1f).apply { rightMargin = 8.dp })
        composer.addView(button(tr("Envoyer")) { submit() })
        card.addView(composer)
        card.addView(exit)
        shade.addView(card)
        root.addView(shade, FrameLayout.LayoutParams(-1, -1))
        val width = minOf(280.dp, (activity.resources.displayMetrics.widthPixels * .43).toInt())
        root.addView(bubbles, FrameLayout.LayoutParams(width, -2, Gravity.CENTER_VERTICAL or Gravity.END).apply {
            rightMargin = 18.dp
        })
        toggle.contentDescription = tr("Ouvrir la discussion")
        toggle.setSingleLine()
        toggle.ellipsize = TextUtils.TruncateAt.END
    }

    private fun submit() {
        val message = input.text.toString().trim()
        if (message.isEmpty()) return
        send(JSONObject().put("action", "chat").put("text", message))
        input.text.clear()
    }

    private fun hideKeyboard() {
        input.clearFocus()
        (activity.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager)
            .hideSoftInputFromWindow(input.windowToken, 0)
    }

    private fun select(messages: Boolean) {
        chatting = messages
        confirm = null
        if (!messages) hideKeyboard()
        chat.setTextColor(if (messages) palette.accent else palette.text)
        people.setTextColor(if (messages) palette.text else palette.accent)
        composer.visibility = if (messages) View.VISIBLE else View.GONE
        exit.visibility = if (!messages && waiting) View.VISIBLE else View.GONE
        redraw()
    }

    private fun show(messages: Boolean) {
        if (pip || state.optBoolean("closed")) return
        val width = minOf(if (waiting) 510.dp else 412.dp, activity.resources.displayMetrics.widthPixels - 32.dp)
        card.layoutParams = FrameLayout.LayoutParams(width, -1, if (waiting) Gravity.CENTER else Gravity.END).apply {
            setMargins(12.dp, 10.dp, 12.dp, 10.dp)
        }
        shade.setBackgroundColor(if (waiting) 0xc4070b10.toInt() else 0x66000000)
        shade.visibility = View.VISIBLE
        bubbles.removeAllViews()
        select(messages)
    }

    private fun hide() {
        hideKeyboard()
        shade.visibility = View.GONE
    }

    fun back(): Boolean {
        if (!showing) return false
        if (waiting && chatting) select(false)
        else if (waiting) activity.finish()
        else hide()
        return true
    }

    fun pictureInPicture(active: Boolean) {
        pip = active
        bubbles.removeAllViews()
        if (active) hide() else if (waiting) show(false)
    }

    private fun bubble(name: String, message: String) {
        if (pip) return
        if (bubbles.childCount >= 3) bubbles.removeViewAt(0)
        val bubble = column().apply {
            setPadding(14.dp, 9.dp, 14.dp, 10.dp)
            background = PrimioStyle.glass(activity, 15)
            addView(text(name, 12f).apply {
                setTextColor(palette.accent)
                setSingleLine()
                ellipsize = TextUtils.TruncateAt.END
                setTypeface(null, Typeface.BOLD)
            })
            addView(text(message).apply { maxLines = 3; ellipsize = TextUtils.TruncateAt.END })
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
            setOnClickListener { show(true) }
        }
        bubbles.addView(bubble, LinearLayout.LayoutParams(-1, -2).apply { topMargin = 6.dp })
        bubble.postDelayed({ bubbles.removeView(bubble) }, 4000)
    }

    private fun member(p: JSONObject) {
        val id = p.getString("id")
        val owner = p.optBoolean("host")
        val control = p.optBoolean("control")
        val ready = p.optString("state") == "ready"
        val status = when (p.optString("state")) {
            "ready" -> tr("Prêt")
            "loading" -> tr("Chargement")
            else -> tr("Choix de la source")
        }
        val role = listOfNotNull(if (owner) tr("Hôte") else null, if (control) tr("Contrôle") else null, status)
        val line = row().apply { setPadding(4.dp, 8.dp, 0, 8.dp) }
        val label = p.getString("name") + if (state.optString("me") == id) " · " + tr("Vous") else ""
        line.addView(column().apply {
            addView(text(label).apply {
                setTypeface(null, Typeface.BOLD)
                setSingleLine()
                ellipsize = TextUtils.TruncateAt.END
            })
            addView(text(role.joinToString(" · "), 12f).apply { setTextColor(if (ready) palette.accent else palette.muted) })
        }, weight())
        if (state.optBoolean("host")) {
            if (p.optBoolean("eligible") && !control && (owner || ready)) {
                line.addView(button(tr(if (owner) "Reprendre le contrôle" else "Donner le contrôle")) {
                    send(JSONObject().put("action", "control").put("target", id))
                }.apply { maxWidth = 132.dp })
            }
            if (!owner) {
                line.addView(button(tr(if (confirm == id) "Confirmer" else "Retirer")) {
                    if (confirm == id) {
                        confirm = null
                        send(JSONObject().put("action", "kick").put("target", id))
                    } else confirm = id
                    redraw()
                }, LinearLayout.LayoutParams(-2,-2).apply { leftMargin = 6.dp })
            }
        }
        list.addView(line)
    }

    private fun redraw() {
        if (!showing) return
        list.removeAllViews()
        val participants = state.optJSONArray("participants") ?: JSONArray()
        if (chatting) {
            if (history.length() == 0) list.addView(text(tr("Aucun message pour le moment")).apply {
                gravity = Gravity.CENTER
                setPadding(0, 20.dp, 0, 0)
                setTextColor(palette.muted)
            })
            for (i in 0 until history.length()) {
                val m = history.getJSONObject(i)
                list.addView(text(m.getString("name"), 12f).apply {
                    setTextColor(palette.accent)
                    setPadding(0, 8.dp, 0, 2.dp)
                })
                list.addView(text(m.getString("text")))
            }
            scroll.post { scroll.scrollTo(0, list.height) }
        } else for (i in 0 until participants.length()) member(participants.getJSONObject(i))
    }

    fun update(next: JSONObject) {
        if (next.optBoolean("closed")) {
            waiting = false
            state = next
            history = JSONArray()
            input.text.clear()
            hide()
            toggle.visibility = View.GONE
            bubbles.removeAllViews()
            bubble("Watch Party", tr("Séance terminée"))
            return
        }
        if (next.optBoolean("error")) {
            bubble("Watch Party", tr("Action impossible. Vérifiez le message ou la connexion."))
            return
        }
        if (next.optBoolean("offline")) {
            subtitle.text = tr("Reconnexion…")
            return
        }
        val previous = waiting
        state = next
        waiting = next.optBoolean("waiting")
        val count = next.optInt("count")
        val ready = next.optInt("readyCount")
        title.text = "Watch Party  ·  $ready / $count " + tr("prêts")
        subtitle.text = tr(if (waiting) "En attente des participants" else "Lecture synchronisée")
        toggle.text = tr("Discussion") + " · " + count
        progress.max = count
        progress.progress = ready
        next.optJSONArray("messages")?.let { history = it }
        if (waiting && !previous) show(showing && chatting)
        else if (previous && !waiting && !chatting) hide()
        else if (previous && !waiting && showing) show(true)
        else redraw()
        if (!showing || !chatting) next.optJSONArray("notices")?.let { notices ->
            for (i in 0 until notices.length()) {
                val m = notices.getJSONObject(i)
                bubble(m.getString("name"), m.getString("text"))
            }
        }
    }
}
