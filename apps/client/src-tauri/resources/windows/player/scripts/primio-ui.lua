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
local hits, panel, scroll, last_move, loaded, logo_visible = {}, nil, 0, mp.get_time(), false, false
local preview_visible=false
local press,scrub=nil,nil
local preview_target,preview_x=0,0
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
local artwork_clipping=false
local artwork_holes={}
local rendered_images={}
local rendered_count=0
-- mpv bitmap overlays can cover ASS text. Bake the small progress track into
-- the displayed thumbnail, updating only when its filled pixel count changes.
local function episode_image(path,w,h,fraction)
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
        local pixels=fill:rep(played)..string.char(0,0,0,220):rep(track_w-played)
        local top=math.floor(h*63/72);local rows={}
        local radius=math.floor(h/9+.5)
        for y=0,h-1 do
            local offset=y*w*4
            local row=cached.bytes:sub(offset+1,offset+w*4)
            if played>0 and y>=top and y<top+math.max(2,math.floor(h*3/72))then
                row=row:sub(1,inset*4)..pixels..row:sub((w-inset)*4+1)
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
        '100B08',string.format('%02X',255-math.floor(255*opacity)),0,sigma)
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
    rect(a,x,y,w,h,r,hover(x,y,w,h) and '3E352D' or '2B241D','0A')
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
    glass(a,x,y,w,h,active)
    local size=17
    local limit=math.max(1,math.floor((w-(trailing and 48 or 12))/(size*.52)))
    label(a,trailing and x+15 or x+w/2,y+h/2,shorten(text,limit),size,trailing and 4 or 5,active and accent or nil,nil,active)
    if trailing then icon(a,x+w-23,y+h/2,trailing,foreground,18)end
    hits[#hits+1]={x=x,y=y,w=w,h=h,action=action}
end
local function icon_button(a,x,y,size,kind,action)
    local primary=kind=='pause' or kind=='play'
    local over=hover(x,y,size,size)
    local cx,cy=x+size/2,y+size/2
    if neo then relief(a,x,y,size,size,size/2,over)
    elseif primary then
        rect(a,x,y,size,size,size/2,accent,'00')
        if over then rect(a,x,y,size,size,size/2,'FFFFFF','D0')end
    elseif over then
        rect(a,x,y,size,size,size/2,over and '443B34' or '19120E',over and '05' or '58')
        if over then rect(a,x,y,size,size,size/2,'FFFFFF','E2')end
    end
    if primary and not neo then
        if kind=='pause' then
            local unit=size/60
            for _,dx in ipairs({-9,3}) do rect(a,cx+dx*unit,cy-11*unit,6*unit,22*unit,1.8*unit,'101313','00') end
        else
            a:new_event();a:append(string.format('{\\an7\\pos(%.2f,%.2f)\\fscx%.1f\\fscy%.1f\\1c&H101313&\\bord0\\shad0\\p1}m 0 0 l 19 12 0 24 0 0{\\p0}',cx-size*.12,cy-size*.2,size/60*100,size/60*100))
        end
    else icon(a,cx,cy,kind,over and accent or nil,size*.55) end
    hits[#hits+1]={x=x,y=y,w=size,h=size,action=action}
end
-- Keep text readable over bright footage without dimming the whole image.
local function video_time(a,x,y,text,align)
    if neo then
        local w=#text*10+20
        local left=align==3 and x-w or x
        relief(a,left,y-30,w,30,9,true)
        label(a,left+10,y-15,text,17,4)
    else label(a,x,y,text,17,align) end
end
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
    if neo or available<135 then title(a,x,43,text,available,17,false);return end
    local caption=config.episodeLabel
    local size=full and 32 or 24
    local main=wrap(text,available-18,size,1)[1] or ''
    local detail=caption and caption~='' and wrap(caption,available-18,16,1)[1]
    rect(a,x,detail and 20 or 28,3,detail and 47 or 30,1.5,accent,'00')
    label(a,x+15,detail and 31 or 43,main,size,4,nil,'Barlow Condensed ExtraBold')
    if detail then label(a,x+15,58,detail,16,4,'EEE9E5')end
end
local function render_level(a,kind,value)
    local x=kind=='brightness' and 28 or width-92
    local y=height/2-102
    local fraction=math.max(0,math.min(1,value.fraction))
    glass(a,x,y,64,204,false)
    icon(a,x+32,y+30,kind=='volume' and fraction==0 and 'mute' or kind)
    rect(a,x+28,y+57,8,103,4,foreground,'C8')
    if fraction>0 then rect(a,x+28,y+57+103*(1-fraction),8,103*fraction,4,accent,'00')end
    label(a,x+32,y+180,tostring(math.floor(fraction*100+.5))..'%',15,5)
end
local function end_scrub(commit)
    if scrub then
        if commit then mp.commandv('seek',scrub.target,'absolute+exact')end
        mp.set_property_native('pause',scrub.paused);scrub=nil
    end
    mp.commandv('script-message-to','primio_preview','hide');preview_visible=false
    press=nil;last_move=mp.get_time()
end
local function request_preview(target,vx)
    preview_target=target;preview_x=vx;preview_visible=true
    mp.commandv('script-message-to','primio_preview','preview',target,
        math.max(0,math.min(width*scale-240,vx*scale-120)),math.max(0,(height-156)*scale-135))
end
local function hide_episode_images()
    for id in pairs(episode_images)do mp.commandv('overlay-remove',id)end
    episode_images={}
end
local function open(name) panel=name;scroll=0;scroll_to_current=name=='episodes';if scroll_to_current then season=nil end;last_move=mp.get_time() end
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
local cues={}
mp.observe_property('sid','native',function() cues={} end)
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
    local py=ty-128
    local visible_images,requests={},{}
    local iw,ih=math.max(1,math.min(512,math.floor(tw*scale+.5))),math.max(1,math.min(512,math.floor(th*scale+.5)))
    artwork_clipping=true;artwork_holes={}
    scrim(a,true,185,.86);scrim(a,false,height*.74,1)
    rect(a,-width,-height,width*1.52,height*3,0,'100B08','35',0,math.min(width*.18,240))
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
        label(a,tx,sy,caption,19,4,active and accent or hover(tx-8,sy-23,124,46) and foreground or muted)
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
        local over=hover(ix,ty,tw,th+48)
        local loaded_image=false
        local duration=playing and mp.get_property_number('duration',0) or (item.duration or 0)
        local pos=playing and mp.get_property_number('time-pos',0) or (item.position or 0)
        local fraction=item.watched and 1 or duration>0 and pos/duration or 0
        if focused or over then rect(a,ix-3,ty-3,tw+6,th+6,14,focused and accent or foreground,'00')end
        if config.episodeImagePath and ((item.thumbnail and item.thumbnail~='') or (item.fallbackThumbnail and item.fallbackThumbnail~='')) then
            local path=config.episodeImagePath..'/episode-'..item.imageIndex..'-'..iw..'-'..ih..'.bgra'
            local info=utils.file_info(path)
            if info and info.size==iw*ih*4 then
                local id=16+i
                local rendered=episode_image(path,iw,ih,fraction)
                local stamp=rendered..':'..ix..':'..ty..':'..math.floor(fraction*iw)
                if episode_images[id]~=stamp then
                    mp.commandv('overlay-add',id,math.floor(ix*scale),math.floor(ty*scale),rendered,0,'bgra',iw,ih,iw*4)
                end
                visible_images[id]=stamp;loaded_image=true
                local cut=assdraw.ass_new()
                cut:round_rect_cw(ix,ty,ix+tw,ty+th,12,12)
                artwork_holes[#artwork_holes+1]=cut.text
            else requests[#requests+1]=item.imageIndex end
        end
        if not loaded_image then
            rect(a,ix,ty,tw,th,12,'281E17','00')
            icon(a,ix+tw/2,ty+th/2,'play',muted,26)
            if fraction>0 then rect(a,ix+12,ty+th-12,(tw-24)*math.min(1,fraction),3,1,item.watched and foreground or accent,'00')end
        end
        local title=string.format('%02d',item.episode or index)..'   '..(item.title or '')
        local suffix=playing and tr('Playing','En cours') or item.watched and '✓' or duration>0 and math.ceil(duration/60)..' min' or ''
        label(a,ix,ty+th+26,wrap(title,tw-(suffix=='' and 0 or 76),18,1)[1],18,4,focused and accent or nil)
        label(a,ix+tw,ty+th+26,suffix,14,6,playing and accent or muted)
        hits[#hits+1]={x=ix,y=ty,w=tw,h=th+48,action=function()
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
-- A quiet, high-contrast shortcut. Its thin accent follows the active segment.
local function shortcut(a,caption,y,progress,action)
    local w=math.min(width-56,math.max(190,math.min(324,78+#caption*8)))
    local x=width-w-28
    local over=hover(x,y,w,48)
    rect(a,x,y,w,48,24,over and '332B25' or '17110D',over and '17' or '35',over and 1 or .6)
    local ink='FFFFFF'
    icon(a,x+27,y+24,'skip',ink,22)
    label(a,x+48,y+24,wrap(caption,w-64,17,1)[1],17,4,ink,nil,true)
    if progress and progress>0 then rect(a,x+24,y+46,(w-48)*math.min(1,progress),2,1,ink,'40')end
    hits[#hits+1]={x=x,y=y,w=w,h=48,action=action}
end
local function render_panel(a)
    rect(a,0,0,width,height,0,'000000','80')
    local panel_width=({displays=480,speed=412})[panel] or 860
    local w=math.min(panel_width,width-48)
    local x=(width-w)/2
    local h=height-48
    if panel=='tracks' then
        local ac,sc=0,1
        for _,track in ipairs(mp.get_property_native('track-list',{}))do if track.type=='audio' then ac=ac+1 elseif track.type=='sub' then sc=sc+1 end end
        h=math.min(h,270+math.max(ac,sc)*52)
    elseif panel=='speed' then h=math.min(h,312)
    elseif panel=='style' then h=math.min(h,610)
    elseif panel=='info' then w=math.min(w,560);x=(width-w)/2;h=math.min(h,432)
    elseif panel=='subtitle-delay' then h=math.min(h,334+#cues*48)
    elseif panel=='displays' then h=math.min(h,102+math.max(1,#(config.displays or {}))*60) end
    local y=(height-h)/2
    if neo then relief(a,x,y,w,h,24,false) else
        rect(a,x-1,y-1,w+2,h+2,21,'433B33','00')
        rect(a,x,y,w,h,20,surface,'00')
    end
    local title=panel=='info' and tr('Stream information','Informations du flux') or panel=='displays' and tr('Playback screen','Écran de lecture') or panel=='style' and tr('Subtitle style','Style des sous-titres') or panel=='subtitle-delay' and tr('Subtitle delay','Décalage des sous-titres') or panel=='speed' and tr('Playback speed','Vitesse de lecture') or tr('Audio and subtitles','Audio et sous-titres')
    label(a,x+24,y+38,title,28,4,nil,'Barlow Condensed ExtraBold')
    icon_button(a,x+w-58,y+19,38,'close',function()panel=nil end)
    if not neo then rect(a,x+20,y+74,w-40,1,0,'FFFFFF','E2')end
    local top=y+84
    if panel=='info' then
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
        local count=math.max(1,math.floor((h-102)/60));scroll=math.max(0,math.min(scroll,math.max(0,#displays-count)))
        if #displays==0 then label(a,x+24,top,tr('No screen available','Aucun écran disponible'),18)end
        for i=1,count do local display=displays[i+scroll];if display then
            local name=tr('Screen {n}','Écran {n}'):gsub('{n}',tostring(i+scroll))..' · '..display.width..' × '..display.height
            local active,dy=display.name==current,top+(i-1)*60
            glass(a,x+20,dy,w-40,52,active)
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
    elseif panel=='tracks' then
        local col=(w-64)/2
        label(a,x+24,top,'Audio',20);label(a,x+40+col,top,tr('Subtitles','Sous-titres'),20)
        local tracks=mp.get_property_native('track-list',{})
        local audio,subs={},{{id='no',title=tr('Off','Désactivés'),selected=not mp.get_property_native('sub-visibility') or mp.get_property('sid')=='no'}}
        for _,track in ipairs(tracks) do if track.type=='audio' then audio[#audio+1]=track elseif track.type=='sub' then subs[#subs+1]=track end end
        local count=math.max(1,math.floor((h-260)/52)); scroll=math.max(0,math.min(scroll,math.max(#audio,#subs)-count))
        for c,list in ipairs({audio,subs}) do
            local cx=x+24+(c-1)*(col+16)
            for i=1,count do local track=list[i+scroll];if track then
                local name=track.title or track.lang or ((c==1 and 'Audio ' or tr('Subtitle ','Sous-titre '))..track.id)
                if track.lang and track.title then name=track.lang:upper()..' · '..track.title end
                button(a,cx,top+25+(i-1)*52,col,44,name,function()
                    mp.set_property(c==1 and 'aid' or 'sid',tostring(track.id))
                    mp.commandv('script-message-to','primio','remember-track',c==1 and 'audio' or 'sub',tostring(track.id))
                    if c==2 then mp.set_property_native('sub-visibility',track.id~='no') end
                end,track.selected)
            end end
        end
        local bottom=y+h-132
        button(a,x+24,bottom,col,44,tr('Embedded style','Style intégré'),function()forced=false;mp.set_property('sub-ass-override','no')end,not forced)
        button(a,x+40+col,bottom,col,44,tr('Primio style','Style Primio'),function()forced=true;mp.set_property('sub-ass-override','force')end,forced)
        button(a,x+24,bottom+58,col,44,tr('Style settings','Réglages du style'),function()open('style')end)
        button(a,x+40+col,bottom+58,col,44,tr('Subtitle delay','Décalage des sous-titres'),function()open('subtitle-delay')end)
    elseif panel=='subtitle-delay' then
        local delay=mp.get_property_number('sub-delay',0)
        local function adjust(amount) set_delay(delay+amount) end
        label(a,x+w/2,top+28,string.format('%+.1f s',delay),32,5)
        local bw=(w-60)/2
        button(a,x+24,top+68,bw,48,'− 0.5 s · '..tr('Earlier','Plus tôt'),function()adjust(-.5)end)
        button(a,x+36+bw,top+68,bw,48,'+ 0.5 s · '..tr('Later','Plus tard'),function()adjust(.5)end)
        button(a,x+24,top+130,w-48,44,tr('Reset','Réinitialiser'),function()set_delay(0)end)
        label(a,x+w/2,top+204,tr('A positive delay shows subtitles later.','Un décalage positif affiche les sous-titres plus tard.'),16,5)
        local position=mp.get_property_number('time-pos',0)
        for i,c in ipairs(cues) do
            if math.abs(position-c.start)<=60 then
                button(a,x+24,top+230+(i-1)*48,w-48,40,time(c.start)..'   '..c.text,function()
                    set_delay(position-c.start);panel=nil
                end)
            end
        end
    elseif panel=='speed' then
        for i,speed in ipairs({0.5,0.75,1,1.25,1.5,1.75,2}) do button(a,x+24+((i-1)%2)*((w-60)/2+12),top+math.floor((i-1)/2)*52,(w-60)/2,44,tostring(speed)..'×',function()mp.set_property_number('speed',speed);panel=nil end,mp.get_property_number('speed',1)==speed) end
    elseif panel=='style' then
        local previewColor=mp.get_property('sub-color','#FFFFFF'):gsub('#',''):sub(1,6)
        label(a,x+w/2,top+32,tr('Your next story starts here.','Votre prochaine histoire commence ici.'),mp.get_property_number('sub-font-size',40),5,previewColor:sub(5,6)..previewColor:sub(3,4)..previewColor:sub(1,2),mp.get_property('sub-font','Inter'))
        local fonts={'Inter','Georgia','Consolas'}
        if config.customFont and config.customFont.family then fonts[#fonts+1]=config.customFont.family end
        local rows={
            {tr('Size','Taille'),{'28','34','40','48','56'},function(v)set_style('sub-font-size',tonumber(v))end},
            {tr('Font','Police'),fonts,function(v)set_style('sub-font',v)end},
            {tr('Color','Couleur'),{tr('White','Blanc'),tr('Yellow','Jaune'),tr('Cream','Crème')},function(v)set_style('sub-color',v==tr('Yellow','Jaune') and '#FFE082' or v==tr('Cream','Crème') and '#E7E3C7' or '#FFFFFF')end},
            {tr('Outline','Contour'),{'0','1','2','3','4'},function(v)set_style('sub-border-size',tonumber(v))end},
            {tr('Background','Fond'),{tr('None','Aucun'),tr('Dark','Sombre')},function(v)set_style('sub-back-color',v==tr('Dark','Sombre') and '#99000000' or '#00000000')end}
        }
        for i,row in ipairs(rows) do local ry=top+85+(i-1)*78
            label(a,x+24,ry,row[1],16);local bw=(w-48-(#row[2]-1)*10)/#row[2]
            for j,value in ipairs(row[2]) do button(a,x+24+(j-1)*(bw+10),ry+18,bw,42,value,function()row[3](value)end) end
        end
    end
end
local pip=false
local pip_panscan=0
local function unfinished()
    local pos,duration=mp.get_property_number('time-pos',0),mp.get_property_number('duration',0)
    if not loaded or duration<=0 or pos/duration>=0.99 or mp.get_property_native('eof-reached') then return false end
    for _,s in ipairs(config.skipSegments or {}) do
        if s.kind=='outro' and not cancelled_segments[s.start] and s.start>=0 and s['end']>s.start and s['end']<=duration and pos>=s.start and
            (not s.episodeLength or s.episodeLength==0 or math.abs(duration-s.episodeLength)<math.max(10,duration*.03)) then return false end
    end
    return true
end
local function restore_player()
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
    mp.set_property('geometry',string.format('480x%d-24-24',math.floor(480/aspect+.5)))
    local video_width=mp.get_property_number('video-out-params/dw',mp.get_property_number('video-params/dw',0))
    if video_width>0 then mp.set_property_number('window-scale',480/video_width)end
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
    double_up=true
    if x>=width/3 and x<=width*2/3 then
        mp.commandv('cycle','pause')
        last_move=mp.get_time()
        render()
    else
        jump(x>width/2)
    end
end)
local party=config.party and dofile(mp.find_config_file('primio-party.lua'))({
    hover=hover,tr=tr,rect=rect,label=label,button=button,icon=icon_button,wrap=wrap,shorten=shorten,glyph=icon,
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
local function render()
    sync_gallery_keys()
    if party and party.waiting() and panel~='party' then open('party')end
    if party and (panel~='party' or pip) then party.blur()end
    local rw,rh=mp.get_osd_size();if rw<=0 or rh<=0 then return end
    -- Keep desktop controls close to their physical size from 720p through
    -- 1080p. Increase them gently on large screens, with the same hit geometry.
    scale=pip and math.min(1,rw/360,rh/200) or math.max(rh/1200,math.min(1,rh/720))
    width,height=rw/scale,rh/scale
    pointer_x,pointer_y=mp.get_mouse_pos()
    pointer_x,pointer_y=pointer_x/scale,pointer_y/scale
    hits={};artwork_holes={}
    local a=assdraw.ass_new()
    local buffering=not loaded or (not scrub and mp.get_property_native('paused-for-cache',false))
    if panel~='episodes' or pip then hide_episode_images()end
    if preview_visible and (buffering or panel or pip or (mp.get_time()-last_move>=3 and not mp.get_property_native('pause'))) then mp.commandv('script-message-to','primio_preview','hide');preview_visible=false end
    publish_state('user-data/primio/ui',{loading=buffering,panel=panel or '',season=season,selectedVideoId=panel=='episodes' and ((groups[season] or {})[selected] or {}).id or nil,scale=scale,material=neo and 'neumorphic' or 'glass',nextOffered=next_offer,fullscreen=mp.get_property_native('fullscreen'),pip=pip,scrubbing=scrub~=nil,seekTarget=scrub and scrub.target or nil})
    if pip then
        hide_logo()
        if mp.get_time()-last_move<3 then
            scrim(a,true,math.min(96,height*.5),.72)
            icon_button(a,12,12,34,'close',function()mp.commandv('quit')end)
            icon_button(a,width-46,12,34,'expand',restore_player)
            icon_button(a,width/2-23,height/2-23,46,mp.get_property_native('pause') and 'play' or 'pause',function()mp.commandv('cycle','pause')end)
        end
    elseif panel=='party' and party then hide_logo();party.draw(a,width,height)
    elseif buffering then loading(a)
    else
        hide_logo()
        if panel=='episodes' then render_episodes(a,party)
        elseif panel then render_panel(a)
        elseif scrub or mp.get_time()-last_move<3 or mp.get_property_native('pause') then
            scrim(a,false,math.min(250,height*.34),.90)
            if not scrub then
                scrim(a,true,math.min(218,height*.3),.92)
                icon_button(a,28,22,42,'back',leave_player,true)
                icon_button(a,80,22,42,'close',function()mp.commandv('quit')end,true)
                local series=#(config.episodes or {})>0
                local full=width>=680
                local space=series and 86 or 28
                if party and party.active() then
                    if series then rect(a,width-82,32,1,22,0,foreground,'AB')end
                    icon_button(a,width-space-48,19,48,'chat',party.open)
                    if party.unread() then rect(a,width-space-18,27,9,9,4.5,accent,'00')end
                    local picker_width=party.picker(a,width-space-111)
                    icon_button(a,width-space-106,19,48,picker_width>0 and 'close' or 'react',party.quick)
                    space=space+116+picker_width
                end
                if width-146-space>65 then heading(a,146,width-146-space,full)end
                if series then icon_button(a,width-72,19,48,'episodes',function()open('episodes')end)end
                local cy=width>=820 and height-48 or height/2
                icon_button(a,width/2-106,cy-23,46,(config.seekBackward or 10)==10 and 'rewind10' or 'rewind',function()jump(false)end,true)
                icon_button(a,width/2-30,cy-30,60,mp.get_property_native('pause') and 'play' or 'pause',function()mp.commandv('cycle','pause')end)
                icon_button(a,width/2+60,cy-23,46,(config.seekForward or 10)==10 and 'forward10' or 'forward',function()jump(true)end,true)
            end
            local pos,duration=mp.get_property_number('time-pos',0),mp.get_property_number('duration',0)
            if scrub then pos=scrub.target end
            video_time(a,28,height-108,time(pos),1)
            if not scrub then
                video_time(a,width-28,height-108,'−'..time(duration-pos),3)
                if width>=970 and duration>pos then
                    local finish=tr('Ends at','Fin à')..' '..os.date('%H:%M',os.time()+math.floor((duration-pos)/math.max(.1,mp.get_property_number('speed',1))))
                    icon(a,width-352,height-48,'clock',accent,18)
                    label(a,width-334,height-48,finish,16,4)
                    rect(a,width-205,height-59,1,22,0,foreground,'AB')
                end
            end
            local y,w=height-100,width-56;local fill=duration>0 and math.min(1,pos/duration)*w or 0
            if neo then
                relief(a,28,y-1,w,9,4,true)
                if fill>1 then rect(a,28,y,fill,7,3,accent,'00')end
                relief(a,19+fill,y-5.5,18,18,9,false)
                rect(a,22+fill,y-2.5,12,12,6,foreground,'00')
            else
                local over=scrub or hover(22,y-12,w+12,30)
                local bar=over and 8 or 5
                local top=y+2-bar/2
                rect(a,28,top,w,bar,bar/2,'FFFFFF','AC')
                local cache=mp.get_property_number('demuxer-cache-time',0)
                if cache>pos and duration>0 then rect(a,28,top,math.min(w,cache*w/duration),bar,bar/2,'FFFFFF','99') end
                if fill>1 then rect(a,28,top,fill,bar,math.min(fill,bar)/2,accent,'00')end
                if over then rect(a,15+fill,y-11,26,26,13,accent,'A4')end
                rect(a,26+fill,y-6,4,16,2,foreground,'00')
            end
            hits[#hits+1]={x=22,y=y-12,w=w+12,h=30,timeline=true,action=function(mx)if duration>0 then mp.commandv('seek',math.max(0,math.min(1,(mx-28)/w))*duration,'absolute+exact')end end}
            if preview_visible then
                rect(a,preview_x-4,y-2,8,11,4,'FFFFFF','50')
                local px=math.max(60,math.min(width-60,preview_x))
                glass(a,px-44,y-45,88,30,false);label(a,px,y-30,time(preview_target),17,5)
            end
            if not scrub then
                local bottom=height-69
                icon_button(a,28,bottom,42,'source',function()mp.commandv('script-message-to','primio','episode',config.currentVideoId)end)
                icon_button(a,80,bottom,42,'screen',function()open('displays')end)
                if width>=360 then
                    icon_button(a,132,bottom,42,mp.get_property_native('mute') and 'mute' or 'volume',function()mp.commandv('cycle','mute')end)
                    local vx,vw=186,math.min(100,width/2-320)
                    if vw>32 then
                        rect(a,vx,height-50,vw,4,2,'FFFFFF','AA')
                        local amount=math.min(1,mp.get_property_number('volume',0)/100)*vw
                        if amount>0 then rect(a,vx,height-50,amount,4,2,'FFFFFF','00')end
                        if hover(vx,height-66,vw,36)then rect(a,vx+amount-5,height-53,10,10,5,'FFFFFF','00')end
                        hits[#hits+1]={x=vx,y=height-66,w=vw,h=36,action=function(mx)mp.set_property_number('volume',100*(mx-vx)/vw)end}
                    end
                end
                if width>=400 then icon_button(a,width-174,bottom,42,'info',function()open('info')end) end
                icon_button(a,width-122,bottom,42,'speed',function()open('speed')end)
                icon_button(a,width-70,bottom,42,'subtitles',function()open('tracks')end)
            end
        end
    end
    if speed_before_hold and not panel and not pip then
        rect(a,width/2-46,76,92,34,17,'161310','19')
        label(a,width/2,93,'>>  2×',17,5,foreground,nil,true)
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
    local can_show=not buffering and not panel and not pip and not scrub
    local warning=can_show and countdown_key~='' and not segment
    local x,y=width-76,height-180
    if warning then
        glass(a,x,y,48,48,false)
        a:new_event();a:append('{\\an7\\pos(0,0)\\bord0\\shad0\\1c&HF3F2E9&}');a:draw_start()
        local sweep=math.max(1,math.ceil(90*(1-countdown_elapsed/3)))
        for i=1,sweep do
            local from=-math.pi/2+(i-1)/90*2*math.pi;local to=-math.pi/2+i/90*2*math.pi
            a:move_to(x+24+20*math.cos(from),y+24+20*math.sin(from));a:line_to(x+24+22*math.cos(from),y+24+22*math.sin(from))
            a:line_to(x+24+22*math.cos(to),y+24+22*math.sin(to));a:line_to(x+24+20*math.cos(to),y+24+20*math.sin(to))
        end
        a:draw_stop();label(a,x+24,y+24,tostring(math.max(1,math.ceil(3-countdown_elapsed))),18,5)
        local key=countdown_key
        hits[#hits+1]={x=x,y=y,w=48,h=48,action=function()
            if key=='next' then cancelled_next=true else local start=tonumber(key:match(':(.+)$'));if start then cancelled_segments[start]=true end end
            mp.commandv('script-message-to','primio','cancel-skip',key)
        end}
    elseif can_show and next_available and (not party or party.canAdvance()) then
        shortcut(a,tr('Next episode','Épisode suivant'),y,nil,function()next_offer=false;mp.commandv('script-message-to','primio','next')end)
    elseif can_show and segment then
        shortcut(a,segment.label or (segment.kind=='outro' and tr('Skip credits','Passer le générique') or segment.kind=='recap' and tr('Skip recap','Passer le récap') or tr('Skip intro','Passer l’intro')),y,(pos-segment.start)/(segment['end']-segment.start),function()skipped_segments[segment.start]=true;mp.commandv('seek',segment['end'],'absolute+exact')end)
    end
    publish_state('user-data/primio/countdown',{key=countdown_key,elapsed=countdown_elapsed,visible=warning,segment=segment and segment.kind or '',position=pos})
    if party and not pip and (not panel or panel=='party') then party.bubbles(a,width,height) end
    local clip=#artwork_holes>0 and '{\\iclip(1,'..table.concat(artwork_holes,' ')..')}' or ''
    local content=a.text:gsub('{PRIMIO_ARTWORK_CLIP}',function()return clip end)
    if overlay.res_x~=width or overlay.res_y~=height or overlay.data~=content then
        overlay.res_x=width;overlay.res_y=height;overlay.data=content;overlay:update()
    end
end
mp.add_forced_key_binding('mouse_move','primio-move',function()
 last_move=mp.get_time()
 local mx,my=mp.get_mouse_pos();local vx,vy=mx/scale,my/scale
 if scrub and scrub.timeline then
  scrub.target=math.max(0,math.min(1,(vx-28)/(width-56)))*math.max(0,mp.get_property_number('duration',0)-.001)
  request_preview(scrub.target,math.max(28,math.min(width-28,vx)))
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
   request_preview(scrub.target,math.max(28,math.min(width-28,vx)))
   render();return
  end
 end
 if not pip and not panel and loaded and vy>=height-116 and vy<=height-84 and vx>=28 and vx<=width-28 then
  local duration=mp.get_property_number('duration',0)
  if duration>0 then
   local target=math.max(0,math.min(1,(vx-28)/(width-56)))*duration
   request_preview(target,vx)
  end
 elseif preview_visible then mp.commandv('script-message-to','primio_preview','hide');preview_visible=false end
end)
mp.add_key_binding('z','primio-fit',function()local fill=mp.get_property_number('panscan',0)==0;mp.set_property_number('panscan',fill and 1 or 0);mp.osd_message(fill and tr('Fill screen','Remplir l’écran') or tr('Fit screen','Ajuster à l’écran'))end)
mp.add_key_binding('Ctrl+m','primio-displays',function()if not pip then open('displays')end end)
mp.add_forced_key_binding('MBTN_LEFT','primio-click',function(event)
    local mx,my=mp.get_mouse_pos();mx=mx/scale;my=my/scale
    local function hit_at()
        for _,hit in ipairs(hits)do if mx>=hit.x and mx<=hit.x+hit.w and my>=hit.y and my<=hit.y+hit.h then return hit end end
    end
    if event.event=='down' then
        press={x=mx,y=my,at=mp.get_time(),position=mp.get_property_number('time-pos',0),hit=hit_at()}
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
            scrub={timeline=true,target=math.max(0,math.min(1,(mx-28)/(width-56)))*math.max(0,mp.get_property_number('duration',0)-.001),paused=mp.get_property_native('pause')}
            mp.set_property_native('pause',true);request_preview(scrub.target,mx);render()
        end
    elseif event.event=='up' then
        if stop_hold() then press=nil
        elseif scrub then end_scrub(true)
        elseif double_up then double_up=false;press=nil
        elseif press then
            local hit=hit_at()
            if math.abs(mx-press.x)<12 and math.abs(my-press.y)<12 then
                if hit and press.hit then hit.action(mx,my)
                elseif not panel and not pip and mp.get_time()-seek_feedback_at<.7 and (mx<width/3 or mx>width*2/3) and (seek_feedback>0)==(mx>width/2) then jump(mx>width/2)end
            end
            press=nil
        end
        last_move=mp.get_time();render()
    elseif event.event=='press' then
        local hit=hit_at();if hit then hit.action(mx,my)elseif not panel and not pip and mp.get_time()-seek_feedback_at<.7 and (mx<width/3 or mx>width*2/3) and (seek_feedback>0)==(mx>width/2)then jump(mx>width/2)end;last_move=mp.get_time();render()
    end
end,{complex=true})
mp.add_forced_key_binding('ESC','primio-close',function()if panel=='party' then party.escape() elseif scrub then end_scrub(false)elseif panel then panel=nil else leave_player()end end)
mp.add_forced_key_binding('WHEEL_UP','primio-wheel-up',function()if panel=='party' then party.wheel(-1) elseif panel=='episodes' then move_selection(-1) elseif panel then scroll=math.max(0,scroll-1)else mp.commandv('add','volume',5)end end)
mp.add_forced_key_binding('WHEEL_DOWN','primio-wheel-down',function()if panel=='party' then party.wheel(1) elseif panel=='episodes' then move_selection(1) elseif panel then scroll=scroll+1 else mp.commandv('add','volume',-5)end end)
mp.add_key_binding('i','primio-info',function()if panel=='info' then panel=nil else open('info')end end)
mp.add_key_binding('a','primio-tracks',function()open('tracks')end)
mp.register_script_message('close',function()panel=nil end)
mp.register_script_message('open',function(name)open(name=='info' and 'info' or name=='episodes' and 'episodes' or name=='style' and 'style' or name=='subtitle-delay' and 'subtitle-delay' or name=='speed' and 'speed' or 'tracks')end)
mp.register_script_message('next-offer',function()next_offer=true end)
mp.register_script_message('inferred-watched',function(raw)for _,change in ipairs(utils.parse_json(raw) or {})do for _,ep in ipairs(config.episodes or {})do if ep.id==change.videoId then ep.watched=true end end end end)
mp.register_event('start-file',function()stop_hold();press=nil;loaded=false end)
mp.register_event('playback-restart',function()loaded=true;last_move=mp.get_time()end)
mp.register_event('shutdown',function()hide_logo();hide_episode_images()end)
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
