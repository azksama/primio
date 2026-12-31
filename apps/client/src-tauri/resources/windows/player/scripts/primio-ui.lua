local mp = require 'mp'
local assdraw = require 'mp.assdraw'
local utils = require 'mp.utils'
local icons = dofile(mp.find_config_file('primio-icons.lua'))
local config = {}
local file = io.open(os.getenv('PRIMIO_PLAYER_CONFIG') or '', 'r')
if file then config = utils.parse_json(file:read('*a')) or {}; file:close() end
local supply_segments=dofile(mp.find_config_file('primio-chapters.lua'))(config)
mp.register_script_message('primio-segments',function(raw)
    local segments=utils.parse_json(raw)
    if type(segments)=='table' then supply_segments(segments) end
end)
if tonumber(config.stopAt) and config.stopAt>0 then
    mp.add_periodic_timer(1,function() if os.time()*1000>=config.stopAt then mp.commandv('quit') end end)
end
local theme=config.theme or {}
local neo=theme.material=='neumorphic'
local function theme_color(key,fallback)
    local value=theme[key]
    if type(value)~='string' or not value:match('^#%x%x%x%x%x%x$') then return fallback end
    return value:sub(6,7)..value:sub(4,5)..value:sub(2,3)
end
local surface=theme_color('surface','1F1914')
local highlight=theme_color('shadowLight','453D38')
local shadow=theme_color('shadowDark','201C19')
local foreground=neo and theme_color('text','E8F0F3') or 'FAF9F7'
local accent=theme_color('accent','58CEFF')
local fr = (config.locale or ''):sub(1, 2) == 'fr'
local translations = {}
local language_file = io.open(mp.find_config_file('locales/' .. (config.locale or 'en') .. '.json') or '', 'r')
if language_file then translations = utils.parse_json(language_file:read('*a')) or {}; language_file:close() end
local function tr(en, french) return fr and french or translations[french] or en end
local overlay = mp.create_osd_overlay('ass-events')
-- Native window dragging otherwise consumes MBTN_LEFT as soon as the seek pointer moves.
mp.set_property_native('input-builtin-dragging',false)
overlay.z = 1000
local width, height, scale = 1280, 720, 1
local dismissed
local controls_shader=mp.find_config_file('shaders/primio-controls.glsl')
local panel_shader=mp.find_config_file('shaders/primio-panel.glsl')
local blur_active
local function blur_controls(active,side)
    local shader=active and (side and panel_shader or controls_shader) or nil
    if shader==blur_active then return end
    local shaders=mp.get_property_native('glsl-shaders',{})
    local updated={}
    for _,file in ipairs(shaders)do if file~=controls_shader and file~=panel_shader then updated[#updated+1]=file end end
    if shader then updated[#updated+1]=shader end
    mp.set_property_native('glsl-shaders',updated)
    if shader and not blur_active then
        local pos=mp.get_property_number('sub-pos',100)
        if pos==100 then mp.set_property_number('sub-pos',79)end
    elseif not shader and blur_active and mp.get_property_number('sub-pos')==79 then
        mp.set_property_number('sub-pos',100)
    end
    blur_active=shader
end
local hits, panel, scroll, last_move, loaded, logo_visible = {}, nil, 0, mp.get_time(), false, false
local supply={at=0,previous=0,drops=0,until_time=0,last_notice=-60,risk=false}
local preview_visible=false
local press,scrub=nil,nil
local preview_target=0
local next_offer=false
local countdown_key,countdown_elapsed="",0
local skipped_segments={}
local cancelled_segments,cancelled_next={},false
local scroll_to_current=false
local episode_images={}
local image_request=''
for i,ep in ipairs(config.episodes or {})do ep.imageIndex=i-1 end
local seek_feedback,seek_feedback_at=0,0
local double_up=false
local render -- shared by the double-click handler and the periodic redraw
local artwork_clipping=false
local artwork_holes={}
local rendered_images={}
local rendered_count=0
-- mpv bitmap overlays can cover ASS text. Bake the small progress track into
-- the displayed thumbnail, updating only when its filled pixel count changes.
local function episode_image(path,w,h,fraction,radius)
    local inset=math.max(1,math.floor(w*6/128));local track_w=w-inset*2
    local played=math.floor(track_w*math.max(0,math.min(1,fraction)))
    local cached=rendered_images[path]
    if not cached then
        local file=io.open(path,'rb');if not file then return path end
        local bytes=file:read('*a');file:close();if #bytes~=w*h*4 then return path end
        if rendered_count>=24 then rendered_images={};rendered_count=0 end
        cached={bytes=bytes,played=-1,path=path..'.view.bgra'};rendered_images[path]=cached;rendered_count=rendered_count+1
    end
    if cached.played~=played then
        local fill=string.char(tonumber(accent:sub(1,2),16),tonumber(accent:sub(3,4),16),tonumber(accent:sub(5,6),16),255)
        local thickness=math.max(2,math.floor(4*scale+.5))
        local top=h-math.floor(14*scale)
        local rows={}
        for y=0,h-1 do
            local offset=y*w*4
            local row=cached.bytes:sub(offset+1,offset+w*4)
            if played>0 and y>=top and y<top+thickness then
                local r=thickness/2
                local dy=y-top+.5-r
                local cap=math.floor(r-math.sqrt(r*r-dy*dy)+.5)
                local left=inset+cap
                local right=w-inset-cap
                local amount=math.max(0,math.min(right-left,played-2*cap))
                local pixels=fill:rep(amount)..string.char(90,90,90,200):rep(right-left-amount)
                row=row:sub(1,left*4)..pixels..row:sub(right*4+1)
            end
            -- Bitmap overlays may sit above all ASS drawings on Windows.
            local dy=radius-math.min(y,h-1-y)-.5
            if dy>0 then
                local cut=math.floor(radius-math.sqrt(radius*radius-dy*dy)+.5)
                local clear=string.rep('\0',cut*4)
                row=clear..row:sub(cut*4+1,(w-cut)*4)..clear
            end
            rows[#rows+1]=row
        end
        local file=io.open(cached.path,'wb');if not file then return path end
        file:write(table.concat(rows));file:close();cached.played=played
    end
    return cached.path
end
local season, forced = nil, config.forceSubtitleStyle == true
local levels={}
local function escape(s) return tostring(s or ''):gsub('\\','\\e'):gsub('{','\\{'):gsub('}','\\}'):gsub('[\r\n]+',' ') end
local function shorten(s, n)
    local chars = {}; for c in tostring(s or ''):gmatch('[%z\1-\127\194-\244][\128-\191]*') do chars[#chars+1] = c end
    if #chars <= n then return table.concat(chars) end
    return table.concat(chars, '', 1, math.max(1,n-1)) .. '…'
end
local function time(seconds)
    seconds=math.floor(math.max(0,seconds or 0)); local h=math.floor(seconds/3600)
    return h>0 and string.format('%d:%02d:%02d',h,math.floor(seconds/60)%60,seconds%60) or string.format('%02d:%02d',math.floor(seconds/60),seconds%60)
end
local function rect(a,x,y,w,h,r,color,alpha,border,blur)
    a:new_event(); a:append(string.format('{\\an7\\pos(0,0)\\bord%s\\shad0\\blur%s\\1c&H%s&\\3c&H888B80&\\alpha&H%s&}',border or 0,blur or 0,color or '30332D',alpha or '20'))
    if artwork_clipping then a:append('{PRIMIO_ARTWORK_CLIP}')end
    a:draw_start(); a:round_rect_cw(x,y,x+w,y+h,r,r); a:draw_stop()
end
local muted=neo and theme_color('muted','BCB1AA') or 'C7BEB4'
local pointer_x,pointer_y=-1,-1
local function hover(x,y,w,h)
    return pointer_x>=x and pointer_x<=x+w and pointer_y>=y and pointer_y<=y+h
end
-- Animate paint only. Hit rectangles never move and are evaluated immediately.
local fades,frame_time={},0
local function fade(x,y,w,h,enabled)
    local key=table.concat({panel or '',x,y,w,h},':')
    local state=fades[key]
    local over=enabled~=false and hover(x,y,w,h)
    if not state and not over then return 0 end
    state=state or {value=0,at=frame_time-.016}
    local step=config.reduceMotion and 1 or (frame_time-state.at)/.15
    state.at=frame_time
    state.value=math.min(1,math.max(0,state.value+(over and step or -step)))
    fades[key]=state
    return state.value*state.value*(3-2*state.value)
end
local function blend(from,to,t)
    local function mix(a,b)
        return string.format('%02X',math.floor(tonumber(a,16)*(1-t)+tonumber(b,16)*t+.5))
    end
    if #from==2 then return mix(from,to)end
    return mix(from:sub(1,2),to:sub(1,2))..mix(from:sub(3,4),to:sub(3,4))..mix(from:sub(5),to:sub(5))
end
-- libass rasterizes the glyphs at output resolution. Do not blur the glyph
-- mask or scale a drop shadow with the video. Contrast comes from the scrim.
local function label(a,x,y,s,size,align,color,font,bold)
    local function snap(value) return math.floor(value*scale+.5)/scale end
    a:new_event();a:append(string.format('{\\an%d\\pos(%.2f,%.2f)\\q2\\fn%s\\fs%d\\b%d\\bord0\\shad0\\blur0\\1c&H%s&}%s',
        align or 4,snap(x),snap(y),font or 'DM Sans 9pt 14pt Medium',size or 18,bold and 700 or 500,color or foreground,escape(s)))
end
-- Only soften the remote edge of each backing plate, never the text or icons.
local function scrim(a,top,depth,opacity)
    local sigma=depth*.22
    local offset=depth*(top and .4 or .57)
    local inset=sigma*3
    rect(a,-inset,top and -inset or height-offset,width+2*inset,offset+inset,0,
        '000000',string.format('%02X',255-math.floor(255*opacity)),0,sigma)
end
local function relief(a,x,y,w,h,r,active)
    if active then
        rect(a,x,y,w,h,r,shadow,'00',0,1)
        rect(a,x+2,y+2,w-2,h-2,r,highlight,'00',0,1)
        rect(a,x+3,y+3,w-6,h-6,math.max(1,r-2),surface,'00',0,2)
    else
        rect(a,x+4,y+5,w,h,r,shadow,'20',0,5)
        rect(a,x-3,y-3,w,h,r,highlight,'70',0,5)
        rect(a,x,y,w,h,r,surface,'00')
        rect(a,x+2,y+2,w-4,h-4,math.max(1,r-2),highlight,'DE',0,1)
    end
end
local function glass(a,x,y,w,h,active)
    if neo then relief(a,x,y,w,h,math.min(18,h/2),active);return end
    local r=math.min(12,h/2)
    rect(a,x,y,w,h,r,blend('2B241D','3E352D',fade(x,y,w,h)),'0A')
    if active then rect(a,x,y,w,h,r,accent,'DD')end
end
local function icon(a,x,y,kind,ink,size)
    local base=(kind=='play' or kind=='pause') and 40 or 28
    local side=size or 24
    for _,path in ipairs(icons[kind] or icons.play) do
        a:new_event();a:append(string.format('{\\an7\\pos(%.2f,%.2f)\\fscx%.2f\\fscy%.2f\\1c&H%s&\\bord0\\shad0\\p1}%s{\\p0}',
            x-side/2,y-side/2,100*side/base,100*side/base,ink or foreground,path))
    end
end
local function button(a,x,y,w,h,text,action,active,trailing)
    if neo then glass(a,x,y,w,h,active)
    else rect(a,x,y,w,h,11,active and accent or 'FFFFFF',blend(active and 'CD' or 'EB','B8',fade(x,y,w,h)))end
    local size=17
    local limit=math.max(1,math.floor((w-(trailing and 48 or 12))/(size*.52)))
    label(a,trailing and x+15 or x+w/2,y+h/2,shorten(text,limit),size,trailing and 4 or 5,active and accent or nil,nil,active)
    if trailing then icon(a,x+w-23,y+h/2,trailing,foreground,18)end
    hits[#hits+1]={x=x,y=y,w=w,h=h,action=action}
end
local function icon_button(a,x,y,size,kind,action)
    local primary=kind=='pause' or kind=='play'
    local t=fade(x,y,size,size,true)
    local cx,cy=x+size/2,y+size/2
    if neo then relief(a,x,y,size,size,size/2,false)
    elseif primary then
        rect(a,x,y,size,size,size/2,accent,'00')
    elseif kind=='close' then
        rect(a,x,y,size,size,size/2,'171514','80')
    end
    if t>0 then rect(a,x,y,size,size,size/2,'FFFFFF',blend('FF',primary and 'C0' or 'CA',t))end
    if primary and not neo then
        if kind=='pause' then
            local unit=size/60
            for _,dx in ipairs({-9,3}) do rect(a,cx+dx*unit,cy-11*unit,6*unit,22*unit,1.8*unit,'101313','00') end
        else
            a:new_event();a:append(string.format('{\\an7\\pos(%.2f,%.2f)\\fscx%.1f\\fscy%.1f\\1c&H101313&\\bord0\\shad0\\p1}m 0 0 l 19 12 0 24 0 0{\\p0}',cx-size*.12,cy-size*.2,size/60*100,size/60*100))
        end
    else
        local jump=kind=='rewind10' or kind=='forward10'
        local side=jump and math.max(30,size*.59) or kind=='episodes' and 28 or size*.55
        icon(a,cx,cy,kind,blend(foreground,accent,t),kind=='close' and size*.46 or side)
        if jump then label(a,cx,cy,'10',11,5,blend(foreground,accent,t))end
    end
    hits[#hits+1]={x=x,y=y,w=size,h=size,action=action}
end
-- Keep text readable over bright footage without dimming the whole image.
-- Wrap on word boundaries where possible. Count full-width scripts separately
-- and never split an encoded character, even on a very narrow screen.
local function wrap(text,available,size,limit)
    available=available*1.1
    local lines,word,line={},'', ''
    local used,word_width=0,0
    local function flush()
        lines[#lines+1]=line
        line,used='',0
    end
    local function append()
        if word=='' then return end
        if used>0 and used+word_width+.25>available/size then flush()end
        if line~='' then line=line..' ';used=used+.25 end
        line=line..word;used=used+word_width;word,word_width='',0
    end
    for ch in tostring(text):gmatch('[%z\1-\127\194-\244][\128-\191]*')do
        if #lines>=limit then break end
        if ch:match('%s') then append()
        else
            local units=#ch>=3 and 1 or ch:match("[ilI.,'!:|]") and .27 or ch:match('[MWmw@]') and .8 or ch:match('%u') and .64 or .52
            if (word_width+units)*size>available then append();flush()end
            word=word..ch;word_width=word_width+units
        end
    end
    append()
    if line~='' then flush()end
    if #lines>limit then
        local last=lines[limit]
        local words=last:gsub('%s%S+$','')
        if words==last or #words<#last*.72 then
            words=last:gsub('[%z\1-\127\194-\244][\128-\191]*$','')
        end
        lines[limit]=words..'…'
    end
    return lines
end
local function title(a,x,y,text,available,maxsize,centered)
    local lines=wrap(text,available,maxsize,2)
    local count=math.min(2,#lines)
    if neo then relief(a,x-10,y-count*maxsize*.56-8,available+20,count*maxsize*1.12+16,10,true)end
    for i=1,count do label(a,x,y+(i-(count+1)/2)*maxsize*1.12,lines[i],maxsize,centered and 5 or 4,nil,nil,true)end
end
local function heading(a,x,available,full)
    local text=config.displayTitle or config.title or mp.get_property('media-title','Primio')
    if neo or available<135 then title(a,x,55,text,available,17,false);return end
    local caption=config.episodeLabel
    local size=full and 48 or 30
    text=string.upper(text)
    local main=wrap(text,available-18,size*.75,1)[1] or ''
    local detail=caption and caption~='' and wrap(caption,available-18,18,1)[1]
    rect(a,x,detail and 31 or 40,3,detail and 48 or 30,1.5,accent,'00')
    label(a,x+14,detail and 42 or 55,main,size,4,nil,'Barlow Condensed ExtraBold')
    if detail then label(a,x+14,72,detail,18,4,'EEE9E5')end
end
local function render_level(a,kind,value)
    local x=kind=='brightness' and 32 or width-86
    local y=height/2-96
    local fraction=math.max(0,math.min(1,value.fraction))
    rect(a,x-1,y-1,56,194,28,foreground,'DD')
    rect(a,x,y,54,192,27,'131110','28')
    icon(a,x+27,y+27,kind=='volume' and fraction==0 and 'mute' or kind,foreground,20)
    rect(a,x+24,y+51,6,100,3,foreground,'B8')
    if fraction>0 then rect(a,x+24,y+151-100*fraction,6,100*fraction,math.min(3,50*fraction),accent,'00')end
    label(a,x+27,y+169,tostring(math.floor(fraction*100+.5))..'%',14,5)
end
local function end_scrub(commit)
    if scrub then
        if commit then mp.commandv('seek',scrub.target,'absolute+exact')end
        mp.set_property_native('pause',scrub.paused);scrub=nil
    end
    mp.commandv('script-message-to','primio_preview','hide');preview_visible=false
    press=nil;last_move=mp.get_time()
end
-- Shared by the painter, hover preview, click and drag paths (virtual pixels).
local function track()
    local inset=math.min(width*.22,width>=970 and 120 or 92)
    return inset,height-128,math.max(1,width-2*inset)
end
local function track_target(x,duration)
    local left,_,w=track()
    return math.max(0,math.min(1,(x-left)/w))*math.max(0,duration-.001)
end
-- mpv draws BGRA overlays above ASS. Reserve the entire timestamp strip.
local preview_caption_top=68
local function timeline(a,pos,duration)
    local left,y,w=track()
    local function point(seconds)
        return left+w*math.max(0,math.min(1,seconds/math.max(.001,duration)))
    end
    local x=point(pos)
    local over=preview_visible or scrub or hover(left-6,y-16,w+12,32)
    local half=over and 4 or 2
    local target=preview_visible and point(preview_target) or x
    local cache=point(mp.get_property_number('demuxer-cache-time',0))
    if neo then
        relief(a,left,y-5,w,10,5,true)
        if x>left+1 then rect(a,left,y-3,x-left,6,3,accent,'00')end
        relief(a,x-9,y-9,18,18,9,false)
        rect(a,x-6,y-6,12,12,6,foreground,'00')
    else
        local stops={}
        for _,s in ipairs(config.skipSegments or {})do
            if s.start>=0 and s['end']>s.start and s['end']<=duration and
                ((s.episodeLength or 0)<=0 or math.abs(s.episodeLength-duration)<math.max(10,duration*.03)) then
                stops[#stops+1]=point(s.start)
                stops[#stops+1]=point(s['end'])
            end
        end
        table.sort(stops)
        local from=left
        local function segment(to)
            local function strip(l,r,color,alpha)
                l,r=math.max(l,from),math.min(r,to)
                if r>l then rect(a,l,y-half,r-l,half*2,math.min(half,(r-l)/2),color,alpha)end
            end
            strip(from,to,'FFFFFF','BC')
            strip(from,cache,'FFFFFF','9A')
            strip(from,x,accent,'00')
            if preview_visible then strip(math.min(x,target),math.max(x,target),'ABE9FF','00')end
        end
        for _,cut in ipairs(stops)do
            if cut-from>8 and left+w-cut>8 then segment(cut-2.5);from=cut+2.5 end
        end
        segment(left+w)
        rect(a,x-2,y-7,4,14,2,over and accent or foreground,'00')
    end
    hits[#hits+1]={x=left-6,y=y-16,w=w+12,h=32,timeline=true,action=function(mx)
        if duration>0 then mp.commandv('seek',track_target(mx,duration),'absolute+exact')end
    end}
    if preview_visible then
        local px=math.max(126,math.min(width-126,target))
        for k=-10,10 do
            local tick=k%5==0 and 8 or 4
            rect(a,px+k*10,y-8-tick,1,tick,0,'FFFFFF','69')
        end
        local delta=preview_target-pos
        rect(a,target-2,y-27,4,37,2,accent,'00')
        rect(a,px-120,y-preview_caption_top,240,38,5,'000000','36')
        label(a,px-108,y-49,time(preview_target),24,4)
        label(a,px+106,y-49,(delta<0 and '− ' or '+ ')..time(math.abs(delta)),17,6,accent)
    end
end
local function request_preview(target)
    if supply.risk then return end
    local left,y,w=track()
    local vx=left+w*target/math.max(.001,mp.get_property_number('duration',0))
    preview_target=target;preview_visible=true
    local top=(y-preview_caption_top-4)*scale-135
    if top<0 or width*scale<240 then
        mp.commandv('script-message-to','primio_preview','hide')
        return
    end
    mp.commandv('script-message-to','primio_preview','preview',target,
        math.max(0,math.min(width*scale-240,vx*scale-120)),top)
end
local function hide_episode_images()
    for id in pairs(episode_images)do mp.commandv('overlay-remove',id)end
    episode_images={}
end
local function open(name) panel=name;scroll=0;scroll_to_current=name=='episodes';if scroll_to_current then season=nil end;last_move=mp.get_time() end
-- Keep discovery in the native bridge. Lua can only select a row of the last result.
local cast={devices={},busy=false}
function cast.discover()
    if not config.canCast then return end
    open('cast')
    if cast.busy then return end
    cast.devices={};cast.error=false;cast.busy=true
    mp.set_property_native('user-data/primio/cast',{action='discover',seq=mp.get_time()})
end
function cast.choose(index)
    if cast.busy or not cast.devices[index] then return end
    cast.busy=true;cast.error=false;cast.loading=true
    cast.paused=mp.get_property_native('pause')
    mp.set_property_native('pause',true)
    mp.set_property_native('user-data/primio/cast',{action='load',index=index,seq=mp.get_time()})
end
mp.register_script_message('primio-cast-devices',function(raw)
    cast.devices=utils.parse_json(raw) or {};cast.busy=false
end)
mp.register_script_message('primio-cast-error',function()
    if not cast.loading then return end
    cast.busy=false;cast.error=true;cast.loading=false
    if not cast.paused then mp.set_property_native('pause',false) end
    open('cast')
end)
local function jump(forward)
    local pos=mp.get_property_number('time-pos',0)
    local duration=mp.get_property_number('duration',0)
    local amount=forward and (config.seekForward or 10) or -(config.seekBackward or 10)
    local target=math.max(0,duration>0 and math.min(duration,pos+amount) or pos+amount)
    local now=mp.get_time()
    seek_feedback=(now-seek_feedback_at<.7 and (seek_feedback>0)==forward and seek_feedback or 0)+(target-pos)
    seek_feedback_at=now;last_move=now
    -- Relative commands retain every click, even before time-pos acknowledges a previous seek.
    mp.commandv('seek',amount,'relative+exact')
end
mp.register_script_message('seek',function(direction)jump(direction=='forward')end)
local function hide_logo() if logo_visible then mp.commandv('overlay-remove',42);logo_visible=false end end
local function loading(a)
    rect(a,0,0,width,height,0,neo and theme_color('background','302B28') or '090B0C','00')
    local pulse=(math.sin(mp.get_time()*2.1)+1)/2
    local frame=math.floor(pulse*11)
    local path=(config.logoPath or '')..'/'..frame..'.bgra'
    local info=utils.file_info(path)
    if info and info.size==640*256*4 then
        mp.commandv('overlay-add',42,math.floor(width*scale/2-320),math.floor(height*scale/2-128),path,0,'bgra',640,256,2560)
        logo_visible=true
    else
        hide_logo();title(a,width*.2,height/2,config.title or 'Primio',width*.6,48)
    end
end
local function set_style(name,value)
    mp.set_property_native(name,value);forced=true;mp.set_property('sub-ass-override','force')
end
local lesson={id=0}
local cues={}
mp.observe_property('sid','native',function(_,id)
    cues={}
    if lesson.id>0 and (not tonumber(id) or id==lesson.id)then
        lesson.id=0;mp.set_property_number('user-data/primio/lesson-sid',0)
    end
end)
mp.observe_property('sub-text','string',function(_,line)
    local t=mp.get_property_number('sub-start')
    if t and line and line~='' then
        table.insert(cues,1,{start=t,text=line:gsub('%s+',' ')})
        cues[7]=nil
    end
end)
local function set_delay(value)
    mp.set_property_number('user-data/primio/manual-delay',mp.get_time())
    mp.set_property_number('sub-delay',math.max(-60,math.min(60,value)))
end
-- Build the catalogue once. Keep selection separate from the playing video and
-- send only visible thumbnails to the downloader, even for very long series.
local seasons,groups,activeSeason,activeIndex={},{},nil,1
local selected,seasonIndex,tabStart=1,1,1
for _,ep in ipairs(config.episodes or {})do
    local key=ep.season or 1
    if not groups[key] then groups[key]={};seasons[#seasons+1]=key end
    local list=groups[key];list[#list+1]=ep
    if ep.id==config.currentVideoId then activeSeason=key;activeIndex=#list end
end
table.sort(seasons)
local function choose_season(n)
    seasonIndex=math.max(1,math.min(#seasons,n))
    season=seasons[seasonIndex]
    selected=season==activeSeason and activeIndex or 1
    scroll=math.max(0,selected-3)
    tabStart=math.max(1,seasonIndex-1)
end
local function move_selection(delta)
    selected=math.max(1,math.min(#(groups[season] or {}),selected+delta))
    scroll=math.max(0,selected-3)
end
local function play_selection(party)
    local ep=(groups[season] or {})[selected]
    if not ep then return end
    if ep.id==config.currentVideoId then panel=nil;return end
    if not party or party.canChoose() then
        mp.commandv('script-message-to','primio','episode',ep.id)
    end
end
local panel_bounds,grab,previous_cursor
-- mpv on Windows only exposes cursor visibility. Draw an open/closed hand in
-- logical pixels and restore the user's cursor policy when leaving the rail.
local function hand(a)
    if not grab then
        if previous_cursor then mp.set_property('cursor-autohide',previous_cursor);previous_cursor=nil end
        return
    end
    if not previous_cursor then
        previous_cursor=mp.get_property('cursor-autohide','1000')
        mp.set_property('cursor-autohide','always')
    end
    a:new_event()
    a:append(string.format('{\\an7\\pos(%.1f,%.1f)\\1c&HFFFFFF&\\3c&H111111&\\bord1.4\\shad0\\p1}',pointer_x-12,pointer_y-12))
    if press and press.dragging then
        a:append('m 5 15 l 3 12 b 1 9 4 8 6 10 l 6 8 b 6 5 10 5 10 8 b 10 4 14 4 14 8 b 14 5 18 5 18 9 b 18 7 22 7 22 11 l 21 17 18 21 10 21 5 15')
    else
        a:append('m 6 14 l 2 11 b 0 11 0 13 2 15 l 9 22 18 22 21 16 23 7 b 23 4 20 4 19 7 l 18 11 18 4 b 18 1 15 1 15 4 l 14 10 14 2 b 14 -1 10 -1 10 2 l 10 10 9 4 b 9 1 5 2 5 5 l 6 14')
    end
    a:append('{\\p0}')
end
local function render_episodes(a,party)
    if scroll_to_current then
        choose_season(1)
        for i,k in ipairs(seasons)do if k==activeSeason then choose_season(i);break end end
        scroll_to_current=false
    end
    local list=groups[season] or {}
    local ep=list[selected]
    if not ep then panel=nil;return end
    local margin=math.min(50,width*.04)
    local tw=math.max(128,math.min(512/scale,math.floor(width*.21)))
    local th=math.floor(tw*.52)
    local gap=math.min(17,tw*.07)
    local stride=tw+gap
    local count=math.max(1,math.min(12,math.ceil((width-margin)/stride)))
    local ty=height-th-82
    local sy=ty-54
    panel_bounds={x=0,y=sy-26,w=width,h=height-sy+26}
    grab=hover(margin,ty,width-margin,th+48) or (press and press.dragging)
    local py=ty-128
    local visible_images,requests={},{}
    local iw,ih=math.max(1,math.min(512,math.floor(tw*scale+.5))),math.max(1,math.min(512,math.floor(th*scale+.5)))
    artwork_clipping=true;artwork_holes={}
    scrim(a,true,185,.86);scrim(a,false,height*.74,1)
    rect(a,-width,-height,width*1.52,height*3,0,'000000','68',0,math.min(width*.18,240))
    icon_button(a,margin-18,24,46,'back',function()panel=nil end)
    label(a,margin+42,47,wrap(config.displayTitle or config.title,width*.52,22,1)[1],22,4,nil,nil,true)
    if party and party.active() then party.roster(a,width-margin,46)end
    local available=math.max(170,math.min(width-2*margin,math.max(460,width*.47)))
    rect(a,margin,py-210,30,2,1,accent,'00')
    local meta=tr('Episode ','Épisode ')..string.format('%02d',ep.episode or selected)
    if (ep.duration or 0)>0 then meta=meta..'    ·    '..math.ceil(ep.duration/60)..' min' end
    label(a,margin+42,py-210,meta,17,4,accent)
    local name=ep.title or meta
    label(a,margin,py-154,wrap(string.upper(name),available,54,1)[1],54,4,nil,'Barlow Condensed ExtraBold')
    local synopsis=wrap(ep.description or '',available,19,2)
    for i=1,math.min(2,#synopsis) do label(a,margin,py-96+(i-1)*25,synopsis[i],19,4,'EEE9E5')end
    local current=ep.id==config.currentVideoId
    local can_play=current or not party or party.canChoose()
    local caption=current and tr('Resume','Reprendre') or party and party.active() and tr('Play together','Lire ensemble') or tr('Play','Regarder')
    local eye_x=margin
    if can_play then
        local play=function()play_selection(party)end
        icon_button(a,margin,py-24,48,'play',play)
        label(a,margin+61,py,caption,20,4,nil,nil,true)
        eye_x=margin+math.min(262,82+#caption*10)
        hits[#hits+1]={x=margin+48,y=py-24,w=eye_x-margin-48,h=48,action=play}
        rect(a,eye_x,py-10,1,20,0,foreground,'AB')
    end
    icon_button(a,eye_x+10,py-24,48,ep.watched and 'unseen' or 'eye',function()
        ep.watched=not ep.watched
        mp.commandv('script-message-to','primio','watched-state',ep.id)
        mp.set_property_native('user-data/primio/watched',{videoId=ep.id,watched=ep.watched,season=ep.season,episode=ep.episode})
    end)
    local tabs=math.max(1,math.min(4,math.floor((width-2*margin-105)/132)))
    local paged=#seasons>tabs
    tabStart=math.max(1,math.min(tabStart,#seasons-tabs+1))
    local tx=margin
    if paged then
        icon_button(a,tx-14,sy-20,40,'back',function()tabStart=math.max(1,tabStart-tabs)end)
        tx=tx+46
    end
    for i=tabStart,math.min(#seasons,tabStart+tabs-1) do
        local key=seasons[i]
        local active=key==season
        local caption=key==0 and tr('Specials','Hors-série') or tr('Season ','Saison ')..key
        label(a,tx,sy,caption,19,4,active and accent or blend(muted,foreground,fade(tx-8,sy-23,124,46)))
        if active then rect(a,tx,sy+23,87,3,1,accent,'00')end
        hits[#hits+1]={x=tx-8,y=sy-23,w=124,h=46,action=function()choose_season(i)end}
        tx=tx+132
    end
    if paged then icon_button(a,tx-10,sy-20,40,'right',function()tabStart=math.min(#seasons-tabs+1,tabStart+tabs)end)end
    if width>780 then
        local finished=0
        for _,item in ipairs(list)do if item.watched then finished=finished+1 end end
        label(a,width-margin,sy,finished..' / '..#list..' '..tr('watched','vus'),16,6,muted)
    end
    scroll=math.max(0,math.min(scroll,#list-math.max(1,count-1)))
    for i=1,count do
        local index=scroll+i
        local item=list[index]
        if not item then break end
        local ix=margin+(i-1)*stride
        local playing=item.id==config.currentVideoId
        local focused=index==selected
        local t=fade(ix,ty,tw,th+48,not (press and press.dragging))
        local loaded_image=false
        local duration=playing and mp.get_property_number('duration',0) or (item.duration or 0)
        local pos=playing and mp.get_property_number('time-pos',0) or (item.position or 0)
        local fraction=item.watched and 1 or duration>0 and pos/duration or 0
        -- Bitmap and inverse ASS clip share one inner radius in logical pixels.
        local radius=math.min(12,th/5)
        if focused or t>0 then
            local edge=focused and 2 or 1
            rect(a,ix-edge,ty-edge,tw+edge*2,th+edge*2,radius+edge,focused and accent or foreground,focused and '00' or blend('FF','57',t))
        end
        if config.episodeImagePath and ((item.thumbnail and item.thumbnail~='') or (item.fallbackThumbnail and item.fallbackThumbnail~='')) then
            local path=config.episodeImagePath..'/episode-'..item.imageIndex..'-'..iw..'-'..ih..'.bgra'
            local info=utils.file_info(path)
            if info and info.size==iw*ih*4 then
                local id=16+i
                local rendered=episode_image(path,iw,ih,fraction,math.floor(radius*scale+.5))
                local stamp=rendered..':'..ix..':'..ty..':'..math.floor(fraction*iw)
                if episode_images[id]~=stamp then
                    mp.commandv('overlay-add',id,math.floor(ix*scale),math.floor(ty*scale),rendered,0,'bgra',iw,ih,iw*4)
                end
                visible_images[id]=stamp;loaded_image=true
                local cut=assdraw.ass_new()
                cut:round_rect_cw(ix,ty,ix+tw,ty+th,radius,radius)
                artwork_holes[#artwork_holes+1]=cut.text
            else requests[#requests+1]=item.imageIndex end
        end
        if not loaded_image then
            rect(a,ix,ty,tw,th,radius,'281E17','00')
            icon(a,ix+tw/2,ty+th/2,'play',muted,26)
            if fraction>0 then rect(a,ix+12,ty+th-12,(tw-24)*math.min(1,fraction),3,1,item.watched and foreground or accent,'00')end
        end
        local title=string.format('%02d',item.episode or index)..'   '..(item.title or '')
        local suffix=playing and tr('Playing','En cours') or item.watched and '✓' or duration>0 and math.ceil(duration/60)..' min' or ''
        label(a,ix,ty+th+26,wrap(title,tw-(suffix=='' and 0 or 76),18,1)[1],18,4,focused and accent or nil)
        label(a,ix+tw,ty+th+26,suffix,14,6,playing and accent or muted)
        hits[#hits+1]={x=ix,y=ty,w=tw,h=th+48,drag=function(dx)
            local step=math.floor(-dx/stride+.5)
            if step==0 and math.abs(dx)>stride*.25 then step=dx<0 and 1 or -1 end
            local target=math.max(1,math.min(#list,press.selection+step))
            selected=target
            scroll=math.max(0,math.min(press.scroll+step,selected-1))
        end,action=function()
            if selected==index then play_selection(party)
            else selected=index;if i==count then scroll=scroll+1 end end
        end}
    end
    for id in pairs(episode_images)do if not visible_images[id]then mp.commandv('overlay-remove',id)end end
    episode_images=visible_images
    local request=utils.format_json({indices=requests,width=iw,height=ih})
    if #requests>0 and request~=image_request then image_request=request;mp.set_property_native('user-data/primio/episode-images',utils.parse_json(request))end
    artwork_clipping=false
end
-- One control for an upcoming segment, its manual skip and the next episode.
local function segment_caption(s)
    if not s then return config.movieNext and tr('Next movie','Film suivant') or tr('Next episode','Épisode suivant') end
    if type(s.label)=='string' and s.label~='' then return s.label end
    if s.kind=='outro' then return tr('Skip credits','Passer le générique') end
    if s.kind=='recap' then return tr('Skip recap','Passer le récap') end
    return tr('Skip intro','Passer l’intro')
end
local function shortcut_ring(a,x,y,fraction)
    local sweep=math.max(0,math.min(1,fraction))*math.pi*2
    if sweep<=0 then return end
    a:new_event();a:append('{\\an7\\pos(0,0)\\bord0\\shad0\\1c&H'..accent..'&}');a:draw_start()
    local steps=math.ceil(sweep*12)
    for i=0,steps do
        local t=sweep*i/steps
        local u,v=x+18*math.sin(t),y-18*math.cos(t)
        if i==0 then a:move_to(u,v) else a:line_to(u,v) end
    end
    for i=steps,0,-1 do
        local t=sweep*i/steps
        a:line_to(x+16*math.sin(t),y-16*math.cos(t))
    end
    a:draw_stop()
end
local function shortcut(a,caption,y,progress,action,count)
    local units=0
    for ch in tostring(caption):gmatch('[%z\1-\127\194-\244][\128-\191]*')do
        units=units+(#ch>=3 and 1 or ch:match("[ ilI.,'!:|]") and .3 or ch:match('[MWmw@]') and .8 or ch:match('%u') and .67 or .54)
    end
    local reserved=count and 98 or 72
    local w=math.min(width-56,math.max(174,math.min(340,reserved+math.ceil(units*17))))
    local x=width-w-28
    local t=fade(x,y,w,48)
    local cx,cy=x+25,y+24
    rect(a,x,y,w,48,24,blend('100E0D','282626',t),blend('35','14',t),.6+.4*t)
    if count then
        rect(a,cx-18,cy-18,36,36,18,'FFFFFF','D5')
        rect(a,cx-16,cy-16,32,32,16,'100E0D','13')
        shortcut_ring(a,cx,cy,progress)
        label(a,cx,cy,tostring(count),18,5,accent,nil,true)
        icon(a,x+w-23,cy,'close','FAF9F7',17)
    else
        rect(a,cx-14,cy-14,28,28,14,accent,'00')
        if progress then shortcut_ring(a,cx,cy,progress) end
        icon(a,cx,cy,'skip','101313',17)
    end
    label(a,x+51,cy,wrap(caption,w-reserved+3,17,1)[1],17,4,'FAF9F7',nil,true)
    hits[#hits+1]={x=x,y=y,w=w,h=48,action=action}
end
local function render_panel(a)
    local w=math.min(width-20,math.max(486,math.min(648,width*.52)))
    local x=math.max(0,width-w-24)
    local y=math.min(26,height*.035)
    local h=height-y*2
    panel_bounds={x=x,y=y,w=w,h=h}
    -- The GPU samples the film. This feathered neutral shade also provides
    -- contrast on renderers where user shaders are not available.
    rect(a,x-18,-340,w+420,height+680,0,'000000','93',0,74)
    local title=panel=='playback' and tr('Playback','Lecture') or panel=='timer' and tr('Sleep timer','Minuteur') or panel=='cast' and 'Chromecast' or (panel=='lesson' or panel=='lesson-line') and tr('Learning mode','Mode apprentissage') or panel=='info' and tr('Stream information','Informations du flux') or panel=='displays' and tr('Playback screen','Écran de lecture') or panel=='style' and tr('Subtitle style','Style des sous-titres') or panel=='subtitle-delay' and tr('Subtitle delay','Décalage des sous-titres') or panel=='speed' and tr('Playback speed','Vitesse de lecture') or tr('Audio and subtitles','Audio et sous-titres')
    local subpage=panel=='playback' or panel=='timer' or panel=='style' or panel=='subtitle-delay' or panel=='lesson' or panel=='lesson-line'
    if subpage then icon_button(a,x+14,y+20,48,'back',function()open(panel=='lesson-line' and 'lesson' or 'tracks')end)end
    local offset=subpage and 72 or 24
    local size=math.min(44,(w-offset-72)/math.max(1,#title*.44))
    label(a,x+offset,y+44,title,math.max(18,math.floor(size)),4,nil,nil,true)
    icon_button(a,x+w-72,y+20,48,'close',function()panel=nil end)
    local top=y+112
    local function row(cx,cy,rw,rh,name,detail,action,active,symbol)
        local t=fade(cx,cy,rw,rh)
        if active or t>0 then rect(a,cx,cy,rw,rh,12,active and accent or 'FFFFFF',blend(active and 'D9' or 'FF','C0',t))end
        local left=cx+(symbol and 48 or 14)
        local ink=active and accent or foreground
        if symbol then icon(a,cx+23,cy+rh/2,symbol,ink,22)end
        local room=math.max(30,cx+rw-left-40)
        local caption=detail and detail~=''
        label(a,left,cy+rh/2-(caption and 12 or 0),wrap(name,room,20,1)[1] or '',22,4,ink,nil,active)
        if caption then label(a,left,cy+rh/2+13,wrap(detail,room,17,1)[1] or '',17,4,active and 'B6E6FF' or 'D8D8D8')end
        if active then icon(a,cx+rw-26,cy+rh/2,'tick',accent,21)end
        hits[#hits+1]={x=cx,y=cy,w=rw,h=rh,action=action}
    end
    local function link(cy,symbol,name,value,action)
        row(x+24,cy,w-48,70,name,nil,action,false,symbol)
        label(a,x+w-72,cy+35,value,19,6,muted)
        icon(a,x+w-44,cy+35,'next',foreground,19)
    end
    if panel=='cast' then
        local message=cast.loading and tr('Connecting…','Connexion en cours…')
            or cast.busy and tr('Looking for TVs…','Recherche de téléviseurs…')
            or cast.error and tr('Unable to cast.','Diffusion impossible.')
            or #cast.devices==0 and tr('No Chromecast found.','Aucun Chromecast détecté.')
            or tr('Same Wi-Fi network','Même réseau Wi-Fi')
        label(a,x+26,top+14,message,19,4,cast.error and accent or muted)
        if not cast.busy then
            local count=math.max(1,math.floor((h-238)/72))
            scroll=math.max(0,math.min(scroll,math.max(0,#cast.devices-count)))
            for i=1,count do
                local index=i+scroll
                local d=cast.devices[index]
                if d then row(x+20,top+46+(i-1)*72,w-40,68,d.name,d.ip,function()cast.choose(index)end,false,'cast')end
            end
            link(y+h-74,'cast',tr('Refresh','Actualiser'),'',cast.discover)
        end
    elseif panel=='info' then
        local function measure(key,factor,unit)
            local n=mp.get_property_number(key)
            return n and n>=0 and string.format('%.1f %s',n*factor,unit) or '—'
        end
        local rows={
            {tr('Video','Vidéo'),mp.get_property('video-format','—')..'  ·  '..mp.get_property('width','—')..' × '..mp.get_property('height','—')},
            {'FPS',measure('container-fps',1,'')},
            {'Audio',mp.get_property('audio-codec-name','—')..'  ·  '..mp.get_property('audio-params/hr-channels','—')},
            {tr('Video bitrate','Débit vidéo'),measure('video-bitrate',1e-6,'Mb/s')},
            {tr('Network','Réseau'),measure('cache-speed',8e-6,'Mb/s')},
            {tr('Buffer','Tampon'),measure('demuxer-cache-duration',1,'s')}
        }
        for i,row in ipairs(rows) do
            label(a,x+24,top+i*50-22,row[1],17,4)
            label(a,x+w-24,top+i*50-22,shorten(row[2],math.floor(w/18)),17,6,accent)
        end
    elseif panel=='displays' then
        local current=(mp.get_property_native('display-names',{}) or {})[1]
        local displays=config.displays or {}
        local count=math.max(1,math.floor((h-112)/60));scroll=math.max(0,math.min(scroll,math.max(0,#displays-count)))
        if #displays==0 then label(a,x+24,top,tr('No screen available','Aucun écran disponible'),18)end
        for i=1,count do local display=displays[i+scroll];if display then
            local name=tr('Screen {n}','Écran {n}'):gsub('{n}',tostring(i+scroll))..' · '..display.width..' × '..display.height
            local active,dy=display.name==current,top+(i-1)*60
            local t=fade(x+20,dy,w-40,52)
            if active or t>0 then rect(a,x+20,dy,w-40,52,11,active and accent or 'FFFFFF',blend(active and 'D5' or 'FF','BC',t))end
            icon(a,x+48,dy+26,'screen',active and accent or nil,24)
            label(a,x+74,dy+26,name,18,4,active and accent or nil,nil,true)
            if active then icon(a,x+w-48,dy+26,'tick',accent)end
            hits[#hits+1]={x=x+20,y=dy,w=w-40,h=52,action=function()
                -- The Windows backend selects EnumDisplayMonitors indices;
                -- screen-name is accepted by mpv but ignored by this backend.
                local index=display.index or (i+scroll-1)
                mp.set_property_native('fullscreen',false)
                mp.set_property_number('screen',index);mp.set_property_number('fs-screen',index)
                -- Let the window process the exit before applying fullscreen on
                -- the destination. Playback and its tracks remain untouched.
                mp.add_timeout(.1,function()
                    mp.set_property_native('fullscreen',true)
                    mp.set_property_native('user-data/primio/display',display.name)
                    last_move=mp.get_time()
                end)
                panel=nil;last_move=mp.get_time()
            end}
        end end
    elseif panel=='playback' or panel=='timer' then
        local sleep=mp.get_property_native('user-data/primio/sleep') or config.sleepSession or {}
        local function set_timer(minutes,episodes)
            mp.set_property_native('user-data/primio/sleep',{deadline=minutes>0 and (os.time()+minutes*60)*1000 or 0,count=episodes})
            open('playback')
        end
        local step=math.min(74,(h-114)/6)
        local function option(i,name,detail,action)
            row(x+24,top+i*step,w-48,step-4,name,detail,action,false)
        end
        if panel=='timer' then
            option(0,tr('Off','Désactivé'),nil,function()set_timer(0,0)end)
            for i,m in ipairs({15,30,60})do option(i,tostring(m)..' min',nil,function()set_timer(m,0)end)end
            if not config.party then
                option(4,tr('End of playback','Fin de la lecture'),nil,function()set_timer(0,1)end)
                if (config.nextVideoId or '')~='' then option(5,tr('After two episodes','Après deux épisodes'),nil,function()set_timer(0,2)end)end
            end
        else
            local remaining=math.ceil(((sleep.deadline or 0)/1000-os.time())/60)
            local state=remaining>0 and (remaining..' min') or sleep.count==1 and tr('End of playback','Fin de la lecture') or sleep.count==2 and tr('After two episodes','Après deux épisodes') or tr('Off','Désactivé')
            option(0,tr('Sleep timer','Minuteur')..'  ·  '..state,nil,function()open('timer')end)
            option(1,tr('Open subtitles','Ouvrir des sous-titres')..'  ·  SRT / ASS',nil,function()
                mp.set_property_number('user-data/primio/pick-sub',mp.get_time())
                panel=nil
            end)
            local ms=math.floor(mp.get_property_number('audio-delay',0)*1000+.5)
            local function change(n)mp.set_property_number('audio-delay',math.max(-10,math.min(10,n/1000)))end
            option(2,tr('Audio delay','Décalage audio')..'  ·  '..ms..' ms',nil,function()change(0)end)
            option(3,'− 50 ms',nil,function()change(ms-50)end)
            option(4,'+ 50 ms',nil,function()change(ms+50)end)
            option(5,tr('Reset audio delay','Réinitialiser le décalage'),nil,function()change(0)end)
        end
    elseif panel=='tracks' then
        local col=(w-76)/2
        local tracks=mp.get_property_native('track-list',{})
        local audio,subs={},{{id='no',title=tr('Off','Désactivés'),selected=not mp.get_property_native('sub-visibility') or mp.get_property('sid')=='no'}}
        for _,track in ipairs(tracks) do if track.type=='audio' then audio[#audio+1]=track elseif track.type=='sub' then subs[#subs+1]=track end end
        local bottom=math.max(top+135,height-304)
        local stride=height>=800 and 78 or 66
        local count=math.max(1,math.floor((bottom-top-50)/stride))
        scroll=math.max(0,math.min(scroll,math.max(#audio,#subs)-count))
        for c,list in ipairs({audio,subs}) do
            local cx=x+24+(c-1)*(col+28)
            icon(a,cx+22,top+21,c==1 and 'audio' or 'subtitles',muted,22)
            label(a,cx+46,top+21,c==1 and 'Audio' or tr('Subtitles','Sous-titres'),23)
            if #list==0 then label(a,cx+14,top+80,'—',20,4,muted)end
            for i=1,count do local track=list[i+scroll];if track then
                local lang=(track.lang or ''):upper()
                local names={fra='Français',fre='Français',fr='Français',eng='English',en='English',deu='Deutsch',spa='Español',jpn='日本語',por='Português',ita='Italiano'}
                local name=names[lang:lower()] or (lang~='' and lang) or track.title or ((c==1 and 'Audio ' or tr('Subtitle ','Sous-titre '))..track.id)
                local detail={}
                if track.title and track.title~=name then detail[#detail+1]=track.title end
                if track['audio-channels'] then detail[#detail+1]=tostring(track['audio-channels']) end
                if #detail==0 and track.codec then detail[1]=track.codec:upper() end
                local active=track.selected and (c==1 or track.id=='no' or mp.get_property_native('sub-visibility'))
                row(cx,top+56+(i-1)*stride,col,stride-4,name,table.concat(detail,' · '),function()
                    mp.set_property(c==1 and 'aid' or 'sid',tostring(track.id))
                    mp.commandv('script-message-to','primio','remember-track',c==1 and 'audio' or 'sub',tostring(track.id))
                    if c==2 then mp.set_property_native('sub-visibility',track.id~='no') end
                end,active)
            end end
        end
        local total=math.max(#audio,#subs)
        if total>count then
            local lane=bottom-top-60
            rect(a,x+w-14,top+56+lane*scroll/total,3,lane*count/total,1.5,foreground,'70')
        end
        link(bottom,'audio',tr('Normalize volume','Normaliser le volume'),config.nightAudio and tr('On','Activé') or tr('Off','Désactivé'),function()
            config.nightAudio=not config.nightAudio
            mp.set_property('af',config.nightAudio and 'lavfi=[acompressor=threshold=0.1:ratio=4:attack=10:release=250:makeup=2.5,alimiter=limit=0.93]' or '')
        end)
        link(bottom+76,'style',tr('Subtitle style','Style des sous-titres'),forced and 'Primio' or tr('Embedded style','Style intégré'),function()open('style')end)
        link(bottom+152,'clock',tr('Subtitle delay','Décalage des sous-titres'),string.format('%+.1f s',mp.get_property_number('sub-delay',0)),function()open('subtitle-delay')end)
        row(x+24,bottom+228,(w-54)/2,70,tr('Learning mode','Apprentissage'),nil,function()open('lesson')end,lesson.id>0,'subtitles')
        row(x+30+(w-54)/2,bottom+228,(w-54)/2,70,tr('Playback','Lecture'),nil,function()open('playback')end,false,'clock')
    elseif panel=='lesson' then
        local options={}
        local function add(name,detail,action,active)
            options[#options+1]={name=name,detail=detail,action=action,active=active}
        end
        local current=mp.get_property_number('sid',0)
        local function select_second(id)
            lesson.id=id
            mp.set_property_number('user-data/primio/lesson-sid',id)
            panel=nil;last_move=mp.get_time()
        end
        add(tr('Second subtitle track','Deuxième piste de sous-titres'),current>0 and tr('Off','Désactivés') or tr('Choose subtitles first.','Sélectionnez d’abord les sous-titres.'),function()select_second(0)end,lesson.id==0)
        if current>0 then
            for _,track in ipairs(mp.get_property_native('track-list',{})) do
                if track.type=='sub' and track.id~=current then
                    local id=track.id
                    add(track.title or track.lang or (tr('Track','Piste')..' '..id),(track.lang or ''):upper(),function()select_second(id)end,id==lesson.id)
                end
            end
        end
        local near=false
        for _,cue in ipairs(cues) do
            if math.abs(mp.get_property_number('time-pos',0)-cue.start)<90 then
                local line=cue
                near=true
                add(line.text,tr('Repeat a line','Répéter une réplique'),function()lesson.line=line;lesson.word=nil;open('lesson-line')end)
            end
        end
        if not near then add(tr('No recent dialogue.','Aucune réplique récente.'),'',function()end) end
        local count=math.max(1,math.floor((height-top-20)/72))
        scroll=math.min(math.max(0,scroll),math.max(0,#options-count))
        for i=1,count do
            local item=options[i+scroll]
            if item then row(x+24,top+(i-1)*72,w-48,68,item.name,item.detail,item.action,item.active)end
        end
    elseif panel=='lesson-line' and lesson.line then
        local line=lesson.line
        local wrapped=wrap(line.text,w-60,21,3)
        for i,part in ipairs(wrapped) do label(a,x+30,top+24+(i-1)*27,part,21,4,foreground)end
        local cy=top+100
        if not config.party then
            button(a,x+24,cy,w-48,48,tr('Repeat a line','Répéter une réplique'),function()
                mp.commandv('seek',math.max(0,line.start+mp.get_property_number('sub-delay',0)-.25),'absolute+exact')
                mp.set_property_native('pause',false);panel=nil;last_move=mp.get_time()
            end)
            cy=cy+64
        end
        if config.canLearn then
            if lesson.word then
                local function learn(translate)
                    mp.set_property_native('user-data/primio/lesson-word',{word=lesson.word,translate=translate,at=mp.get_time()})
                    if translate then mp.set_property_native('pause',true) end
                    lesson.word=nil
                end
                row(x+24,cy,w-48,56,lesson.word,nil,function()lesson.word=nil end,true)
                button(a,x+24,cy+64,w-48,50,tr('Save to vocabulary','Enregistrer dans mon vocabulaire'),function()learn(false)end)
                button(a,x+24,cy+124,w-48,50,tr('Translate','Traduire')..' · Google',function()learn(true)end)
                for i,part in ipairs(wrap(tr('Only the selected word is sent to Google Translate on request.','Seul le mot sélectionné est transmis à Google Traduction à votre demande.'),w-64,16,3))do
                    label(a,x+30,cy+191+(i-1)*20,part,16,4,muted)
                end
            else
                label(a,x+30,cy+15,tr('Choose a word','Choisir un mot'),18,4,muted)
                local left=x+24;cy=cy+46
                for word in line.text:gmatch("[a-zA-Z\128-\255'-]+")do
                    local value=word
                    local size=math.min(w-48,math.max(56,24+#word*9))
                    if left+size>x+w-24 then cy=cy+50;left=x+24 end
                    if cy>height-50 then break end
                    button(a,left,cy,size,42,value,function()lesson.word=value end)
                    left=left+size+8
                end
            end
        end
    elseif panel=='subtitle-delay' then
        local delay=mp.get_property_number('sub-delay',0)
        local bw=(w-48)*.27
        button(a,x+24,top+14,bw,58,'−  '..tr('Earlier','Plus tôt'),function()set_delay(delay-.5)end)
        label(a,x+w/2,top+43,string.format('%+.1f s',delay),36,5,accent,nil,true)
        button(a,x+w-24-bw,top+14,bw,58,'+  '..tr('Later','Plus tard'),function()set_delay(delay+.5)end)
        row(x+w/2-92,top+84,184,48,tr('Reset','Réinitialiser'),nil,function()set_delay(0)end,false,'reset')
        label(a,x+24,top+193,tr('Sync to a line','Recaler sur une réplique'),25,4,nil,nil,true)
        local position=mp.get_property_number('time-pos',0)
        local offset=top+224
        local available={}
        for _,c in ipairs(cues) do if math.abs(position-c.start)<=60 then available[#available+1]=c end end
        if #available==0 then label(a,x+24,offset+20,tr('A positive delay shows subtitles later.','Un décalage positif affiche les sous-titres plus tard.'),17,4,muted)end
        local count=math.max(1,math.floor((height-offset-10)/58))
        scroll=math.max(0,math.min(scroll,#available-count))
        for i=1,count do local c=available[i+scroll];if c then
            local cy=offset+(i-1)*58
            label(a,x+26,cy+27,time(c.start),18,4,accent)
            row(x+112,cy,w-136,54,c.text,nil,function()set_delay(mp.get_property_number('time-pos',position)-c.start);panel=nil end,false)
            icon(a,x+w-42,cy+27,'next',muted,18)
        end end
    elseif panel=='speed' then
        for i,speed in ipairs({0.5,0.75,1,1.25,1.5,1.75,2}) do
            row(x+24,top+8+(i-1)*66,w-48,62,tostring(speed)..'×',nil,function()
                mp.set_property_number('speed',speed);panel=nil
            end,mp.get_property_number('speed',1)==speed,'speed')
        end
    elseif panel=='style' then
        local function mode(force)
            forced=force
            mp.set_property('sub-ass-override',force and 'force' or 'no')
        end
        local bw=(w-54)/2
        button(a,x+24,top,bw,56,tr('Embedded style','Style intégré'),function()mode(false)end,not forced)
        button(a,x+30+bw,top,bw,56,tr('Primio style','Style Primio'),function()mode(true)end,forced)
        local fonts={'Inter','Georgia','Consolas'}
        if config.customFont and config.customFont.family then fonts[#fonts+1]=config.customFont.family end
        local rows={
            {tr('Size','Taille'),'sub-font-size',{28,34,40,48,56}},
            {tr('Font','Police'),'sub-font',fonts},
            {tr('Color','Couleur'),'sub-color',{'#FFFFFF','#F5DE93','#BDE6FF','#BFE3C2','#FFE082','#E7E3C7'}},
            {tr('Outline','Contour'),'sub-border-size',{0,1,2,3,4}},
            {tr('Background','Fond'),'sub-back-color',{'#00000000','#99000000'},{tr('None','Aucun'),tr('Dark','Sombre')}}
        }
        local function bgr(s) return s:sub(-2)..s:sub(-4,-3)..s:sub(-6,-5) end
        for i,r in ipairs(rows) do
            local ry=top+86+(i-1)*72
            local current=mp.get_property(r[2],'')
            if i==3 and #current==9 then current='#'..current:sub(-6)end
            label(a,x+24,ry+26,r[1],19,4)
            local stride=(w-160)/#r[3]
            for j,value in ipairs(r[3]) do
                local cx=x+134+(j-1)*stride
                local selected=type(value)=='number' and tonumber(current)==value or current:upper()==tostring(value):upper()
                local function update()set_style(r[2],value)end
                if i==3 then
                    local mid=cx+stride/2
                    local t=fade(cx,ry,stride,52)
                    if selected or t>0 then rect(a,mid-20,ry+6,40,40,20,accent,selected and '00' or blend('FF','AA',t))end
                    rect(a,mid-17,ry+9,34,34,17,'000000','00')
                    rect(a,mid-15,ry+11,30,30,15,bgr(value),'00')
                    if selected then icon(a,mid,ry+26,'tick','141414',17)end
                    hits[#hits+1]={x=cx,y=ry,w=stride,h=52,action=update}
                else
                    button(a,cx,ry,stride-4,52,r[4] and r[4][j] or tostring(value),update,selected)
                end
            end
        end
        local caption=tr('Your next story starts here.','Votre histoire commence.')
        local fontSize=mp.get_property_number('sub-font-size',40)
        local previewX=x>380 and x/2 or x+w/2
        local previewY=x>380 and height-150 or height-80
        local span=(x>380 and x or w)-36
        if mp.get_property('sub-back-color','')~='#00000000' then rect(a,previewX-span/2,previewY-35,span,70,6,'000000','60')end
        label(a,previewX,previewY,caption,math.floor(math.min(fontSize,span*1.9/#caption)),5,bgr(mp.get_property('sub-color','#FFFFFF')),mp.get_property('sub-font','Inter'))
    end
end
local pip=false
local pip_panscan=0
-- Observe multiple frames and remove the detector immediately. Never crop sideways,
-- shift the centre, scale text subtitles, or persist the crop across files.
local wide={done=false}
local function finish_scope()
    if wide.since then pcall(mp.commandv,'vf','remove','@primioscope') end
    wide.since=nil;wide.done=true
end
local function reset_scope()
    finish_scope()
    if wide.active then mp.set_property('video-crop','');wide.active=false end
end
if config.ultrawide then
    mp.register_event('start-file',function()reset_scope();wide={done=false}end)
    mp.add_periodic_timer(.25,function()
        local aspect=mp.get_property_number('osd-width',0)/math.max(1,mp.get_property_number('osd-height',1))
        local allowed=not pip and aspect>=1.94 and mp.get_property_number('panscan',0)==0
        if not allowed or wide.done then
            if wide.active and not allowed then
                mp.set_property('video-crop','');wide.active=false
            elseif allowed and wide.crop and not wide.active then
                mp.set_property('video-crop',wide.crop);wide.active=true
            end
            if wide.since then finish_scope()end
            return
        end
        if not loaded or mp.get_property_native('pause') or mp.get_property_native('paused-for-cache') then
            if wide.since and mp.get_time()-wide.since>=7 then finish_scope() end
            return
        end
        local w,h=mp.get_property_number('video-params/w',0),mp.get_property_number('video-params/h',0)
        if w<480 or h<270 or mp.get_property_number('video-params/aspect',0)>=aspect or mp.get_property_number('video-params/rotate',0)~=0 then return end
        if not wide.since then
            if mp.get_property('video-crop','')~='' then wide.done=true;return end
            wide.since=mp.get_time()
            pcall(mp.commandv,'vf','add','@primioscope:lavfi=[cropdetect=limit=18:round=2:reset=0]')
            return
        end
        local data=mp.get_property_native('vf-metadata/primioscope',{})
        local x,y=tonumber(data['lavfi.cropdetect.x']),tonumber(data['lavfi.cropdetect.y'])
        local cw,ch=tonumber(data['lavfi.cropdetect.w']),tonumber(data['lavfi.cropdetect.h'])
        local time=mp.get_property_number('time-pos',0)
        if x and y and cw and ch and cw>=w-4 and x<=2 and y>=h*.03 and ch>=h*.48 and math.abs(h-ch-y*2)<=4 then
            local top=math.floor((math.min(y,h-y-ch)-2)/2)*2
            local crop=string.format('%dx%d+0+%d',w,h-top*2,top)
            if crop~=wide.last or math.abs(time-(wide.time or time))>1 then wide.count=0;wide.last=crop end
            if not wide.time or time-wide.time>.12 then wide.count=wide.count+1 end
            wide.time=time
            if wide.count>=9 then
                finish_scope();wide.crop=crop;mp.set_property('video-crop',crop);wide.active=true
            end
        else
            wide.count=0
        end
        if wide.since and mp.get_time()-wide.since>=6 then finish_scope() end
    end)
end
local function unfinished()
    local pos,duration=mp.get_property_number('time-pos',0),mp.get_property_number('duration',0)
    if not loaded or duration<=0 or pos/duration>=0.99 or mp.get_property_native('eof-reached') then return false end
    for _,s in ipairs(config.skipSegments or {}) do
        if s.kind=='outro' and not cancelled_segments[s.start] and s.start>=0 and s['end']>s.start and s['end']<=duration and pos>=s.start and
            (not s.episodeLength or s.episodeLength==0 or math.abs(duration-s.episodeLength)<math.max(10,duration*.03)) then return false end
    end
    return true
end
local pip_transition=0
local function restore_player()
    pip_transition=pip_transition+1
    mp.set_property_native('input-builtin-dragging',false)
    pip=false;mp.set_property_number('panscan',pip_panscan);mp.set_property_native('ontop',false);mp.set_property_native('fullscreen',true);last_move=mp.get_time()
end
local function enter_pip()
    if pip or not unfinished() then return false end
    pip=true;panel=nil;hide_logo();mp.set_property_native('input-builtin-dragging',true);mp.set_property_native('fullscreen',false)
    pip_panscan=mp.get_property_number('panscan',0);mp.set_property_number('panscan',0)
    mp.set_property_native('window-minimized',false);mp.set_property_native('ontop',true)
    local aspect=mp.get_property_number('video-out-params/aspect',mp.get_property_number('video-params/aspect',16/9))
    if aspect<=0 then aspect=16/9 end
    local target=math.floor(math.min(620,mp.get_property_number('display-width',1920)*.65,
        mp.get_property_number('display-height',1080)*.72*aspect))
    local video_width=mp.get_property_number('video-out-params/dw',mp.get_property_number('video-params/dw',0))
    local function layout()
        mp.set_property('geometry',string.format('%dx%d-24-24',target,math.floor(target/aspect+.5)))
        if video_width>0 then mp.set_property_number('window-scale',target/video_width)end
    end
    layout()
    -- Win32 can finish minimizing the previous fullscreen window AFTER mpv
    -- has processed the restore above. Check the acknowledged state once the
    -- window transition settles, without snapping a user-resized PiP back.
    pip_transition=pip_transition+1
    local transition=pip_transition
    for _,delay in ipairs({.10,.35,.8}) do
        mp.add_timeout(delay,function()
            if pip and transition==pip_transition and mp.get_property_native('window-minimized') then
                mp.set_property_native('window-minimized',false)
                layout()
            end
        end)
    end
    last_move=mp.get_time();return true
end
local function leave_player() if pip or not enter_pip() then mp.commandv('quit') end end
local speed_before_hold, hold_timer
local function stop_hold()
    if hold_timer then hold_timer:kill();hold_timer=nil end
    if not speed_before_hold then return false end
    mp.set_property_number('speed',speed_before_hold)
    speed_before_hold=nil
    return true
end
mp.observe_property('pause','bool',function(_,paused)if paused then stop_hold() end end)
mp.observe_property('focused','bool',function(_,focused)if focused==false then stop_hold();end_scrub(false)end end)
mp.observe_property('window-minimized','bool',function(_,minimized)if minimized then stop_hold();enter_pip()end end)
mp.add_forced_key_binding('MBTN_LEFT_DBL','primio-double',function()
    stop_hold()
    if pip then restore_player();return end
    if panel or not loaded or scrub then return end
    if press and press.hit then return end
    local mx=mp.get_mouse_pos()
    local x=mx/scale
    double_up=press~=nil
    dismissed=nil
    if x>=width/3 and x<=width*2/3 then
        mp.commandv('cycle','pause')
        last_move=mp.get_time()
        render()
    else
        jump(x>width/2)
    end
end)
local party=config.party and dofile(mp.find_config_file('primio-party.lua'))({
    fade=fade,blend=blend,bounds=function(x,y,w,h)panel_bounds={x=x,y=y,w=w,h=h}end,tr=tr,rect=rect,label=label,button=button,icon=icon_button,wrap=wrap,shorten=shorten,glyph=icon,
    accent=accent,muted=muted,surface=surface,
    hit=function(x,y,w,h,action)hits[#hits+1]={x=x,y=y,w=w,h=h,action=action}end,
    opened=function()return panel=='party'end,
    open=function()stop_hold();end_scrub(false);open('party')end,
    close=function()if panel=='party' then panel=nil;last_move=mp.get_time()end end
})
local gallery_keys=false
local function sync_gallery_keys()
    if gallery_keys==(panel=='episodes')then return end
    gallery_keys=panel=='episodes'
    local actions={LEFT=function()move_selection(-1)end,RIGHT=function()move_selection(1)end,
        UP=function()choose_season(seasonIndex-1)end,DOWN=function()choose_season(seasonIndex+1)end,
        ENTER=function()play_selection(party)end}
    for key,action in pairs(actions)do
        if gallery_keys then mp.add_forced_key_binding(key,'gallery-'..key,action,{repeatable=key~='ENTER'})
        else mp.remove_key_binding('gallery-'..key)end
    end
end
-- The snapshots only contain scalar fields. Avoid repeated writes while the
-- paused player has no visual change.
local published = {}
local function publish_state(name, state)
    local previous = published[name]
    if previous then
        local same = true
        for key,value in pairs(state) do if previous[key] ~= value then same = false; break end end
        if same then
            for key in pairs(previous) do if state[key] == nil then same = false; break end end
        end
        if same then return end
    end
    if mp.set_property_native(name,state) then published[name] = state end
end
render=function()
    sync_gallery_keys()
    if party and party.waiting() and panel~='party' then open('party')end
    if party and (panel~='party' or pip) then party.blur()end
    local rw,rh=mp.get_osd_size();if rw<=0 or rh<=0 then return end
    -- Keep desktop controls close to their physical size from 720p through
    -- 1080p. Increase them gently on large screens, with the same hit geometry.
    scale=pip and math.min(1,rw/360,rh/200) or math.max(rh/1200,math.min(1,rh/720))
    width,height=rw/scale,rh/scale
    publish_state('user-data/primio/window',{pip=pip,hwnd=tonumber(mp.get_property('window-id')) or 0,w=rw,h=rh})
    pointer_x,pointer_y=mp.get_mouse_pos()
    pointer_x,pointer_y=pointer_x/scale,pointer_y/scale
    frame_time=mp.get_time()
    for key,s in pairs(fades)do if frame_time-s.at>.25 or s.value==0 then fades[key]=nil end end
    hits={};artwork_holes={};panel_bounds=nil;grab=false
    local a=assdraw.ass_new()
    local buffering=not loaded or (not scrub and mp.get_property_native('paused-for-cache',false))
    if loaded and frame_time-supply.at>=1 then
        local seconds=mp.get_property_number('demuxer-cache-duration',0)
        local remaining=mp.get_property_number('duration',0)-mp.get_property_number('time-pos',0)
        local normal=remaining>12 and not mp.get_property_native('pause') and not scrub and not mp.get_property_native('seeking')
        supply.drops=(normal and seconds>0 and seconds<supply.previous-.25 and seconds>supply.previous-3) and supply.drops+1 or 0
        supply.at=frame_time;supply.previous=seconds
        local risk=normal and (buffering or seconds<6 and supply.drops>=2)
        if risk and not buffering and frame_time-supply.last_notice>40 then
            supply.until_time=frame_time+2.6;supply.last_notice=frame_time
        end
        if risk~=supply.risk then
            supply.risk=risk
            mp.set_property_number('cache-pause-wait',risk and 5 or 2)
            publish_state('user-data/primio/supply',{risk=risk})
        end
    end
    if panel~='episodes' or pip then hide_episode_images()end
    local controls=not dismissed and (press~=nil or scrub~=nil or mp.get_time()-last_move<3 or mp.get_property_native('pause',false))
    blur_controls(not pip and not buffering and (panel~=nil or controls),panel and panel~='episodes')
    if preview_visible and (dismissed or buffering or panel or pip or (mp.get_time()-last_move>=3 and not mp.get_property_native('pause'))) then mp.commandv('script-message-to','primio_preview','hide');preview_visible=false end
    publish_state('user-data/primio/ui',{loading=buffering,controls=controls and not panel and not pip and not buffering,panel=panel or '',season=season,selectedVideoId=panel=='episodes' and ((groups[season] or {})[selected] or {}).id or nil,scale=scale,material=neo and 'neumorphic' or 'glass',nextOffered=next_offer,fullscreen=mp.get_property_native('fullscreen'),pip=pip,scrubbing=scrub~=nil,seekTarget=scrub and scrub.target or nil})
    if pip then
        hide_logo()
        if mp.get_time()-last_move<3 then
            scrim(a,true,math.min(108,height*.44),.76)
            scrim(a,false,math.min(132,height*.5),.85)
            icon_button(a,12,10,38,'close',function()mp.commandv('quit')end)
            icon_button(a,width-50,10,38,'expand',restore_player)
            local pos,duration=mp.get_property_number('time-pos',0),mp.get_property_number('duration',0)
            local cx,cy=width/2,height/2
            local size=math.min(80,math.max(60,height*.24))
            local space=size*1.48
            for _,x in ipairs({cx-space,cx+space}) do rect(a,x-size*.43,cy-size*.43,size*.86,size*.86,size*.43,'13100D','37') end
            icon_button(a,cx-space-size*.43,cy-size*.43,size*.86,(config.seekBackward or 10)==10 and 'rewind10' or 'rewind',function()jump(false)end)
            icon_button(a,cx-size*.5,cy-size*.5,size,mp.get_property_native('pause') and 'play' or 'pause',function()mp.commandv('cycle','pause')end)
            icon_button(a,cx+space-size*.43,cy-size*.43,size*.86,(config.seekForward or 10)==10 and 'forward10' or 'forward',function()jump(true)end)
            icon_button(a,width-60,height-62,42,mp.get_property_native('mute') and 'mute' or 'volume',function()mp.commandv('cycle','mute')end)
            label(a,20,height-41,time(pos)..(duration>0 and ' / '..time(duration) or ''),math.min(25,height*.105),4,nil,nil,true)
            if duration>0 then
                local w=width-40
                rect(a,20,height-13,w,3,1,'FFFFFF','AA')
                rect(a,20,height-13,w*math.min(1,pos/duration),3,1,accent,'00')
                hits[#hits+1]={x=20,y=height-22,w=w,h=22,action=function(x)
                    mp.commandv('seek',duration*(x-20)/w,'absolute+exact')
                end}
            end
        end
    elseif panel=='party' and party then hide_logo();party.draw(a,width,height)
    elseif buffering then loading(a)
    else
        hide_logo()
        if panel=='episodes' then render_episodes(a,party)
        elseif panel then render_panel(a)
        elseif controls then
            scrim(a,false,math.min(320,height*.43),.56)
            do
                scrim(a,true,math.min(244,height*.33),.53)
                icon_button(a,41,31,48,'back',leave_player,true)
                icon_button(a,91,31,48,'close',function()mp.commandv('quit')end,true)
                local series=#(config.episodes or {})>0
                local full=width>=680
                local space=series and 114 or 40
                if config.canCast then
                    icon_button(a,width-space-48,31,48,'cast',cast.discover)
                    space=space+56
                end
                if party and party.active() then
                    if series then rect(a,width-99,44,1,22,0,foreground,'AB')end
                    icon_button(a,width-space-48,31,48,'chat',party.open)
                    if party.unread() then rect(a,width-space-18,40,9,9,4.5,accent,'00')end
                    local picker_width=party.picker(a,width-space-111)
                    icon_button(a,width-space-115,31,48,picker_width>0 and 'close' or 'react',party.quick)
                    space=space+124+picker_width
                end
                if width-164-space>65 then heading(a,164,width-164-space,full)end
                if series then icon_button(a,width-81,31,48,'episodes',function()open('episodes')end)end
                local cy=width>=820 and height-56 or height/2
                icon_button(a,width/2-113,cy-27,54,(config.seekBackward or 10)==10 and 'rewind10' or 'rewind',function()jump(false)end,true)
                icon_button(a,width/2-33,cy-33,66,mp.get_property_native('pause') and 'play' or 'pause',function()mp.commandv('cycle','pause')end)
                icon_button(a,width/2+59,cy-27,54,(config.seekForward or 10)==10 and 'forward10' or 'forward',function()jump(true)end,true)
            end
            local pos,duration=mp.get_property_number('time-pos',0),mp.get_property_number('duration',0)
            local left,track_y=track()
            local pad=math.min(46,math.max(8,left-86))
            if duration<3600 and width>=970 then pad=46 end
            label(a,pad,track_y,time(pos),19,4)
            label(a,width-pad,track_y,'−'..time(duration-(preview_visible and preview_target or pos)),19,6)
            timeline(a,pos,duration)
            if not preview_visible and not scrub then
                local cx,cy=width/2,track_y-26
                icon(a,cx,cy,'chevron',blend('C5C5C5',foreground,fade(cx-22,cy-21,44,30)),16)
                hits[#hits+1]={x=cx-22,y=cy-21,w=44,h=30,action=function(mx,my)
                    dismissed={x=mx,y=my,at=mp.get_time()}
                end}
            end
            if width>=970 and duration>pos then
                local finish=tr('Ends at','Fin à')..' '..os.date('%H:%M',os.time()+math.floor((duration-pos)/math.max(.1,mp.get_property_number('speed',1))))
                icon(a,width-346,height-58,'clock',accent,18)
                label(a,width-330,height-58,finish,18,4)
                rect(a,width-221,height-69,1,22,0,foreground,'AB')
            end
            do
                local bottom=height-79
                icon_button(a,36,bottom,42,'source',function()mp.commandv('script-message-to','primio','episode',config.currentVideoId)end)
                icon_button(a,88,bottom,42,'screen',function()open('displays')end)
                if width>=360 then
                    icon_button(a,140,bottom,42,mp.get_property_native('mute') and 'mute' or 'volume',function()mp.commandv('cycle','mute')end)
                    local vx,vw=194,math.min(100,width/2-320)
                    if vw>32 then
                        rect(a,vx,height-60,vw,4,2,'FFFFFF','AA')
                        local amount=math.min(1,mp.get_property_number('volume',0)/100)*vw
                        if amount>0 then rect(a,vx,height-60,amount,4,2,'FFFFFF','00')end
                        rect(a,vx+amount-5,height-63,10,10,5,'FFFFFF','00')
                        hits[#hits+1]={x=vx-5,y=height-76,w=vw+10,h=36,volume=true,action=function(mx)
                            mp.set_property_number('volume',math.max(0,math.min(100,100*(mx-vx)/vw)))
                            mp.set_property_native('mute',false)
                        end}
                    end
                end
                if width>=400 then icon_button(a,width-196,bottom,42,'info',function()open('info')end) end
                icon_button(a,width-138,bottom,42,'speed',function()open('speed')end)
                icon_button(a,width-80,bottom,42,'subtitles',function()open('tracks')end)
            end
        end
    end
    if speed_before_hold and not panel and not pip then
        rect(a,width/2-46,76,92,34,17,'161310','19')
        label(a,width/2,93,'>>  2×',17,5,foreground,nil,true)
    end
    if supply.until_time>frame_time and not buffering and not panel and not pip then
        rect(a,width/2-160,32,320,40,20,'0C0D10','27')
        label(a,width/2,52,tr('Slow connection · Buffer running low','Connexion lente · Tampon faible'),16,5,foreground,nil,true)
    end
    local feedback_age=mp.get_time()-seek_feedback_at
    if seek_feedback~=0 and feedback_age<.75 and not panel and not pip and not scrub then
        local alpha=config.reduceMotion and '00' or string.format('%02X',math.floor(math.max(0,math.min(255,(feedback_age-.5)/.25*255))))
        local x=width*(seek_feedback>0 and .75 or .25)
        a:new_event();a:append(string.format('{\\an5\\pos(%.1f,%.1f)\\fnInter\\fs24\\bord0\\shad0\\alpha&H%s&\\1c&H%s&}%s%d s',x,height/2,alpha,foreground,seek_feedback>0 and '+' or '−',math.floor(math.abs(seek_feedback)+.5)))
    end
    if loaded and not buffering and not panel and not pip and not scrub then
        for kind,value in pairs(levels)do if mp.get_time()-value.at<1.2 then render_level(a,kind,value)end end
    end
    local pos,duration=mp.get_property_number('time-pos',0),mp.get_property_number('duration',0)
    local segment,upcoming
    for _,s in ipairs(config.skipSegments or {}) do
        if s.start>=0 and s['end']>s.start and s['end']<=duration and not skipped_segments[s.start] and
            (not s.episodeLength or s.episodeLength==0 or math.abs(duration-s.episodeLength)<math.max(10,duration*.03)) then
            if pos>=s.start and pos<s['end'] then segment=segment or s
            elseif pos<s.start and s.start-pos<=3 and not cancelled_segments[s.start] and (not upcoming or s.start<upcoming.start) then upcoming=s end
        end
    end
    local has_next=config.nextVideoId and config.nextVideoId~=''
    local has_outro=false
    for _,s in ipairs(config.skipSegments or {}) do
        if s.kind=='outro' and s.start>=0 and s['end']>s.start and s['end']<=duration and
            (not s.episodeLength or s.episodeLength==0 or math.abs(duration-s.episodeLength)<math.max(10,duration*.03)) then has_outro=true end
    end
    local next_available=has_next and duration>0 and (duration-pos<=(has_outro and 30 or 60) or (segment and segment.kind=='outro'))
    local fallback=not has_outro and not cancelled_next and has_next and duration>63 and duration-pos>60 and duration-pos<=63 and not segment
    countdown_key=upcoming and (upcoming.kind..':'..upcoming.start) or fallback and 'next' or ''
    countdown_elapsed=upcoming and 3-(upcoming.start-pos) or fallback and 63-(duration-pos) or 3
    local can_show=not buffering and not panel and not pip and not scrub and not preview_visible
    local warning=can_show and countdown_key~='' and not segment
    local y=height-212
    if warning then
        local key=countdown_key
        local caption=upcoming and upcoming.kind=='outro' and has_next and segment_caption(nil) or segment_caption(upcoming)
        shortcut(a,caption,y,1-countdown_elapsed/3,function()
            if key=='next' then cancelled_next=true else local start=tonumber(key:match(':(.+)$'));if start then cancelled_segments[start]=true end end
            mp.commandv('script-message-to','primio','cancel-skip',key)
        end,math.max(1,math.ceil(3-countdown_elapsed)))
    elseif can_show and next_available and (not party or party.canAdvance()) then
        shortcut(a,segment_caption(nil),y,nil,function()next_offer=false;mp.commandv('script-message-to','primio','next')end)
    elseif can_show and segment then
        shortcut(a,segment_caption(segment),y,(pos-segment.start)/(segment['end']-segment.start),function()
            skipped_segments[segment.start]=true;mp.commandv('seek',segment['end'],'absolute+exact')
        end)
    end
    publish_state('user-data/primio/countdown',{key=countdown_key,elapsed=countdown_elapsed,visible=warning,segment=segment and segment.kind or '',position=pos})
    if party and not pip and (not panel or panel=='party') then party.bubbles(a,width,height) end
    if panel and panel_bounds then
        -- Append dismissal zones last, behind every interactive target.
        local b=panel_bounds
        local function outside(x,y,w,h)
            if w>0 and h>0 then hits[#hits+1]={x=x,y=y,w=w,h=h,outside=true,action=function()panel=nil end}end
        end
        outside(0,0,b.x,height);outside(b.x+b.w,0,width-b.x-b.w,height)
        outside(b.x,0,b.w,b.y);outside(b.x,b.y+b.h,b.w,height-b.y-b.h)
    end
    hand(a)
    local clip=#artwork_holes>0 and '{\\iclip(1,'..table.concat(artwork_holes,' ')..')}' or ''
    local content=a.text:gsub('{PRIMIO_ARTWORK_CLIP}',function()return clip end)
    if overlay.res_x~=width or overlay.res_y~=height or overlay.data~=content then
        overlay.res_x=width;overlay.res_y=height;overlay.data=content;overlay:update()
    end
end
mp.add_forced_key_binding('mouse_move','primio-move',function()
 local mx,my=mp.get_mouse_pos();local vx,vy=mx/scale,my/scale
 if dismissed then
  -- Ignore cursor jitter and a synthetic recenter when mpv hides the OSD.
  if mp.get_time()-dismissed.at<.3 then dismissed.x,dismissed.y=vx,vy;return end
  if math.abs(dismissed.x-vx)+math.abs(dismissed.y-vy)<12 then return end
  dismissed=nil
 end
 last_move=mp.get_time()
 if press and press.hit then
  local hit=press.hit
  if hit.volume then hit.action(vx);render();return end
  if hit.drag and panel=='episodes' and (press.dragging or math.abs(vx-press.x)>7) then
   press.dragging=true;hit.drag(vx-press.x);render();return
  end
 end
 if scrub and scrub.timeline then
  scrub.target=track_target(vx,mp.get_property_number('duration',0))
  request_preview(scrub.target)
  render();return
 end
 if press and not press.hit and loaded and not panel and not pip then
  local dx,dy=vx-press.x,vy-press.y
  if math.abs(dx)>12 or math.abs(dy)>12 then stop_hold() end
  if not scrub and mp.get_time()-press.at>=.35 and math.abs(dx)>12 and math.abs(dx)>math.abs(dy)*1.5 then
   scrub={start=press.position,target=press.position,paused=mp.get_property_native('pause')};mp.set_property_native('pause',true)
  end
  if scrub then
   scrub.target=math.max(0,math.min(math.max(0,mp.get_property_number('duration',0)-.1),math.floor(scrub.start+dx/8+.5)))
   request_preview(scrub.target)
   render();return
  end
 end
 local left,y,w=track()
 if not pip and not panel and loaded and math.abs(vy-y)<=16 and vx>=left and vx<=left+w then
  local duration=mp.get_property_number('duration',0)
  if duration>0 then
   request_preview(track_target(vx,duration))
  end
 elseif preview_visible then mp.commandv('script-message-to','primio_preview','hide');preview_visible=false end
end)
mp.add_key_binding('l','primio-learn',function()open('lesson');render()end)
mp.add_key_binding('z','primio-fit',function()if wide.active then reset_scope();wide.crop=nil;mp.osd_message(tr('Fit screen','Ajuster à l’écran'));return end;local fill=mp.get_property_number('panscan',0)==0;mp.set_property_number('panscan',fill and 1 or 0);mp.osd_message(fill and tr('Fill screen','Remplir l’écran') or tr('Fit screen','Ajuster à l’écran'))end)
mp.add_key_binding('Ctrl+f','primio-quick-search',function()
    if pip then mp.set_property_native('user-data/primio/search',mp.get_time()) end
end)
mp.add_key_binding('Ctrl+m','primio-displays',function()if not pip then open('displays')end end)
mp.add_forced_key_binding('MBTN_LEFT','primio-click',function(event)
    local mx,my=mp.get_mouse_pos();mx=mx/scale;my=my/scale
    local function hit_at()
        for _,hit in ipairs(hits)do if mx>=hit.x and mx<=hit.x+hit.w and my>=hit.y and my<=hit.y+hit.h then return hit end end
    end
    if event.event=='down' then
        dismissed=nil
        press={x=mx,y=my,at=mp.get_time(),position=mp.get_property_number('time-pos',0),hit=hit_at(),scroll=scroll,selection=selected}
        if press.hit and press.hit.volume then press.hit.action(mx) end
        stop_hold()
        if not press.hit and loaded and not pip and not panel and not double_up and not mp.get_property_native('pause') then
            local initial=press
            hold_timer=mp.add_timeout(.45,function()
                if press~=initial or scrub or panel or pip or not loaded or mp.get_property_native('pause') then return end
                speed_before_hold=mp.get_property_number('speed',1)
                mp.set_property_number('speed',2)
                render()
            end)
        end
        if press.hit and press.hit.timeline and mp.get_property_number('duration',0)>0 then
            scrub={timeline=true,target=track_target(mx,mp.get_property_number('duration',0)),paused=mp.get_property_native('pause')}
            mp.set_property_native('pause',true);request_preview(scrub.target);render()
        end
    elseif event.event=='up' then
        if stop_hold() then press=nil
        elseif scrub then end_scrub(true)
        elseif double_up then double_up=false;press=nil
        elseif press and press.hit and press.hit.volume then press.hit.action(mx);press=nil
        elseif press and press.dragging then press=nil
        elseif press then
            local hit=hit_at()
            if math.abs(mx-press.x)<12 and math.abs(my-press.y)<12 then
                if hit and press.hit and hit.outside==press.hit.outside then hit.action(mx,my)
                elseif not panel and not pip and mp.get_time()-seek_feedback_at<.7 and (mx<width/3 or mx>width*2/3) and (seek_feedback>0)==(mx>width/2) then jump(mx>width/2)end
            end
            press=nil
        end
        last_move=mp.get_time();render()
    elseif event.event=='press' then
        dismissed=nil
        local hit=hit_at();if hit then hit.action(mx,my)elseif not panel and not pip and mp.get_time()-seek_feedback_at<.7 and (mx<width/3 or mx>width*2/3) and (seek_feedback>0)==(mx>width/2)then jump(mx>width/2)end;last_move=mp.get_time();render()
    end
end,{complex=true})
mp.add_forced_key_binding('ESC','primio-close',function()if panel=='party' then party.escape() elseif scrub then end_scrub(false)elseif panel=='timer' then open('playback')elseif panel=='playback' then open('tracks')elseif panel=='lesson-line' then open('lesson')elseif panel=='lesson' or panel=='style' or panel=='subtitle-delay' then open('tracks')elseif panel then panel=nil else leave_player()end end)
mp.add_forced_key_binding('WHEEL_UP','primio-wheel-up',function()if panel=='party' then party.wheel(-1) elseif panel=='episodes' then move_selection(-1) elseif panel then scroll=math.max(0,scroll-1)else mp.commandv('add','volume',5)end end)
mp.add_forced_key_binding('WHEEL_DOWN','primio-wheel-down',function()if panel=='party' then party.wheel(1) elseif panel=='episodes' then move_selection(1) elseif panel then scroll=scroll+1 else mp.commandv('add','volume',-5)end end)
mp.add_key_binding('i','primio-info',function()if panel=='info' then panel=nil else open('info')end end)
mp.add_key_binding('a','primio-tracks',function()open('tracks')end)
mp.register_script_message('close',function()panel=nil end)
mp.register_script_message('open',function(name)if name=='cast' then cast.discover();return end;open(name=='playback' and 'playback' or name=='timer' and 'timer' or name=='info' and 'info' or name=='episodes' and 'episodes' or name=='style' and 'style' or name=='subtitle-delay' and 'subtitle-delay' or name=='speed' and 'speed' or 'tracks')end)
mp.register_script_message('next-offer',function()next_offer=true end)
mp.register_script_message('inferred-watched',function(raw)for _,change in ipairs(utils.parse_json(raw) or {})do for _,ep in ipairs(config.episodes or {})do if ep.id==change.videoId then ep.watched=true end end end end)
mp.register_event('start-file',function()stop_hold();press=nil;dismissed=nil;loaded=false end)
mp.register_event('playback-restart',function()loaded=true;last_move=mp.get_time()end)
mp.register_event('shutdown',function()blur_controls(false);hide_logo();hide_episode_images()end)
local last_volume,last_brightness,last_mute
mp.observe_property('volume','number',function(_,value)
    if value and last_volume~=nil and value~=last_volume and loaded then levels.volume={fraction=mp.get_property_native('mute') and 0 or value/100,at=mp.get_time()}end
    last_volume=value
end)
mp.observe_property('brightness','number',function(_,value)
    if value and last_brightness~=nil and value~=last_brightness and loaded then levels.brightness={fraction=(value+100)/200,at=mp.get_time()}end
    last_brightness=value
end)
mp.observe_property('mute','bool',function(_,value)
    if last_mute~=nil and value~=last_mute and loaded then levels.volume={fraction=value and 0 or mp.get_property_number('volume',0)/100,at=mp.get_time()}end
    last_mute=value
end)
mp.add_periodic_timer(1/24,render)

-- A short lease prevents a crashed client from leaving the PC muted forever.
-- Pause on a lost connection before restoring the original output.
do
    local owner,prior,deadline='',false,0
    local function release(lost)
        if owner=='' then return end
        if lost then mp.set_property_native('pause',true) end
        owner=''
        mp.set_property_native('user-data/primio/listener','')
        mp.set_property_native('mute',prior)
        if lost then mp.osd_message(tr('Private listening disconnected','Écoute privée interrompue')) end
    end
    mp.register_script_message('primio-listener',function(mode,id)
        if mode=='renew' and id and #id==36 and id:match('^[%x%-]+$') then
            if owner=='' then
                prior=mp.get_property_native('mute',false)
                mp.osd_message(tr('Private listening','Écoute privée'))
            end
            owner=id
            deadline=mp.get_time()+5.2
            mp.set_property_native('mute',true)
            mp.set_property_native('user-data/primio/listener',id)
        elseif id==owner then release(mode~='stop') end
    end)
    mp.observe_property('mute','bool',function(_,v)
        if owner~='' and v==false then mp.set_property_native('mute',true) end
    end)
    mp.add_periodic_timer(.4,function()if owner~='' and mp.get_time()>=deadline then release(true)end end)
end
