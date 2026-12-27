-- Native chat and ready room. No invitation, token or media source reaches this panel.
local mp,utils=require 'mp',require 'mp.utils'
return function(ui)
    local tr,rect,label,button=ui.tr,ui.rect,ui.label,ui.button
    local accent,muted=ui.accent,ui.muted
    local view,history,notices={}, {}, {}
    local chat,typing,draft,offset,confirm=false,false,'',0,nil
    local pattern='[%z\1-\127\194-\244][\128-\191]*'
    local seq,unread,quick_until=0,false,0
    local reactions={'❤️','😂','😮','😢','👏','🔥'}
    local allowed,glyphs={},{}
    for _,emoji in ipairs(reactions)do allowed[emoji]=true;glyphs[emoji]=emoji:gsub('\239\184\143','') end
    local floaters,seen,seen_order={}, {}, {}
    local float_sequence=0
    local function send(action,target,emoji)
        seq=seq+1
        mp.set_property_native('user-data/primio/party-command',{
            action=action,seq=seq,target=target,text=action=='chat' and draft or nil,emoji=action=='react' and emoji or nil
        })
        confirm=nil
    end
    local function submit()
        if draft:match('%S') then send('chat');draft='';offset=0 end
    end
    local function append(s)
        if not s or s:find('%c') then return end
        local n=0
        for c in (draft..s):gmatch(pattern)do n=n+(#c==4 and 2 or 1)end
        if n<=240 then draft=draft..s end
    end
    local function focus(on)
        if typing==on then return end
        typing=on
        for _,id in ipairs({'char','backspace','send','space','shift-enter','left','right','up','down'}) do
            mp.remove_key_binding('party-'..id)
        end
        if not on then return end
        mp.add_forced_key_binding('ANY_UNICODE','party-char',function(e)
            if e.event~='up' then append(e.key_text) end
        end,{complex=true,repeatable=true})
        mp.add_forced_key_binding('SPACE','party-space',function()append(' ')end,{repeatable=true})
        mp.add_forced_key_binding('BS','party-backspace',function() draft=draft:gsub(pattern..'$','') end,{repeatable=true})
        mp.add_forced_key_binding('ENTER','party-send',submit)
        mp.add_forced_key_binding('Shift+ENTER','party-shift-enter',submit)
        for _,key in ipairs({'left','right','up','down'}) do
            mp.add_forced_key_binding(key:upper(),'party-'..key,function()end)
        end
    end
    local expanded,choosing=nil,false
    local function switch(to_chat)
        expanded=nil;choosing=false
        quick_until=0
        if to_chat then unread=false end
        chat=to_chat;offset=0;confirm=nil;focus(to_chat)
    end
    local function notice(name,text)
        unread=true
        notices[#notices+1]={name=name,text=text,until_time=mp.get_time()+4}
        if #notices>2 then table.remove(notices,1) end
    end
    local function clear_floats()
        floaters={}
    end
    local function reset_reactions()
        floaters={};seen={};seen_order={};float_sequence=0
    end
    local function remember_reaction(id)
        local key=tostring(id)
        if seen[key] then return false end
        seen[key]=true;seen_order[#seen_order+1]=key
        if #seen_order>128 then local old=table.remove(seen_order,1);seen[old]=nil end
        return true
    end
    local function receive_reactions(list,reduce)
        if type(list)~='table' then return end
        local now=mp.get_time()
        for _,item in ipairs(list)do
            if type(item)=='table' and type(item.id)=='number' and type(item.emoji)=='string' and allowed[item.emoji] and remember_reaction(item.id) then
                if not view.waiting then
                    if #floaters>=6 then table.remove(floaters,1) end
                    float_sequence=float_sequence+1
                    floaters[#floaters+1]={emoji=glyphs[item.emoji],at=now,slot=float_sequence,duration=reduce and 1.8 or 2.4}
                end
            end
        end
    end
    local function message(raw)
        local data=utils.parse_json(raw)
        if not data then return end
        if data.closed then
            mp.set_property_native('user-data/primio/party-ended',true)
            view={closed=true};draft='';history={};notices={};reset_reactions();switch(false);ui.close()
            notice('Watch Party',tr('Party ended','Séance terminée'))
        elseif data.error then
            notice('Watch Party',tr('Could not complete the action. Check the message or connection.','Action impossible. Vérifiez le message ou la connexion.'))
        elseif data.offline then
            view.offline=true
        else
            local old=view
            data.canAdvance=data.canAdvance==true
            data.reduceMotion=data.reduceMotion==true
            view=data
            if view.waiting then clear_floats() end
            history=data.messages or history
            if view.waiting and not old.waiting and not ui.opened() then switch(false);ui.open() end
            if old.waiting and not view.waiting and ui.opened() and not chat then ui.close() end
            if not (ui.opened() and chat) then
                for _,m in ipairs(data.notices or {}) do notice(m.name,m.text) end
            end
            receive_reactions(data.reactions,data.reduceMotion)
        end
    end
    mp.register_script_message('primio-party',message)
    local function open()
        if view.closed then return end
        ui.open();switch(not view.waiting)
    end
    mp.add_key_binding('t','primio-chat',function()
        if not view.closed then ui.open();switch(true) end
    end)
    local function avatar(a,x,y,name,size)
        local tint=({'ACBFFF','FFDDAB','FFBDE0','B5D96D'})[(name:byte(1) or 0)%4+1]
        rect(a,x-size/2-1,y-size/2-1,size+2,size+2,size/2+1,'110B07','00')
        rect(a,x-size/2,y-size/2,size,size,size/2,tint,'00')
        label(a,x,y,(name:match(pattern) or '?'):upper(),math.floor(size*.48),5,'17130F',nil,true)
        return tint
    end
    local function roster(a,right,cy)
        local users=view.participants or {}
        local x=right-28-math.min(3,#users)*26
        for i=1,math.min(3,#users)do avatar(a,x+14+(i-1)*26,cy,users[i].name,34)end
        ui.glyph(a,right-10,cy,'chevron',nil,17)
        ui.hit(x-6,cy-24,right-x+12,48,function()ui.open();switch(false);expanded=nil end)
    end
    local function link(a,x,y,w,caption,color,action)
        label(a,x+7,y,caption,17,4,ui.blend(color or 'FAF9F7','FFFFFF',ui.fade(x,y-20,w,40)),nil,true)
        ui.hit(x,y-20,w,40,action)
    end
    local function people(a,x,y,w,h)
        local count=#(view.participants or {})
        local row=70
        local slots=math.max(1,math.floor((h-(expanded and 48 or 0))/row))
        offset=math.max(0,math.min(offset,count-slots))
        for i=offset+1,math.min(count,offset+slots)do
            local p=view.participants[i]
            local color=p.host or p.control
            local status=p.state=='ready' and tr('Ready','Prêt') or p.state=='loading' and tr('Loading','Chargement') or tr('Choosing a source','Choix de la source')
            local role=p.host and tr('Host','Hôte') or ''
            if p.control then role=role..(p.host and ' · ' or '')..tr('In control','Contrôle') end
            if p.rtt then status=status..' · '..p.rtt..' ms' end
            local can_give=view.host and p.eligible and not p.control and (p.host or p.state=='ready')
            avatar(a,x+22,y+35,p.name,43)
            rect(a,x+33,y+46,11,11,5.5,p.rtt and (p.rtt<120 and '92DCBB' or p.rtt<300 and accent or 'FF9882') or muted,'00')
            label(a,x+58,y+24,ui.shorten(p.name..(view.me==p.id and ' · '..tr('You','Vous') or ''),math.floor((w-124)/10)),19,4,nil,nil,true)
            label(a,x+58,y+47,ui.shorten((role~='' and role..' · ' or '')..status,math.floor((w-126)/8)),15,4,color and accent or muted)
            if can_give or (view.host and not p.host)then
                label(a,x+w-23,y+35,'•••',20,5,expanded==p.id and accent or muted)
                ui.hit(x+w-50,y+10,50,50,function()
                    if expanded==p.id then expanded=nil else expanded=p.id end
                    confirm=nil
                end)
                if expanded==p.id then
                    if can_give then link(a,x+51,y+90,w-172,p.host and tr('Take back control','Reprendre le contrôle') or tr('Give control','Donner le contrôle'),accent,function()send('control',p.id);expanded=nil end)end
                    if not p.host then link(a,x+w-108,y+90,108,confirm==p.id and tr('Confirm','Confirmer') or tr('Remove','Retirer'),'8C94FF',function()
                        if confirm==p.id then send('kick',p.id);expanded=nil else confirm=p.id end
                    end)end
                    y=y+48
                end
            end
            y=y+row
        end
    end
    local colors={['❤']='7271FF',['😂']='69DBFF',['😮']='73DFFF',['😢']='FFBE8C',['👏']='7FCBFF',['🔥']='4991FF'}
    local function emoji(a,cx,cy,glyph,size,alpha,scale)
        a:new_event()
        a:append(string.format('{\\an5\\pos(%.2f,%.2f)\\fnSegoe UI Emoji\\fs%d\\bord0\\shad0\\1c&H%s&\\alpha&H%s&\\fscx%.1f\\fscy%.1f}%s',
            cx,cy,size,colors[glyph] or 'FFFFFF',alpha or '00',(scale or 1)*100,(scale or 1)*100,glyph))
    end
    local function palette(a,x,y,w)
        local bw=(w-30)/6
        for i,value in ipairs(reactions)do
            local bx=x+(i-1)*(bw+6)
            ui.hit(bx,y,bw,42,function()send('react',nil,value);quick_until=0;choosing=false end)
            local t=ui.fade(bx,y,bw,42)
            emoji(a,bx+bw/2,y+21,glyphs[value],view.reduceMotion and 29 or math.floor(29+9*t),'00',1)
            if t>0 then rect(a,bx+bw/2-6,y+42,12,2,1,ui.accent,ui.blend('FF','00',t))end
        end
    end
    local function discussion(a,x,y,w,h)
        local lines={}
        for _,m in ipairs(history) do
            lines[#lines+1]={text=ui.shorten(m.name,29),author=true,sent=m.sentAt}
            for _,line in ipairs(ui.wrap(m.text,w-68,18,30))do lines[#lines+1]={text=line} end
            lines[#lines+1]={text=''}
        end
        local max=math.max(0,math.floor(h/24))
        offset=math.max(0,math.min(offset,#lines-max))
        for i=math.max(1,#lines-offset-max+1),#lines-offset do
            local line=lines[i]
            if line.author then
                local tint=avatar(a,x+21,y+24,line.text,40)
                label(a,x+56,y+10,line.text,16,4,tint,nil,true)
                if type(line.sent)=='number' then label(a,x+w-6,y+10,os.date('%H:%M',math.floor(line.sent/1000)),14,6,muted)end
            else label(a,x+56,y+10,line.text,18,4)end
            y=y+24
        end
        if #lines==0 then label(a,x+w/2,y+math.max(11,max*11),tr('No messages yet','Aucun message pour le moment'),17,5,muted) end
    end
    local function draw(a,width,height)
        local waiting=view.waiting
        local w=math.min(width-32,waiting and 580 or 536)
        local h=math.min(height-32,waiting and not chat and 270+math.max(1,view.count or 0)*70 or 740)
        local x=waiting and (width-w)/2 or width-w-16
        local y=(height-h)/2
        if not waiting then ui.bounds(x,y,w,h)end
        if waiting then
            rect(a,0,0,width,height,0,'000000','60')
            rect(a,x,y,w,h,22,ui.surface,'04','1')
        else
            rect(a,x-56,-400,w+560,height+800,0,'000000','92',0,124)
            rect(a,x-24,-270,w+400,height+540,0,'000000','D0',0,70)
        end
        x=x+20;y=y+16;w=w-40
        ui.icon(a,x+w-42,y-1,42,'close',function()if waiting then mp.commandv('quit')else switch(false);ui.close()end end)
        if chat then roster(a,x+w-55,y+20)
        else ui.icon(a,x-8,y,42,waiting and 'chat' or 'back',function()switch(true)end)end
        local tx=chat and x or x+46
        local heading=chat and 'WATCH PARTY' or string.upper(tr('Participants','Participants'))..'  '..(view.count or 0)
        label(a,tx,y+(chat and 9 or 20),heading,32,4,nil,'Barlow Condensed ExtraBold')
        if chat or waiting then
            local caption=view.offline and tr('Reconnecting…','Reconnexion…') or waiting and tr('Waiting for participants','En attente des participants') or tr('Playback synced','Lecture synchronisée')
            if waiting and not chat then caption=(view.readyCount or 0)..' / '..(view.count or 0)..' '..tr('ready','prêts')..'   ·   '..caption end
            rect(a,tx,y+(chat and 32 or 47),8,8,4,waiting and accent or 'BED762','00')
            label(a,tx+15,y+(chat and 36 or 51),caption,15,4,muted)
        end
        y=y+(waiting and 75 or 59)
        rect(a,x,y,w,1,0,muted,'A4')
        if waiting then
            local filled=w*(view.readyCount or 0)/math.max(1,view.count or 0)
            if filled>3 then rect(a,x,y,filled,3,1,accent,'00')end
        end
        y=y+12
        local by=(height+h)/2-72
        if chat then
            local picker=choosing and not waiting
            discussion(a,x,y,w,math.max(0,by-y-(picker and 62 or 12)))
            if picker then palette(a,x,by-54,w)end
            rect(a,x,by,w,52,26,'EEE9E5','E7',.6)
            if not waiting then ui.icon(a,x+4,by+4,44,choosing and 'close' or 'react',function()choosing=not choosing end)end
            local chars={}
            for ch in draft:gmatch(pattern)do chars[#chars+1]=ch end
            local value=draft=='' and tr('Write a message…','Écrire un message…') or table.concat(chars,'',math.max(1,#chars-math.floor((w-148)/15)))
            label(a,x+54,by+26,value..(typing and '│' or ''),17,4,draft=='' and muted or nil)
            ui.hit(x+50,by,w-105,52,function()focus(true)end)
            rect(a,x+w-46,by+6,40,40,20,accent,'00')
            ui.glyph(a,x+w-26,by+26,'send','100B08',23)
            ui.hit(x+w-50,by,50,52,submit)
        else
            people(a,x,y,w,by-y-12)
            rect(a,x,by-8,w,1,0,muted,'B4')
            link(a,x,by+24,w*.44,tr('Leave party','Quitter la séance'),'8C94FF',function()mp.commandv('quit')end)
            if view.canAdvance==true then
                link(a,x+w-193,by+24,193,tr('Next episode','Épisode suivant'),accent,function()send('next')end)
            end
        end
    end
    local function bubbles(a,width,height)
        local now=mp.get_time()
        while notices[1] and notices[1].until_time<now do table.remove(notices,1) end
        for i=#floaters,1,-1 do
            if now-floaters[i].at>=floaters[i].duration then table.remove(floaters,i) end
        end
        local w=math.min(340,width*.42)
        local x=width-w-20
        local total=0
        for _,v in ipairs(notices) do
            v.lines=ui.wrap(v.text,w-72,19,2);v.h=37+23*#v.lines;total=total+v.h+10
        end
        local y=(height-total)/2
        for _,v in ipairs(notices)do
            local index=(v.name:byte(1) or 0)%3+1
            local tint=({'ACBFFF','FFDDAB','FFBDE0'})[index]
            rect(a,x-18,y-6,w+76,v.h+14,22,'0C0903','4F',0,20)
            rect(a,x+3,y+7,38,38,19,tint,'00')
            label(a,x+22,y+26,v.name:match(pattern) or '?',19,5,'17130F',nil,true)
            label(a,x+54,y+15,ui.shorten(v.name,26),16,4,tint,nil,true)
            for i,line in ipairs(v.lines)do label(a,x+54,y+16+i*23,line,19,4,ui.foreground or 'FAF9F7',nil,true)end
            ui.hit(x,y,w,v.h,function()if not view.closed then ui.open();switch(true)end end)
            y=y+v.h+8
        end
        local lane=62
        local base=height-230
        for _,f in ipairs(floaters)do
            local t=math.min(1,math.max(0,now-f.at)/f.duration)
            local alpha,scale,cy=0,1,base-(f.slot%2)*8
            if f.duration>2 then
                alpha=math.floor(math.max(0,(t-.62)/.38)*255+.5)
                scale=1+.08*math.sin(math.pi*t)
                cy=cy-64*t
            end
            local hex=string.format('%02X',math.max(0,math.min(255,alpha)))
            local cx=math.max(34,math.min(width-34,lane+(f.slot%3)*42))
            emoji(a,cx,cy,f.emoji,35,hex,scale)
        end
    end
    return {
        draw=draw,open=open,bubbles=bubbles,roster=roster,
        unread=function()return unread end,
        quick=function()quick_until=(quick_until>mp.get_time() or view.waiting) and 0 or mp.get_time()+3 end,
        picker=function(a,right)
            if view.waiting or mp.get_time()>=quick_until then return 0 end
            local w=math.min(right-140,300)
            if w<214 then palette(a,math.max(12,right-264),78,264);return 1 end
            palette(a,right-w,34,w)
            return w
        end,
        canChoose=function()return view.closed or view.canChoose==true end,
        waiting=function()return view.waiting end,
        active=function()return not view.closed end,
        canAdvance=function()return view.closed or view.canAdvance==true end,
        blur=function()focus(false)end,
        escape=function()if choosing then choosing=false elseif chat and view.waiting then switch(false)elseif not chat and not view.waiting then switch(true)elseif not view.waiting then switch(false);ui.close()end end,
        wheel=function(n)offset=math.max(0,offset+(chat and -3*n or n))end,
        title=function()return tr('Chat','Discussion')..' · '..(view.count or 1)end
    }
end
