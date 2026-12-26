package fr.azks.primio

import android.app.Dialog
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.widget.*
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import org.json.JSONArray
import org.json.JSONObject

/** Full-screen controls over the live video. Bind only the thumbnails near the viewport. */
internal class EpisodeGallery(
    private val player: PlayerActivity,
    queue: JSONArray,
    private val current: String,
    private val party: PartyOverlay?,
    private val loadImage: (ImageView, String, String) -> Unit,
    private val mark: (JSONObject) -> Unit,
    private val play: (String) -> Unit
) : Dialog(player, android.R.style.Theme_Material_NoActionBar_Fullscreen) {
    private val Int.dp get() = PrimioStyle.dp(player,this)
    private fun tr(value: String) = PrimioI18n.text(player,value)
    private val palette = PrimioStyle.palette(player)
    private val seasons = (0 until queue.length()).map { queue.getJSONObject(it) }.groupBy { it.optInt("season",1) }.toSortedMap()
    private var season = seasons.entries.firstOrNull { group -> group.value.any { it.optString("id")==current } }?.key ?: seasons.firstKey()
    private var entries = seasons.getValue(season)
    private var selected = entries.firstOrNull { it.optString("id")==current } ?: entries.first()
    private val root = FrameLayout(player)
    private val cards = RecyclerView(player)
    private val strip = LinearLayout(player)
    private val tabs = HorizontalScrollView(player)
    private val label = PrimioStyle.text(player,"",16f)
    private val name = PrimioStyle.text(player,"",16f)
    private val info = PrimioIconButton(player,"info",tr("Synopsis")) { showInfo() }
    private val eye = PrimioIconButton(player,"eye",tr("Marquer comme vu")) {
        mark(selected)
        refresh()
    }
    private val action = LinearLayout(player)
    private var infoDialog:PrimioSheet?=null
    private val panel = LinearLayout(player)
    private val widthPx = player.resources.displayMetrics.widthPixels
    private val heightPx = player.resources.displayMetrics.heightPixels
    private val thumb = minOf((widthPx*.202).toInt(),(heightPx*.44).toInt()).coerceIn(112.dp,218.dp)
    private val high = thumb*52/100
    private val cardWidth = thumb+16.dp
    private val layout = LinearLayoutManager(player,RecyclerView.HORIZONTAL,false)
    private val adapter = object : RecyclerView.Adapter<Card>() {
        override fun onCreateViewHolder(parent: ViewGroup, type:Int) = Card()
        override fun getItemCount() = entries.size
        override fun onBindViewHolder(holder:Card, position:Int) = holder.bind(entries[position])
        override fun onViewRecycled(holder:Card) = holder.recycle()
    }

    private fun itemTitle(ep:JSONObject) = ep.optString("title").ifBlank { tr("Épisode") }
    private fun index(ep:JSONObject) = ep.optInt("episode")
    private fun seasonTitle(n:Int) = if(n==0) tr("Hors-série") else PrimioI18n.text(player,"Saison {n}",mapOf("n" to n))
    private fun border(active:Boolean,hovered:Boolean) = GradientDrawable().apply {
        cornerRadius=11.dp.toFloat()
        if(active)setStroke(2.dp,palette.accent) else if(hovered)setStroke(1.dp,0xafffffff.toInt())
    }

    private inner class Card : RecyclerView.ViewHolder(LinearLayout(player)) {
        private val cell = itemView as LinearLayout
        private val frame = FrameLayout(player)
        private val picture = ImageView(player)
        private val caption = PrimioStyle.text(player,"",13f)
        private val bar = PrimioEpisodeProgress(player)
        private val tick = PrimioStyle.text(player,"✓",13f)
        private val now = PrimioStyle.text(player,tr("En cours"),11f)
        private var entry:JSONObject?=null
        init {
            cell.orientation=LinearLayout.VERTICAL
            cell.layoutParams=RecyclerView.LayoutParams(cardWidth,-1)
            cell.setPadding(0,0,16.dp,0)
            cell.isFocusable=true
            frame.background=GradientDrawable().apply { setColor(0xff19232d.toInt());cornerRadius=11.dp.toFloat() }
            frame.clipToOutline=true
            frame.addView(picture,FrameLayout.LayoutParams(-1,-1))
            for(v in listOf(tick,now)){
                v.background=GradientDrawable().apply { setColor(0xb5101113.toInt());cornerRadius=14.dp.toFloat() }
                v.setPadding(6.dp,2.dp,6.dp,2.dp)
                frame.addView(v,FrameLayout.LayoutParams(-2,-2,Gravity.TOP or Gravity.START).apply{ leftMargin=7.dp;topMargin=7.dp })
            }
            frame.addView(bar,FrameLayout.LayoutParams(-1,3.dp,Gravity.BOTTOM).apply{leftMargin=9.dp;rightMargin=9.dp;bottomMargin=7.dp})
            cell.addView(frame,LinearLayout.LayoutParams(-1,high))
            caption.setSingleLine()
            caption.ellipsize=TextUtils.TruncateAt.END
            caption.gravity=Gravity.CENTER_VERTICAL
            cell.addView(caption,LinearLayout.LayoutParams(-1,34.dp))
            cell.setOnHoverListener { _,event ->
                frame.foreground=border(entry===selected,event.action!=android.view.MotionEvent.ACTION_HOVER_EXIT)
                false
            }
            cell.setOnClickListener {
                val ep=entry?:return@setOnClickListener
                if(selected===ep) choose(ep) else select(ep)
            }
            cell.setOnLongClickListener { entry?.let { select(it);showInfo() };true }
            cell.setOnFocusChangeListener { _,hasFocus -> if(hasFocus)entry?.let { select(it) } }
        }
        fun recycle() {
            entry = null
            picture.tag = null
            picture.setImageDrawable(null)
            loadImage(picture, "", "")
        }
        fun bind(ep:JSONObject) {
            entry=ep
            val title=(if(index(ep)>0)"${index(ep)}. " else "")+itemTitle(ep)
            cell.contentDescription=title
            caption.text=title
            picture.tag=null
            picture.scaleType=ImageView.ScaleType.CENTER
            picture.setImageDrawable(PrimioIconDrawable(player,"play"))
            loadImage(picture,ep.optString("thumbnail"),ep.optString("fallbackThumbnail"))
            render()
        }
        fun render(){
            val ep=entry?:return
            val isCurrent=ep.optString("id")==current
            val watched=ep.optBoolean("watched")
            val active=selected===ep
            frame.foreground=border(active,cell.isHovered)
            caption.setTextColor(if(active)palette.accent else palette.text)
            tick.visibility=if(watched&&!isCurrent)View.VISIBLE else View.GONE
            now.visibility=if(isCurrent)View.VISIBLE else View.GONE
            bar.fraction=if(watched)1f else ep.optDouble("progress",0.0).toFloat().coerceIn(0f,1f)
        }
    }

    init {
        requestWindowFeature(Window.FEATURE_NO_TITLE)
        window?.apply {
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
            decorView.systemUiVisibility=player.window.decorView.systemUiVisibility
        }
        root.background=GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
            intArrayOf(0x92000000.toInt(),0x11000000,0x28000000,0xb8000000.toInt(),0xdf000000.toInt()))
        root.setPadding(32.dp,10.dp,24.dp,18.dp)
        root.addView(PrimioIconButton(player,"back",tr("Retour")){dismiss()},FrameLayout.LayoutParams(48.dp,48.dp,Gravity.START).apply{leftMargin=-14.dp})
        label.gravity=Gravity.CENTER
        label.setSingleLine()
        label.ellipsize=TextUtils.TruncateAt.END
        root.addView(label,FrameLayout.LayoutParams(widthPx/2,48.dp,Gravity.TOP or Gravity.CENTER_HORIZONTAL))
        if(party!=null)root.addView(party.participantStack{dismiss();party.openPeople()},
            FrameLayout.LayoutParams(-2,48.dp,Gravity.END))
        panel.orientation=LinearLayout.VERTICAL
        val line=LinearLayout(player).apply{gravity=Gravity.CENTER_VERTICAL}
        action.gravity=Gravity.CENTER_VERTICAL
        val launch={ choose(selected) }
        action.addView(PrimioIconButton(player,"play",tr("Regarder"),launch),LinearLayout.LayoutParams(44.dp,44.dp))
        name.setPadding(10.dp,0,10.dp,0)
        name.setSingleLine()
        name.ellipsize=TextUtils.TruncateAt.END
        name.maxWidth=widthPx/4
        name.setTypeface(PrimioStyle.body(player),Typeface.BOLD)
        action.addView(name)
        action.setOnClickListener{choose(selected)}
        line.addView(action)
        line.addView(eye,LinearLayout.LayoutParams(48.dp,48.dp))
        line.addView(info,LinearLayout.LayoutParams(48.dp,48.dp))
        tabs.isHorizontalScrollBarEnabled=false
        tabs.addView(strip,FrameLayout.LayoutParams(-2,-1))
        line.addView(tabs,LinearLayout.LayoutParams(0,48.dp,1f))
        panel.addView(line,LinearLayout.LayoutParams(-1,52.dp).apply{bottomMargin=26.dp})
        cards.layoutManager=layout
        cards.itemAnimator=null
        cards.adapter=adapter
        cards.overScrollMode=View.OVER_SCROLL_NEVER
        panel.addView(cards,LinearLayout.LayoutParams(-1,high+36.dp))
        root.addView(panel,FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM))
        setContentView(root)
        bindSeason(season)
    }
    private fun bindSeason(n:Int){
        season=n
        entries=seasons.getValue(n)
        selected=entries.firstOrNull{it.optString("id")==current}?:entries.first()
        strip.removeAllViews()
        strip.gravity=Gravity.END
        tabs.isFillViewport=true
        if(seasons.size>1)for(key in seasons.keys){
            val tab=PrimioStyle.text(player,seasonTitle(key),14f).apply {
                setPadding(16.dp,0,16.dp,0);gravity=Gravity.CENTER
                isSelected=key==n
                isFocusable=true
                setTextColor(if(isSelected)palette.accent else palette.muted)
                background=PrimioStyle.bare(player)
                if(isSelected)setCompoundDrawables(null,null,null,GradientDrawable().apply{
                    setColor(palette.accent);cornerRadius=2.dp.toFloat();setBounds(0,0,58.dp,3.dp)
                })
                setOnClickListener { if(key!=season)bindSeason(key) }
            }
            strip.addView(tab,LinearLayout.LayoutParams(-2,44.dp))
            if(key==n)tabs.post { tabs.scrollTo((tab.left+tab.width/2-tabs.width/2).coerceAtLeast(0),0) }
        }
        adapter.notifyDataSetChanged()
        layout.scrollToPositionWithOffset((entries.indexOf(selected)-1).coerceAtLeast(0),0)
        refresh()
    }
    private fun select(ep:JSONObject){ selected=ep;refresh() }
    private fun choose(ep:JSONObject){
        val id=ep.optString("id")
        if(id==current){dismiss();return}
        if(party!=null&&!party.canChoose){ select(ep);return }
        dismiss()
        play(id)
    }
    private var allowed = party?.canChoose
    fun updateProgress(position:Double,duration:Double) {
        if(allowed!=party?.canChoose){ allowed=party?.canChoose;refresh() }
        if(duration<=0)return
        for(i in 0 until cards.childCount){
            val child=cards.getChildAt(i)
            val ep=entries.getOrNull(cards.getChildAdapterPosition(child))?:continue
            if(ep.optString("id")==current) {
                ep.put("progress",(position/duration).coerceIn(0.0,1.0))
                (cards.getChildViewHolder(child) as? Card)?.render()
            }
        }
    }
    fun refresh(){
        label.text=PrimioI18n.text(player,"Épisode {n}",mapOf("n" to index(selected)))
        val watched=selected.optBoolean("watched")
        eye.isSelected=watched
        eye.contentDescription=tr(if(watched)"Marquer comme non vu" else "Marquer comme vu")
        val own=selected.optString("id")==current
        name.text=tr(if(own)"Reprendre" else if(party!=null)"Lire ensemble" else "Regarder")
        action.visibility=if(!own&&party!=null&&!party.canChoose)View.GONE else View.VISIBLE
        for(i in 0 until cards.childCount)(cards.getChildViewHolder(cards.getChildAt(i)) as? Card)?.render()
    }
    private fun showInfo(){
        val text=selected.optString("description")
        val info=PrimioSheet(player,itemTitle(selected),true)
        if(text.isNotBlank())info.section(text)
        infoDialog=info
        info.show()
    }
    override fun dismiss(){infoDialog?.dismiss();infoDialog=null;super.dismiss()}
    override fun show(){
        super.show()
        window?.setLayout(-1,-1)
    }
}
