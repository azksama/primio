package fr.azks.primio

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.app.Activity
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.text.InputFilter
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.view.animation.DecelerateInterpolator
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
    private val people = row().apply {
        contentDescription=tr("Participants")
        isFocusable=true
        setOnClickListener{select(false)}
    }
    private val chat = PrimioIconButton(activity,"back",tr("Discussion")) { select(true) }
    private var choosingReaction = false
    private val list = column()
    private val scroll = ScrollView(activity)
    private val composer = row()
    private val input = EditText(activity)
    private val bubbles = column()
    private val exit = button(tr("Quitter la séance")) { activity.finish() }
    private val close = PrimioIconButton(activity,"close",tr("Fermer")) { if (waiting) activity.finish() else hide() }
    val toggle = PrimioIconButton(activity, "chat", tr("Ouvrir la discussion")) { show(true) }
    val quick = PrimioIconButton(activity, "react", tr("Réagir")) { tray(quickTray.visibility != View.VISIBLE) }
    val quickTray = HorizontalScrollView(activity)
    var onTray: (Boolean) -> Unit = {}
    var onPanel: (Boolean) -> Unit = {}
    var onClosed: () -> Unit = {}
    private var expanded: String? = null
    val canAdvance get() = state.optBoolean("canAdvance")
    val canChoose get() = state.optBoolean("canChoose")
    fun openPeople() = show(false)
    private fun tray(open:Boolean) {
        quickTray.visibility = if(open) View.VISIBLE else View.GONE
        quick.symbol = if(open) "close" else "react"
        onTray(open)
    }
    private val nextEpisode = button(tr("Épisode suivant")) { send(JSONObject().put("action", "next")) }
    private val reactionScroll = HorizontalScrollView(activity)
    private val floaters = FrameLayout(activity)
    private val floatAnimations = mutableMapOf<View, ValueAnimator>()
    private val floatTimers = mutableMapOf<View, Runnable>()
    private val floatHandler = Handler(Looper.getMainLooper())
    private val seenReactions = LinkedHashSet<Long>()
    private var floatSequence = 0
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
        card.setBackgroundColor(0x00000000)
        card.isClickable = true
        card.setPadding(16.dp, 8.dp, 16.dp, 10.dp)
        val head = row()
        title.typeface=PrimioStyle.display(activity)
        title.textSize=21f
        title.setSingleLine()
        title.ellipsize = TextUtils.TruncateAt.END
        head.addView(chat,LinearLayout.LayoutParams(44.dp,48.dp))
        subtitle.setTextColor(palette.muted)
        subtitle.setSingleLine()
        subtitle.ellipsize=TextUtils.TruncateAt.END
        head.addView(column().apply{addView(title);addView(subtitle)},weight())
        head.addView(people, LinearLayout.LayoutParams(-2,48.dp))
        head.addView(close, LinearLayout.LayoutParams(44.dp,48.dp))
        card.addView(head,LinearLayout.LayoutParams(-1,58.dp))
        progress.progressTintList = ColorStateList.valueOf(palette.accent)
        card.addView(progress, LinearLayout.LayoutParams(-1, 12.dp))
        card.addView(View(activity).apply{setBackgroundColor(0x33ffffff)},LinearLayout.LayoutParams(-1,1.dp))
        scroll.addView(list)
        card.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
        nextEpisode.visibility = View.GONE
        nextEpisode.background=PrimioStyle.bare(activity)
        nextEpisode.setTextColor(palette.accent)
        val footer=row()
        footer.addView(nextEpisode, weight().apply {
            topMargin = 4.dp
            bottomMargin = 4.dp
        })
        exit.setTextColor(0xffff948c.toInt())
        exit.background=PrimioStyle.bare(activity)
        footer.addView(exit)
        card.addView(footer)
        quickTray.visibility=View.GONE
        quickTray.isHorizontalScrollBarEnabled=false
        val quickRow=row()
        for(emoji in REACTIONS){
            quickRow.addView(text(emoji,21f).apply {
                gravity=Gravity.CENTER
                contentDescription=tr("Réagir")+" "+emoji
                isFocusable=true
                setOnClickListener {
                    if(!waiting && !pip)send(JSONObject().put("action","react").put("emoji",emoji))
                    tray(false)
                }
            },LinearLayout.LayoutParams(47.dp,46.dp))
        }
        quickTray.addView(quickRow)
        reactionScroll.isHorizontalScrollBarEnabled = false
        reactionScroll.isFillViewport = true
        reactionScroll.isFocusable = false
        reactionScroll.visibility = View.GONE
        val paletteRow = row().apply { gravity = Gravity.CENTER }
        for (emoji in REACTIONS) {
            val react = PrimioStyle.button(activity, emoji, tr("Réagir") + " " + emoji) {
                send(JSONObject().put("action", "react").put("emoji", emoji))
                choosingReaction=false;syncActions()
            }.apply {
                background = PrimioStyle.bare(activity)
                textSize = 20f
                setPadding(0, 0, 0, 0)
                includeFontPadding = false
                minWidth = 0
                minHeight = 0
                isFocusableInTouchMode = false
            }
            paletteRow.addView(react, LinearLayout.LayoutParams(46.dp, 46.dp).apply {
                leftMargin = 2.dp
                rightMargin = 2.dp
            })
        }
        reactionScroll.addView(paletteRow, FrameLayout.LayoutParams(-2, 46.dp))
        card.addView(reactionScroll, LinearLayout.LayoutParams(-1, 46.dp).apply { bottomMargin = 6.dp })
        input.apply {
            background = null
            typeface = PrimioStyle.body(activity)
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
        composer.background=GradientDrawable().apply{
            setColor(0x18ffffff)
            cornerRadius=26.dp.toFloat()
            setStroke(1.dp,0x38ffffff)
        }
        composer.addView(PrimioIconButton(activity,"react",tr("Réagir")){
            choosingReaction=!choosingReaction
            syncActions()
        },LinearLayout.LayoutParams(46.dp,46.dp))
        composer.addView(input, LinearLayout.LayoutParams(0, 46.dp, 1f))
        composer.addView(PrimioIconButton(activity,"send",tr("Envoyer")) { submit() }.apply{
            background=GradientDrawable().apply{shape=GradientDrawable.OVAL;setColor(palette.accent)}
        },LinearLayout.LayoutParams(36.dp,36.dp).apply{rightMargin=5.dp})
        card.addView(composer,LinearLayout.LayoutParams(-1,48.dp).apply{topMargin=6.dp})
        shade.addView(card)
        root.addView(shade, FrameLayout.LayoutParams(-1, -1))
        val width = minOf(280.dp, (activity.resources.displayMetrics.widthPixels * .43).toInt())
        root.addView(bubbles, FrameLayout.LayoutParams(width, -2, Gravity.CENTER_VERTICAL or Gravity.END).apply {
            rightMargin = 18.dp
        })
        floaters.isClickable = false
        floaters.isFocusable = false
        floaters.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        floaters.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(v: View) {}
            override fun onViewDetachedFromWindow(v: View) { clearReactions() }
        })
        root.addView(floaters, FrameLayout.LayoutParams(-1, -1))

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
        if(messages) toggle.unread=false
        expanded=null
        confirm = null
        if (!messages) hideKeyboard()
        choosingReaction=false
        chat.visibility = if(messages)View.GONE else View.VISIBLE
        chat.symbol=if(waiting)"chat" else "back"
        people.visibility = if(messages)View.VISIBLE else View.GONE
        composer.visibility = if (messages) View.VISIBLE else View.GONE
        exit.visibility = if (!messages) View.VISIBLE else View.GONE
        redraw()
    }

    private fun show(messages: Boolean) {
        if (pip || state.optBoolean("closed")) return
        val width = minOf(if (waiting) 510.dp else 412.dp, activity.resources.displayMetrics.widthPixels - 32.dp)
        card.layoutParams = FrameLayout.LayoutParams(width, -1, if (waiting) Gravity.CENTER else Gravity.END).apply {
            setMargins(12.dp, 10.dp, 12.dp, 10.dp)
        }
        clearReactions()
        tray(false)
        onPanel(true)
        card.background=if(waiting) PrimioStyle.glass(activity,22) else null
        shade.background=if(waiting) android.graphics.drawable.ColorDrawable(0xac000000.toInt())
            else GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(
                0x00000000,0x05000000,0x15000000,0x45000000,0x75000000,0x85000000.toInt()
            ))
        shade.visibility = View.VISIBLE
        bubbles.removeAllViews()
        select(messages)
    }

    private fun hide() {
        hideKeyboard()
        shade.visibility = View.GONE
        onPanel(false)
    }

    fun back(): Boolean {
        if(quickTray.visibility==View.VISIBLE){tray(false);return true}
        if (!showing) return false
        if(choosingReaction){choosingReaction=false;syncActions()}
        else if(!waiting && !chatting) select(true)
        else if (waiting && chatting) select(false)
        else if (waiting) activity.finish()
        else hide()
        return true
    }

    fun pictureInPicture(active: Boolean) {
        pip = active
        bubbles.removeAllViews()
        if (active) {
            clearReactions()
            hide()
        } else if (waiting) show(false)
    }

    private fun bubble(name: String, message: String) {
        if (pip) return
        toggle.unread=true
        if (bubbles.childCount >= 2) bubbles.removeViewAt(0)
        val bubble = column().apply {
            setPadding(14.dp, 9.dp, 14.dp, 10.dp)
            background = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,intArrayOf(0x10000000,0x89000000.toInt(),0x99000000.toInt(),0x64000000))
            setPadding(22.dp,7.dp,14.dp,7.dp)
            addView(text(name, 12f).apply {
                setTextColor(palette.accent)
                setSingleLine()
                ellipsize = TextUtils.TruncateAt.END
                setTypeface(null, Typeface.BOLD)
            })
            addView(text(message).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END })
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
            setOnClickListener { show(true) }
        }
        bubbles.addView(bubble, LinearLayout.LayoutParams(-1, -2).apply { topMargin = 6.dp })
        bubble.postDelayed({ bubbles.removeView(bubble) }, 4000)
    }

    private fun syncActions() {
        val visible = showing && chatting
        reactionScroll.visibility = if (visible && choosingReaction && !waiting) View.VISIBLE else View.GONE
        nextEpisode.visibility = if (showing && !chatting && canAdvance) View.VISIBLE else View.GONE
    }

    private fun receiveReactions(reactions: JSONArray) {
        for (i in 0 until reactions.length()) {
            val reaction = reactions.optJSONObject(i) ?: continue
            val id = (reaction.opt("id") as? Number)?.toLong() ?: continue
            val emoji = reaction.optString("emoji")
            if (emoji !in REACTIONS || !seenReactions.add(id)) continue
            while (seenReactions.size > 128) {
                val oldest = seenReactions.iterator()
                if (!oldest.hasNext()) break
                oldest.next()
                oldest.remove()
            }
            if (waiting || pip || state.optBoolean("closed")) continue
            floatReaction(emoji)
        }
    }

    private fun floatReaction(emoji: String) {
        if (floaters.childCount >= 6) floaters.getChildAt(0)?.let { removeReaction(it) }
        val width = floaters.width.takeIf { it > 0 } ?: activity.resources.displayMetrics.widthPixels
        val height = floaters.height.takeIf { it > 0 } ?: activity.resources.displayMetrics.heightPixels
        val size = 56.dp
        val slot = floatSequence++
        val lane = if (showing) 64.dp else width - 64.dp
        val minCenter = size / 2 + 8.dp
        val maxCenter = (width - size / 2 - 8.dp).coerceAtLeast(minCenter)
        val centerX = (lane + ((slot % 3) - 1) * 12.dp).coerceIn(minCenter, maxCenter)
        val safeTop = 84.dp
        val maxTop = (height - size - minOf(148.dp, height / 3)).coerceAtLeast(safeTop)
        val drift = minOf(72.dp, ((maxTop - safeTop) * .6f).toInt().coerceAtLeast(0))
        val earliestTop = (maxTop - drift).coerceAtLeast(safeTop)
        val desiredTop = (height * .62f).toInt() - size / 2 - (slot % 2) * 10.dp
        val startTop = desiredTop.coerceIn(earliestTop, maxTop)
        val view = text(emoji, 26f).apply {
            gravity = Gravity.CENTER
            includeFontPadding = false
            background = PrimioStyle.glass(activity, 28)
            isClickable = false
            isFocusable = false
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        floaters.addView(view, FrameLayout.LayoutParams(size, size, Gravity.TOP or Gravity.START).apply {
            leftMargin = centerX - size / 2
            topMargin = startTop
        })
        if (state.optBoolean("reduceMotion")) {
            val timer = Runnable { removeReaction(view) }
            floatTimers[view] = timer
            floatHandler.postDelayed(timer, 1800)
            return
        }
        val animator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 2400
            interpolator = DecelerateInterpolator()
            addUpdateListener { animation ->
                val fraction = animation.animatedValue as Float
                view.translationY = -drift * fraction
                view.alpha = if (fraction < .62f) 1f else (1f - (fraction - .62f) / .38f).coerceIn(0f, 1f)
                val scale = .88f + .12f * (fraction / .15f).coerceAtMost(1f)
                view.scaleX = scale
                view.scaleY = scale
            }
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    if (floatAnimations[view] === animation) removeReaction(view)
                }
            })
        }
        floatAnimations[view] = animator
        animator.start()
    }

    private fun removeReaction(view: View) {
        floatAnimations.remove(view)?.cancel()
        floatTimers.remove(view)?.let { floatHandler.removeCallbacks(it) }
        floaters.removeView(view)
    }

    private fun clearReactions() {
        val views = mutableSetOf<View>()
        views.addAll(floatAnimations.keys)
        views.addAll(floatTimers.keys)
        for (i in 0 until floaters.childCount) views.add(floaters.getChildAt(i))
        for (view in views) removeReaction(view)
        floaters.removeAllViews()
    }

    private fun avatar(name:String,id:String,size:Int)=text(name.take(1).uppercase(),if(size>30)15f else 12f).apply {
        gravity=Gravity.CENTER
        setTextColor(0xff10151c.toInt())
        background=GradientDrawable().apply{
            shape=GradientDrawable.OVAL
            setColor(intArrayOf(0xff5dd8c5.toInt(),0xffce97ed.toInt(),0xffff9a73.toInt(),0xff97c6ff.toInt())[id.hashCode() and 3])
            setStroke(1.dp,0xe00c1117.toInt())
        }
        layoutParams=LinearLayout.LayoutParams(size.dp,size.dp)
    }
    fun participantStack(action:()->Unit):LinearLayout = row().apply{
        contentDescription=tr("Participants")
        isFocusable=true
        setOnClickListener{action()}
        fillStack(this)
    }
    private fun fillStack(stack:LinearLayout){
        stack.removeAllViews()
        val users=state.optJSONArray("participants")?:JSONArray()
        for(i in 0 until minOf(3,users.length())){
            val p=users.getJSONObject(i)
            stack.addView(avatar(p.optString("name"),p.optString("id"),29),LinearLayout.LayoutParams(29.dp,29.dp).apply{if(i>0)leftMargin=(-7).dp})
        }
        stack.addView(ImageView(activity).apply{setImageDrawable(PrimioIconDrawable(activity,"chevron"))},
            LinearLayout.LayoutParams(16.dp,16.dp).apply{leftMargin=6.dp})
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
        val latency = p.optInt("rtt",0).takeIf{it>0}?.let{"$it ms"}
        val role = listOfNotNull(if (owner) tr("Hôte") else null, if (control) tr("Contrôle") else null, status, latency)
        val line = row().apply { setPadding(4.dp, 8.dp, 0, 8.dp) }
        val label = p.getString("name") + if (state.optString("me") == id) " · " + tr("Vous") else ""
        line.addView(avatar(label,id,37),LinearLayout.LayoutParams(37.dp,37.dp).apply{rightMargin=10.dp})
        line.addView(column().apply {
            addView(text(label).apply {
                setTypeface(null, Typeface.BOLD)
                setSingleLine()
                ellipsize = TextUtils.TruncateAt.END
            })
            addView(text(role.joinToString(" · "), 12f).apply { setTextColor(if (control || owner) palette.accent else palette.muted) })
        }, weight())
        val canTransfer = p.optBoolean("eligible") && !control && (owner || ready)
        if(state.optBoolean("host") && (!owner || canTransfer)){
            line.addView(button("•••") {
                expanded=if(expanded==id)null else id
                confirm=null
                redraw()
            }.apply {
                contentDescription=tr("Options")+" · "+p.getString("name")
                background=PrimioStyle.bare(activity)
            },LinearLayout.LayoutParams(48.dp,44.dp))
        }
        list.addView(line)
        if(expanded==id && state.optBoolean("host")){
            if(canTransfer)list.addView(button(tr(if(owner)"Reprendre le contrôle" else "Donner le contrôle")){
                expanded=null
                send(JSONObject().put("action","control").put("target",id))
                redraw()
            }.apply{setTextColor(palette.accent);background=PrimioStyle.bare(activity)})
            if(!owner)list.addView(button(tr(if(confirm==id)"Confirmer" else "Retirer")){
                if(confirm==id){
                    expanded=null
                    confirm=null
                    send(JSONObject().put("action","kick").put("target",id))
                }else confirm=id
                redraw()
            }.apply{setTextColor(0xffff948c.toInt());background=PrimioStyle.bare(activity)})
        }
    }

    private var displayedChat: Pair<String, String>? = null
    private var displayedPeople: String? = null

    private fun redraw() {
        syncActions()
        if (!showing) return
        subtitle.visibility=if(waiting || chatting)View.VISIBLE else View.GONE
        progress.visibility=if(waiting)View.VISIBLE else View.GONE
        title.text=if(waiting) "Watch Party  ·  "+state.optInt("readyCount")+" / "+state.optInt("count")+" "+tr("prêts") else if(chatting)"WATCH PARTY" else tr("Participants").uppercase()+"  "+state.optInt("count")
        val participants = state.optJSONArray("participants") ?: JSONArray()
        if (chatting) {
            val roster = participants.toString()
            if (roster != displayedPeople) {
                fillStack(people)
                displayedPeople = roster
            }
            // A presence tick must not take the reader back to the last message.
            val messages = state.optString("me") to history.toString()
            if (displayedChat == messages) return
            displayedChat = messages
        } else displayedChat = null
        list.removeAllViews()
        if (chatting) {
            if (history.length() == 0) list.addView(text(tr("Aucun message pour le moment")).apply {
                gravity = Gravity.CENTER
                setPadding(0, 20.dp, 0, 0)
                setTextColor(palette.muted)
            })
            for (i in 0 until history.length()) {
                val m = history.getJSONObject(i)
                val id=m.optString("author")
                val author=if(id==state.optString("me"))tr("Vous") else m.getString("name")
                val entry=row().apply{gravity=Gravity.TOP;setPadding(0,11.dp,0,3.dp)}
                entry.addView(avatar(author,id,34),LinearLayout.LayoutParams(34.dp,34.dp).apply{rightMargin=10.dp})
                val time=m.optLong("sentAt")
                val heading=row()
                heading.addView(text(author,12f).apply{setTextColor(if(id==state.optString("me"))palette.accent else 0xffcbb6e8.toInt());maxWidth=180.dp;setSingleLine();ellipsize=TextUtils.TruncateAt.END})
                if(time>0)heading.addView(text(android.text.format.DateFormat.format("HH:mm",time).toString(),11f).apply{setTextColor(palette.muted);setPadding(10.dp,0,0,0)})
                entry.addView(column().apply{addView(heading);addView(text(m.getString("text")))},weight())
                list.addView(entry)
            }
            scroll.post { scroll.scrollTo(0, list.height) }
        } else for (i in 0 until participants.length()) member(participants.getJSONObject(i))
    }

    fun update(next: JSONObject) {
        if (state.optBoolean("closed")) return
        if (next.optBoolean("closed")) {
            waiting = false
            state = next
            history = JSONArray()
            list.removeAllViews()
            people.removeAllViews()
            displayedChat = null
            displayedPeople = null
            input.text.clear()
            hide()
            clearReactions()
            seenReactions.clear()
            tray(false)
            quick.visibility=View.GONE
            toggle.visibility = View.GONE
            bubbles.removeAllViews()
            bubble("Watch Party", tr("Séance terminée"))
            onClosed()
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
        if (waiting) clearReactions()
        val count = next.optInt("count")
        val ready = next.optInt("readyCount")
        title.text = "Watch Party  ·  $ready / $count " + tr("prêts")
        subtitle.text = tr(if (waiting) "En attente des participants" else "Lecture synchronisée")
        quick.visibility=if(waiting)View.GONE else View.VISIBLE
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
        next.optJSONArray("reactions")?.let { receiveReactions(it) }
    }

    companion object {
        private val REACTIONS = listOf("❤️", "😂", "😮", "😢", "👏", "🔥")
    }
}
