package fr.azks.primio

import android.app.Dialog
import android.content.Context
import android.graphics.*
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.Drawable
import android.os.Bundle
import android.view.*
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.*
import kotlin.math.*

object PrimioStyle {
 fun television(c:Context):Boolean =
  (c.resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_TYPE_MASK)==android.content.res.Configuration.UI_MODE_TYPE_TELEVISION ||
   c.packageManager.hasSystemFeature(android.content.pm.PackageManager.FEATURE_LEANBACK)
 private var displayFace:Typeface?=null
 private var readingFace:Typeface?=null
 fun display(c:Context)=displayFace?:Typeface.createFromAsset(c.assets,"fonts/barlow-condensed.ttf").also{displayFace=it}
 fun body(c:Context)=readingFace?:Typeface.createFromAsset(c.assets,"fonts/dm-sans.ttf").also{readingFace=it}
 fun bare(c:Context)=android.graphics.drawable.StateListDrawable().apply{
  fun ring()=GradientDrawable().apply{shape=GradientDrawable.OVAL;setColor(0x35000000);setStroke(dp(c,2),palette(c).accent)}
  addState(intArrayOf(android.R.attr.state_focused),ring())
  addState(intArrayOf(android.R.attr.state_pressed),ring())
  addState(intArrayOf(),ColorDrawable(Color.TRANSPARENT))
 }
 val ivory=Color.rgb(247,249,250)
 fun dp(c:Context,n:Int)=(n*c.resources.displayMetrics.density).toInt()
 fun palette(c:Context)=PrimioPalette.from(c)
 private fun originalGlass(c:Context,radius:Int)=GradientDrawable().apply{
  setColor(androidx.core.graphics.ColorUtils.setAlphaComponent(palette(c).surface,if(radius>=48)128 else 248))
  cornerRadius=dp(c,if(radius>=48)radius else min(radius,16)).toFloat()
  setStroke(dp(c,1),0x22ffffff)
 }
 fun glass(c:Context,radius:Int=26):android.graphics.drawable.Drawable=if(palette(c).neumorphic)PrimioRelief(palette(c),c.resources.displayMetrics.density,dp(c,radius).toFloat()) else originalGlass(c,radius)
 fun field(c:Context,radius:Int=16):android.graphics.drawable.Drawable=if(palette(c).neumorphic)PrimioRelief(palette(c),c.resources.displayMetrics.density,dp(c,radius).toFloat(),true) else originalGlass(c,radius)
 fun focusGlass(c:Context,radius:Int=26):android.graphics.drawable.Drawable=if(palette(c).neumorphic&&!television(c))glass(c,radius) else android.graphics.drawable.StateListDrawable().apply{addState(intArrayOf(android.R.attr.state_focused),originalGlass(c,radius).apply{setStroke(dp(c,3),ivory)});addState(intArrayOf(android.R.attr.state_pressed),originalGlass(c,radius).apply{setStroke(dp(c,2),ivory)});addState(intArrayOf(),originalGlass(c,radius))}
 fun text(c:Context,label:String,size:Float=15f)=TextView(c).apply{text=label;textSize=size;typeface=body(c);setTextColor(palette(c).text);fontFeatureSettings="tnum"}
 fun button(c:Context,label:String,description:String=label,action:()->Unit)=text(c,label,15f).apply{contentDescription=description;gravity=Gravity.CENTER;minHeight=dp(c,48);minWidth=dp(c,48);setPadding(dp(c,16),dp(c,10),dp(c,16),dp(c,10));background=focusGlass(c);isClickable=true;isFocusable=true;setOnClickListener{action()}}
}

class PrimioSheet(context:Context,title:String,private val lateral:Boolean=false):Dialog(context) {
 private val player=context as? PlayerActivity
 private val docked=player!=null&&lateral&&context.resources.configuration.orientation==android.content.res.Configuration.ORIENTATION_LANDSCAPE
 private var returnTo:(()->Unit)?=null
 fun backTo(action:()->Unit){
  returnTo=action
  head.addView(PrimioIconButton(context,"back",PrimioI18n.text(context,"Retour")){dismiss();action()},0,LinearLayout.LayoutParams(48.dp,48.dp))
 }
 override fun cancel(){val back=returnTo;if(back!=null){dismiss();back()}else super.cancel()}
 val content=LinearLayout(context).apply{orientation=LinearLayout.VERTICAL;setPadding(20.dp,0,20.dp,12.dp)}
 val scroll=ScrollView(context).apply{isFillViewport=false;addView(content)}
 private val Int.dp:Int get()=PrimioStyle.dp(context,this)
 private val panel=LinearLayout(context).apply{orientation=LinearLayout.VERTICAL;background=PrimioStyle.glass(context)}
 private val head=LinearLayout(context).apply{gravity=Gravity.CENTER_VERTICAL;setPadding(20.dp,12.dp,16.dp,16.dp)}
 init {
  head.addView(PrimioStyle.text(context,title,20f).apply{setSingleLine(true);ellipsize=android.text.TextUtils.TruncateAt.END},LinearLayout.LayoutParams(0,-2,1f))
  head.addView(PrimioIconButton(context,"close",PrimioI18n.text(context,"Fermer")){dismiss()},LinearLayout.LayoutParams(48.dp,48.dp))
  if(docked){
   head.setPadding(20.dp,7.dp,14.dp,7.dp)
   panel.background=GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,intArrayOf(0x38000000,0x64000000,0x80000000.toInt()))
  }
  panel.addView(head)
  panel.addView(View(context).apply{setBackgroundColor(0x30ffffff)},LinearLayout.LayoutParams(-1,1.dp).apply{leftMargin=20.dp;rightMargin=20.dp})
  panel.addView(scroll,LinearLayout.LayoutParams(-1,0,1f))
  requestWindowFeature(Window.FEATURE_NO_TITLE);setContentView(panel)
  window?.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
 }
 fun headerChoice(label:String,action:()->Unit){
  head.addView(PrimioStyle.button(context,label){action()}.apply{
   textSize=13f;setSingleLine(true);ellipsize=android.text.TextUtils.TruncateAt.END
   setPadding(10.dp,8.dp,10.dp,8.dp)
   setCompoundDrawablesWithIntrinsicBounds(null,null,PrimioIconDrawable(context,"chevron"),null)
   compoundDrawablePadding=4.dp
  },1,LinearLayout.LayoutParams(132.dp,48.dp).apply{leftMargin=8.dp})
 }
 fun section(title:String){content.addView(PrimioStyle.text(context,title,12f).apply{setTextColor(PrimioStyle.palette(context).muted);setPadding(0,12.dp,0,10.dp)})}
 fun row(label:String,selected:Boolean=false,trailingIcon:String?=null,action:()->Unit):TextView{
  val palette=PrimioStyle.palette(context)
  return PrimioStyle.button(context,label,label){action()}.apply{
   gravity=Gravity.CENTER_VERTICAL or Gravity.START
   isSelected=selected
   background=if(PrimioStyle.television(context)) android.graphics.drawable.StateListDrawable().apply{
    fun plate(focus:Boolean)=GradientDrawable().apply{
     cornerRadius=10.dp.toFloat()
     setColor(if(selected)androidx.core.graphics.ColorUtils.setAlphaComponent(palette.accent,42) else if(focus)0x24ffffff else Color.TRANSPARENT)
     if(focus)setStroke(2.dp,PrimioStyle.ivory)
    }
    addState(intArrayOf(android.R.attr.state_focused),plate(true))
    addState(intArrayOf(),plate(false))
   } else if(!selected)PrimioStyle.bare(context) else GradientDrawable().apply{
    setColor(androidx.core.graphics.ColorUtils.setAlphaComponent(palette.accent,42));cornerRadius=10.dp.toFloat()
   }
   setPadding(12.dp,6.dp,12.dp,6.dp)
   textSize=14f
   if(selected)setTextColor(palette.accent)
   val glyph=if(selected)"tick" else trailingIcon
   if(glyph!=null){
    val icon=PrimioIconDrawable(context,glyph).apply{
     setBounds(0,0,18.dp,18.dp)
     if(selected)colorFilter=PorterDuffColorFilter(palette.accent,PorterDuff.Mode.SRC_IN)
    }
    setCompoundDrawablesRelative(null,null,icon,null);compoundDrawablePadding=6.dp
   }
  }
 }
 fun option(label:String,selected:Boolean=false,trailingIcon:String?=null,action:()->Unit){
  content.addView(row(label,selected,trailingIcon,action),LinearLayout.LayoutParams(-1,-2).apply{bottomMargin=3.dp})
 }
 fun link(symbol:String,label:String,value:String,action:()->Unit){
  content.addView(View(context).apply{setBackgroundColor(0x2bffffff)},LinearLayout.LayoutParams(-1,1.dp))
  val line=LinearLayout(context).apply{
   gravity=Gravity.CENTER_VERTICAL;isFocusable=true;background=PrimioStyle.bare(context);setOnClickListener{action()}
   minimumHeight=48.dp
   contentDescription=listOf(label,value).filter{it.isNotBlank()}.joinToString(", ")
   setPadding(6.dp,6.dp,6.dp,6.dp)
  }
  line.addView(ImageView(context).apply{setImageDrawable(PrimioIconDrawable(context,symbol))},LinearLayout.LayoutParams(18.dp,18.dp))
  line.addView(PrimioStyle.text(context,label,14f),LinearLayout.LayoutParams(0,-2,1f).apply{leftMargin=10.dp})
  line.addView(PrimioStyle.text(context,value,14f).apply{setTextColor(0xffcccccc.toInt())})
  line.addView(ImageView(context).apply{setImageDrawable(PrimioIconDrawable(context,"next"))},LinearLayout.LayoutParams(16.dp,16.dp).apply{leftMargin=10.dp})
  content.addView(line,LinearLayout.LayoutParams(-1,-2))
 }
 override fun onStop(){if(docked)player?.panelBlur(false);super.onStop()}
 override fun onStart(){
  super.onStart()
  val manager=context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
  val metrics=context.resources.displayMetrics
  val bounds=if(android.os.Build.VERSION.SDK_INT>=30){
   val windowMetrics=manager.currentWindowMetrics
   val insets=windowMetrics.windowInsets.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
   Rect(windowMetrics.bounds).apply{left+=insets.left;top+=insets.top;right-=insets.right;bottom-=insets.bottom}
  }else Rect(0,0,metrics.widthPixels,metrics.heightPixels)
  val height=(if(docked)metrics.heightPixels else bounds.height()-32.dp).coerceAtLeast(120.dp)
  val width=if(docked)min((metrics.widthPixels*.62f).toInt().coerceIn(450.dp,620.dp),metrics.widthPixels) else min(bounds.width()-32.dp,if(lateral)380.dp else 800.dp).coerceAtLeast(160.dp)
  content.measure(View.MeasureSpec.makeMeasureSpec(width,View.MeasureSpec.EXACTLY),View.MeasureSpec.makeMeasureSpec(0,View.MeasureSpec.UNSPECIFIED))
  window?.decorView?.setPadding(0,0,0,0)
  window?.setGravity(if(lateral)Gravity.END or Gravity.CENTER_VERTICAL else Gravity.CENTER)
  window?.attributes=window?.attributes?.apply{x=if(lateral&&!docked)16.dp else 0;y=0}
  if(docked){
   window?.decorView?.systemUiVisibility=player!!.window.decorView.systemUiVisibility
   player?.panelBlur(true)
  }
  window?.setLayout(width,if(lateral)height else min(height,content.measuredHeight+80.dp))
  window?.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);window?.setDimAmount(if(docked)0.06f else .48f)
 }

}

class PrimioIconDrawable(context:Context,private val symbol:String):Drawable() {
 private val size=PrimioStyle.dp(context,24)
 private val paint=Paint(Paint.ANTI_ALIAS_FLAG).apply{color=PrimioStyle.palette(context).text;style=Paint.Style.STROKE;strokeCap=Paint.Cap.ROUND;strokeJoin=Paint.Join.ROUND;strokeWidth=1.8f}
 override fun draw(canvas:Canvas){val saved=canvas.save();canvas.translate(bounds.left.toFloat(),bounds.top.toFloat());canvas.scale(bounds.width()/24f,bounds.height()/24f);(PrimioIcons.paths[symbol]?:emptyList()).forEach{canvas.drawPath(it,paint)};canvas.restoreToCount(saved)}
 override fun getIntrinsicWidth()=size
 override fun getIntrinsicHeight()=size
 override fun setAlpha(alpha:Int){paint.alpha=alpha;invalidateSelf()}
 override fun setColorFilter(filter:ColorFilter?){paint.colorFilter=filter;invalidateSelf()}
 @Deprecated("Deprecated in Java") override fun getOpacity()=PixelFormat.TRANSLUCENT
}

class PrimioLevelIndicator(context:Context,private val kind:String,private val label:String):LinearLayout(context) {
 private var fraction=0f
 private val dp={n:Int->PrimioStyle.dp(context,n)}
 private val icon=ImageView(context).apply{setImageDrawable(PrimioIconDrawable(context,kind));importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_NO}
 private val percentage=PrimioStyle.text(context,"",12f).apply{gravity=Gravity.CENTER;importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_NO}
 private val meter=object:View(context){
  private val paint=Paint(Paint.ANTI_ALIAS_FLAG)
  override fun onDraw(canvas:Canvas){
   val palette=PrimioStyle.palette(context);val radius=width/2f
   paint.color=palette.muted;paint.alpha=60;canvas.drawRoundRect(0f,0f,width.toFloat(),height.toFloat(),radius,radius,paint)
   paint.color=palette.accent;paint.alpha=255
   if(fraction>0f)canvas.drawRoundRect(0f,height*(1-fraction),width.toFloat(),height.toFloat(),radius,radius,paint)
  }
 }
 init{
  orientation=VERTICAL;gravity=Gravity.CENTER_HORIZONTAL;setPadding(dp(4),dp(16),dp(4),dp(14))
  background=GradientDrawable().apply{
   cornerRadius=dp(27).toFloat();setColor(0xcb101113.toInt());setStroke(dp(1),0x3dffffff)
  }
  visibility=View.GONE
  addView(icon,LayoutParams(dp(22),dp(22)))
  addView(meter,LayoutParams(dp(6),0,1f).apply{topMargin=dp(12);bottomMargin=dp(12)})
  addView(percentage,LayoutParams(-1,dp(18)))
 }
 fun showLevel(value:Float){fraction=value.coerceIn(0f,1f);val percent=(fraction*100).roundToInt();percentage.text="$percent%";contentDescription="$label $percent%";icon.setImageDrawable(PrimioIconDrawable(context,if(kind=="volume"&&fraction==0f)"mute" else kind));meter.invalidate();visibility=View.VISIBLE}
 override fun onInitializeAccessibilityNodeInfo(info:AccessibilityNodeInfo){super.onInitializeAccessibilityNodeInfo(info);info.className="android.widget.ProgressBar";info.rangeInfo=AccessibilityNodeInfo.RangeInfo.obtain(AccessibilityNodeInfo.RangeInfo.RANGE_TYPE_FLOAT,0f,1f,fraction)}
}

class PrimioEpisodeProgress(context:Context):View(context) {
 var fraction=0f;set(value){field=value.coerceIn(0f,1f);contentDescription=PrimioI18n.text(context,"Progression du visionnage")+" · "+(field*100).toInt()+"%";invalidate()}
 private val paint=Paint(Paint.ANTI_ALIAS_FLAG)
 init{importantForAccessibility=IMPORTANT_FOR_ACCESSIBILITY_YES}
 override fun onDraw(canvas:Canvas){
  if(fraction<=0f)return
  paint.color=0x70ffffff
  canvas.drawRoundRect(0f,0f,width.toFloat(),height.toFloat(),height/2f,height/2f,paint)
  paint.color=PrimioStyle.palette(context).accent
  canvas.drawRoundRect(0f,0f,width*fraction,height.toFloat(),height/2f,height/2f,paint)
 }
}

class PrimioTimeline(context:Context):View(context) {
 var segments:List<Pair<Float,Float>> = emptyList()
  set(value){
   if(field==value)return
   field=value
   cuts=value.flatMap{listOf(it.first,it.second)}.distinct().sorted()
   invalidate()
  }
 private var cuts=emptyList<Float>()
 var previewFraction:Float?=null
  set(value){field=value?.coerceIn(0f,1f);invalidate()}
 var fraction=0f;set(v){field=v.coerceIn(0f,1f);invalidate()}
 var buffered=0f;set(v){field=v.coerceIn(0f,1f);invalidate()}
 var onSeek:(Float,Boolean)->Unit={_,_->}
 var onSeekCancelled:()->Unit={}
 // Holding a remote key previews the destination. Only key-up seeks the decoder.
 var stepFraction:(Boolean)->Float={0.02f}
 private var remoteKey=KeyEvent.KEYCODE_UNKNOWN
 private var lastStep=0L
 private var dragging=false
 private val paint=Paint(Paint.ANTI_ALIAS_FLAG)
 private val density=resources.displayMetrics.density
 init{isFocusable=true;isClickable=true;contentDescription=PrimioI18n.text(context,"Position de lecture");importantForAccessibility=IMPORTANT_FOR_ACCESSIBILITY_YES}
 override fun onDraw(canvas:Canvas){
  if(PrimioStyle.palette(context).neumorphic){drawRelief(canvas);return}
  val left=14*density;val right=width-left;val y=height/2f
  val half=(if(previewFraction!=null||isFocused)3f else 1.75f)*density
  val x=left+(right-left)*fraction
  val target=left+(right-left)*(previewFraction?:fraction)
  val accent=PrimioStyle.palette(context).accent
  paint.style=Paint.Style.FILL
  var start=left
  fun segment(end:Float){
   fun strip(from:Float,to:Float,color:Int){
    val a=max(start,from);val b=min(end,to)
    if(b<=a)return
    paint.color=color
    canvas.drawRoundRect(a,y-half,b,y+half,half,half,paint)
   }
   strip(start,end,0x44ffffff)
   strip(start,left+(right-left)*buffered,0x55ffffff)
   strip(start,x,accent)
   if(previewFraction!=null)strip(min(x,target),max(x,target),0xffffe9ab.toInt())
  }
  for(cut in cuts){
   val at=left+(right-left)*cut
   if(at-start>5*density&&right-at>5*density){
    segment(at-1.5f*density)
    start=at+1.5f*density
   }
  }
  segment(right)
  paint.color=if(previewFraction==null)Color.WHITE else accent
  if(isFocused && previewFraction==null)canvas.drawCircle(x,y,7*density,paint)
  val marker=(if(dragging||isFocused)2.5f else 2f)*density
  canvas.drawRoundRect(x-marker,y-7*density,x+marker,y+7*density,marker,marker,paint)
  if(previewFraction!=null){
   canvas.drawRoundRect(target-2*density,y-19*density,target+2*density,y+10*density,density,density,paint)
   paint.color=0x9affffff.toInt()
   for(i in -10..10)if(i!=0){
    val tick=target+i*7*density
    canvas.drawRect(tick,y-(if(i%5==0)16 else 12)*density,tick+density,y-8*density,paint)
   }
  }
 }
 private fun drawRelief(canvas:Canvas){
  val palette=PrimioStyle.palette(context);val left=14*density;val right=width-left;val y=height/2f;val half=4*density;val x=left+(right-left)*fraction
  paint.style=Paint.Style.FILL
  paint.shader=LinearGradient(0f,y-half,0f,y+half,intArrayOf(palette.shadow,palette.surface,palette.highlight),null,Shader.TileMode.CLAMP)
  canvas.drawRoundRect(RectF(left,y-half,right,y+half),half,half,paint);paint.shader=null
  paint.color=palette.muted;paint.alpha=65;canvas.drawRoundRect(RectF(left,y-half,left+(right-left)*buffered,y+half),half,half,paint);paint.alpha=255
  paint.color=palette.accent;canvas.drawRoundRect(RectF(left,y-half,x,y+half),half,half,paint)
  paint.alpha=130;segments.forEach{(start,end)->canvas.drawRoundRect(RectF(left+(right-left)*start,y-half,left+(right-left)*end,y+half),half,half,paint)};paint.alpha=255
  val thumb=(if(dragging)10 else 8)*density
  paint.color=palette.shadow;canvas.drawCircle(x+2*density,y+2*density,thumb+2*density,paint)
  paint.color=palette.text;canvas.drawCircle(x,y,thumb,paint)
  paint.style=Paint.Style.STROKE;paint.strokeWidth=2*density;paint.color=palette.surface;canvas.drawCircle(x,y,thumb,paint);paint.style=Paint.Style.FILL
 }
 fun cancelDrag(){
  remoteKey=KeyEvent.KEYCODE_UNKNOWN
  if(!dragging)return
  dragging=false
  parent?.requestDisallowInterceptTouchEvent(false)
  previewFraction=null
  onSeekCancelled()
  invalidate()
 }
 override fun onTouchEvent(e:MotionEvent):Boolean {
  when(e.actionMasked){
   MotionEvent.ACTION_DOWN->{parent.requestDisallowInterceptTouchEvent(true);dragging=true}
   MotionEvent.ACTION_CANCEL,MotionEvent.ACTION_POINTER_DOWN->{cancelDrag();return true}
  }
  if(!dragging)return true
  val target=((e.x-14*density)/(width-28*density).coerceAtLeast(1f)).coerceIn(0f,1f)
  previewFraction=target
  val done=e.actionMasked==MotionEvent.ACTION_UP
  if(done){dragging=false;parent?.requestDisallowInterceptTouchEvent(false);performClick()}
  if(done){fraction=target;previewFraction=null}
  onSeek(target,done);return true
 }
 override fun performClick():Boolean{super.performClick();return true}
 override fun onKeyDown(keyCode:Int,event:KeyEvent):Boolean {
  if(keyCode!=KeyEvent.KEYCODE_DPAD_LEFT && keyCode!=KeyEvent.KEYCODE_DPAD_RIGHT) return super.onKeyDown(keyCode,event)
  if(dragging && remoteKey==KeyEvent.KEYCODE_UNKNOWN)return true
  if(event.repeatCount>0 && event.eventTime-lastStep<100L)return true
  val forward=keyCode==KeyEvent.KEYCODE_DPAD_RIGHT
  val step=stepFraction(forward)
  if(step<=0f || !step.isFinite())return true
  val speed=when { event.repeatCount>=36->6; event.repeatCount>=12->3; else->1 }
  remoteKey=keyCode
  lastStep=event.eventTime
  dragging=true
  val target=((previewFraction?:fraction)+(if(forward)step else -step)*speed).coerceIn(0f,1f)
  previewFraction=target
  onSeek(target,false)
  return true
 }
 override fun onKeyUp(keyCode:Int,event:KeyEvent):Boolean {
  if(remoteKey==KeyEvent.KEYCODE_UNKNOWN || keyCode!=remoteKey)return super.onKeyUp(keyCode,event)
  if(event.isCanceled){cancelDrag();return true}
  remoteKey=KeyEvent.KEYCODE_UNKNOWN
  dragging=false
  fraction=previewFraction?:fraction
  previewFraction=null
  onSeek(fraction,true)
  return true
 }
 override fun onFocusChanged(gainFocus:Boolean,direction:Int,previouslyFocusedRect:Rect?){
  super.onFocusChanged(gainFocus,direction,previouslyFocusedRect)
  if(!gainFocus && remoteKey!=KeyEvent.KEYCODE_UNKNOWN)cancelDrag()
  invalidate()
 }
 override fun onInitializeAccessibilityNodeInfo(info:AccessibilityNodeInfo){super.onInitializeAccessibilityNodeInfo(info);info.className="android.widget.SeekBar";info.rangeInfo=AccessibilityNodeInfo.RangeInfo.obtain(AccessibilityNodeInfo.RangeInfo.RANGE_TYPE_FLOAT,0f,1f,fraction);info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD);info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD)}
 override fun performAccessibilityAction(action:Int,args:Bundle?):Boolean {if(action==AccessibilityNodeInfo.ACTION_SCROLL_FORWARD||action==AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD){fraction+=(if(action==AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)stepFraction(true) else -stepFraction(false));onSeek(fraction,true);return true};return super.performAccessibilityAction(action,args)}
}

class PrimioIconButton(context:Context,symbol:String,description:String,action:()->Unit):View(context) {
 private companion object {
  val playPath=Path().apply{moveTo(-7f,-12f);lineTo(12f,0f);lineTo(-7f,12f);close()}
 }
 var unread=false;set(value){if(field!=value){field=value;invalidate()}}
 var symbol=symbol;set(value){if(field!=value){field=value;invalidate()}}
 private val paint=Paint(Paint.ANTI_ALIAS_FLAG).apply{color=PrimioStyle.palette(context).text;strokeCap=Paint.Cap.ROUND;strokeJoin=Paint.Join.ROUND;strokeWidth=1.8f}
 init{contentDescription=description;isClickable=true;isFocusable=true;background=if(PrimioStyle.palette(context).neumorphic)PrimioStyle.focusGlass(context,99) else PrimioStyle.bare(context);minimumHeight=PrimioStyle.dp(context,48);minimumWidth=PrimioStyle.dp(context,48);setOnClickListener{action()}}
 override fun onDraw(canvas:Canvas){
  super.onDraw(canvas)
  val theme=PrimioStyle.palette(context)
  if(!theme.neumorphic && (symbol=="play" || symbol=="pause")){
   val r=min(width,height)/2f
   paint.style=Paint.Style.FILL
   paint.color=theme.accent
   canvas.drawCircle(width/2f,height/2f,r-PrimioStyle.dp(context,if(isFocused)4 else 0),paint)
   paint.color=if(androidx.core.graphics.ColorUtils.calculateLuminance(theme.accent)>.179)0xff131310.toInt() else Color.WHITE
   canvas.save()
   canvas.translate(width/2f,height/2f)
   canvas.scale(r/32f,r/32f)
   if(symbol=="play")canvas.drawPath(playPath,paint)
   else {canvas.drawRoundRect(-9f,-10f,-3f,10f,1f,1f,paint);canvas.drawRoundRect(3f,-10f,9f,10f,1f,1f,paint)}
   canvas.restore()
   return
  }
  paint.color=if(symbol=="send"&&androidx.core.graphics.ColorUtils.calculateLuminance(theme.accent)>.179)0xff131310.toInt() else if(isSelected)theme.accent else theme.text
  val jump=symbol=="rewind10"||symbol=="forward10"
  val size=PrimioStyle.dp(context,when{symbol=="collapse"->18;jump->30;symbol=="play"||symbol=="pause"->36;else->24}).toFloat();val saved=canvas.save();canvas.translate((width-size)/2,(height-size)/2);canvas.scale(size/24,size/24);paint.style=Paint.Style.STROKE
  (PrimioIcons.paths[if(symbol=="collapse")"chevron" else symbol]?:PrimioIcons.paths.getValue("pause")).forEach{canvas.drawPath(it,paint)};canvas.restoreToCount(saved)
  if(jump){
   paint.style=Paint.Style.FILL;paint.textSize=PrimioStyle.dp(context,9).toFloat()
   paint.textAlign=Paint.Align.CENTER;paint.typeface=PrimioStyle.body(context)
   canvas.drawText("10",width/2f,height/2f-(paint.ascent()+paint.descent())/2,paint)
  }
  if(unread){paint.style=Paint.Style.FILL;paint.color=theme.accent;canvas.drawCircle(width*.72f,height*.28f,PrimioStyle.dp(context,5).toFloat(),paint)}
 }
 override fun onInitializeAccessibilityNodeInfo(info:AccessibilityNodeInfo){super.onInitializeAccessibilityNodeInfo(info);info.className="android.widget.Button"}
}

/** Shared countdown and action. The segment clock drives the ring even after a seek. */
class PrimioShortcut(context:Context,label:String,private val countdown:Boolean=false,action:()->Unit):
 androidx.appcompat.widget.AppCompatTextView(ContextThemeWrapper(context,R.style.Theme_primio)) {
 private fun dp(value:Int)=PrimioStyle.dp(context,value)
 private val density=resources.displayMetrics.density
 private val accent=PrimioStyle.palette(context).accent
 private val dial=Paint(Paint.ANTI_ALIAS_FLAG).apply{
  textAlign=Paint.Align.CENTER
  textSize=16*density
  typeface=Typeface.create(PrimioStyle.body(context),Typeface.BOLD)
  strokeWidth=2*density
  strokeCap=Paint.Cap.ROUND
 }
 private val symbol=PrimioIconDrawable(context,if(countdown)"close" else "skip").apply {
  colorFilter=PorterDuffColorFilter(if(countdown)Color.WHITE else 0xff131310.toInt(),PorterDuff.Mode.SRC_IN)
 }
 private var seconds=0
 var fraction=0f
  set(value){val next=value.coerceIn(0f,1f);if(next!=field){field=next;invalidate()}}
 fun showCountdown(caption:String,elapsed:Float){
  val remaining=ceil(3f-elapsed).toInt().coerceIn(1,3)
  if(remaining!=seconds || text.toString()!=caption){
   seconds=remaining
   text=caption
   contentDescription=caption+", "+PrimioI18n.text(context,"Annuler le compte à rebours ({n} secondes)",mapOf("n" to remaining))
   invalidate()
  }
  fraction=1-elapsed/3f
 }
 init {
  text=label
  gravity=Gravity.START or Gravity.CENTER_VERTICAL
  typeface=Typeface.create(PrimioStyle.body(context),Typeface.BOLD)
  setTextColor(Color.WHITE)
  setSingleLine()
  ellipsize=android.text.TextUtils.TruncateAt.END
  textSize=14f
  setPaddingRelative(dp(51),0,dp(if(countdown)44 else 20),0)
  fun plate(active:Boolean)=GradientDrawable().apply {
   cornerRadius=dp(24).toFloat()
   setColor(if(active)0xeb262628.toInt() else 0xce0d0e10.toInt())
   setStroke(dp(1),if(active)accent else 0x33ffffff)
  }
  background=android.graphics.drawable.StateListDrawable().apply{
   addState(intArrayOf(android.R.attr.state_pressed),plate(true))
   addState(intArrayOf(android.R.attr.state_focused),plate(true))
   addState(intArrayOf(),plate(false))
  }
  isFocusable=true
  setOnClickListener{action()}
 }
 override fun onMeasure(widthMeasureSpec:Int,heightMeasureSpec:Int){
  // Leave the central transport buttons reachable on short landscape screens.
  val space=MeasureSpec.getSize(widthMeasureSpec)
  val limit=(space/2-dp(130)).coerceIn(dp(120),dp(300))
  super.onMeasure(MeasureSpec.makeMeasureSpec(min(space,limit),MeasureSpec.AT_MOST),heightMeasureSpec)
 }
 override fun onDraw(canvas:Canvas){
  super.onDraw(canvas)
  val rtl=layoutDirection==View.LAYOUT_DIRECTION_RTL
  val x=if(rtl)width-25*density else 25*density
  val y=height/2f
  val r=17*density
  dial.style=Paint.Style.STROKE
  if(countdown){
   dial.color=0x2affffff
   canvas.drawCircle(x,y,r,dial)
  }
  dial.color=accent
  if(fraction>0f)canvas.drawArc(x-r,y-r,x+r,y+r,-90f,360f*fraction,false,dial)
  dial.style=Paint.Style.FILL
  if(countdown)canvas.drawText(seconds.toString(),x,y-(dial.ascent()+dial.descent())/2,dial)
  else canvas.drawCircle(x,y,14*density,dial)
  val iconX=if(!countdown)x else if(rtl)23*density else width-23*density
  val half=8.5f*density
  symbol.setBounds((iconX-half).roundToInt(),(y-half).roundToInt(),(iconX+half).roundToInt(),(y+half).roundToInt())
  symbol.draw(canvas)
 }
 override fun onInitializeAccessibilityNodeInfo(info:AccessibilityNodeInfo){super.onInitializeAccessibilityNodeInfo(info);info.className="android.widget.Button"}
}
