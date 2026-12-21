-- Native chat and ready room. No invitation, token or media source reaches this panel.
local mp,utils=require 'mp',require 'mp.utils'
return function(ui)
    local tr,rect,label,button=ui.tr,ui.rect,ui.label,ui.button
    local accent,muted=ui.accent,ui.muted
    local view,history,notices={}, {}, {}
    local chat,typing,draft,offset,confirm=false,false,'',0,nil
    local pattern='[%z\1-\127\194-\244][\128-\191]*'
    local seq=0
    local function send(action,target)
        seq=seq+1
        mp.set_property_native('user-data/primio/party-command',{
            action=action,seq=seq,target=target,text=action=='chat' and draft or nil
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
    local function switch(to_chat)
        chat=to_chat;offset=0;confirm=nil;focus(to_chat)
    end
    local function notice(name,text)
        notices[#notices+1]={name=name,text=text,until_time=mp.get_time()+4}
        if #notices>3 then table.remove(notices,1) end
    end
    local function message(raw)
        local data=utils.parse_json(raw)
        if not data then return end
        if data.closed then
            view={closed=true};draft='';history={};notices={};switch(false);ui.close()
            notice('Watch Party',tr('Party ended','Séance terminée'))
        elseif data.error then
            notice('Watch Party',tr('Could not complete the action. Check the message or connection.','Action impossible. Vérifiez le message ou la connexion.'))
        elseif data.offline then
            view.offline=true
        else
            local old=view
            view=data
            history=data.messages or history
            if view.waiting and not old.waiting and not ui.opened() then switch(false);ui.open() end
            if old.waiting and not view.waiting and ui.opened() and not chat then ui.close() end
            if not (ui.opened() and chat) then
                for _,m in ipairs(data.notices or {}) do notice(m.name,m.text) end
            end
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
    local function people(a,x,y,w,h)
        local count=#(view.participants or {})
        local row=math.min(70,math.floor(h/math.max(1,count)))
        row=math.max(60,row)
        offset=math.max(0,math.min(offset,count-math.floor(h/row)))
        for i=offset+1,math.min(count,offset+math.floor(h/row))do
            local p=view.participants[i]
            local color=p.state=='ready' and accent or muted
            local status=p.state=='ready' and tr('Ready','Prêt') or p.state=='loading' and tr('Loading','Chargement') or tr('Choosing a source','Choix de la source')
            local role=p.host and tr('Host','Hôte') or ''
            if p.control then role=role..(p.host and ' · ' or '')..tr('In control','Contrôle') end
            local can_give=view.host and p.eligible and not p.control and (p.host or p.state=='ready')
            local space=w-(can_give and 208 or 0)-(view.host and not p.host and 96 or 0)
            rect(a,x,y+row/2-4,8,8,4,color,'00')
            label(a,x+18,y+row/2-10,ui.shorten(p.name..(view.me==p.id and ' · '..tr('You','Vous') or ''),math.floor((space-18)/10)),17,4,nil,nil,true)
            label(a,x+18,y+row/2+12,ui.shorten((role~='' and role..' · ' or '')..status,math.floor((space-18)/8)),14,4,color)
            if can_give then
                button(a,x+space,y+row/2-20,202,40,p.host and tr('Take back control','Reprendre le contrôle') or tr('Give control','Donner le contrôle'),function()send('control',p.id)end,true)
            end
            if view.host and not p.host then
                button(a,x+w-90,y+row/2-20,90,40,confirm==p.id and tr('Confirm','Confirmer') or tr('Remove','Retirer'),function()
                    if confirm==p.id then send('kick',p.id) else confirm=p.id end
                end,confirm==p.id)
            end
            y=y+row
        end
    end
    local function discussion(a,x,y,w,h)
        local lines={}
        for _,m in ipairs(history) do
            lines[#lines+1]={text=ui.shorten(m.name,34),author=true}
            for _,line in ipairs(ui.wrap(m.text,w-26,17,30))do lines[#lines+1]={text=line} end
        end
        local max=math.floor((h-62)/23)
        offset=math.max(0,math.min(offset,#lines-max))
        for i=math.max(1,#lines-offset-max+1),#lines-offset do
            local line=lines[i]
            label(a,x+8,y+13,line.text,line.author and 15 or 17,4,line.author and accent or nil,nil,line.author)
            y=y+23
        end
        if #lines==0 then label(a,x+w/2,y+max*11,tr('No messages yet','Aucun message pour le moment'),17,5,muted) end
    end
    local function draw(a,width,height)
        local waiting=view.waiting
        local w=math.min(width-32,waiting and 580 or 536)
        local h=math.min(height-32,waiting and not chat and 250+math.max(1,view.count or 0)*70 or 740)
        local x=waiting and (width-w)/2 or width-w-16
        local y=(height-h)/2
        rect(a,0,0,width,height,0,'090705',waiting and '43' or 'A8')
        rect(a,x,y,w,h,22,ui.surface,'06','1')
        x=x+20;y=y+16;w=w-40
        label(a,x,y+18,'Watch Party',23,4,nil,nil,true)
        label(a,x+w-56,y+18,(view.readyCount or 0)..' / '..(view.count or 0)..' '..tr('ready','prêts'),16,6,accent)
        ui.icon(a,x+w-42,y-3,42,'close',function()if waiting then mp.commandv('quit')else switch(false);ui.close()end end)
        y=y+50
        local caption=view.offline and tr('Reconnecting…','Reconnexion…') or waiting and tr('Waiting for participants','En attente des participants') or tr('Playback synced','Lecture synchronisée')
        label(a,x,y+9,caption,16,4,muted)
        rect(a,x,y+31,w,4,2,muted,'D0')
        local filled=w*(view.readyCount or 0)/math.max(1,view.count or 0)
        if filled>3 then rect(a,x,y+31,filled,4,2,accent,'00')end
        y=y+51
        button(a,x,y,w/2-4,42,tr('Participants','Participants')..'  '..(view.count or 0),function()switch(false)end,not chat)
        button(a,x+w/2+4,y,w/2-4,42,tr('Chat','Discussion'),function()switch(true)end,chat)
        y=y+52
        local available=h-184
        if chat then
            discussion(a,x,y,w,available)
            local by=y+available-46
            rect(a,x,by,w-106,46,12,'181310','00',typing and '1' or '0')
            local chars={}
            for ch in draft:gmatch(pattern)do chars[#chars+1]=ch end
            local value=draft=='' and tr('Write a message…','Écrire un message…') or table.concat(chars,'',math.max(1,#chars-math.floor((w-148)/15)))
            label(a,x+14,by+23,value..(typing and '│' or ''),16,4,draft=='' and muted or nil)
            ui.hit(x,by,w-106,46,function()focus(true)end)
            button(a,x+w-98,by,98,46,tr('Send','Envoyer'),submit,true)
        else
            people(a,x,y,w,available-(waiting and 48 or 0))
            if waiting then button(a,x,y+available-42,w,42,tr('Leave party','Quitter la séance'),function()mp.commandv('quit')end) end
        end
    end
    local function bubbles(a,width,height)
        while notices[1] and notices[1].until_time<mp.get_time() do table.remove(notices,1) end
        local w=math.min(340,width*.42)
        local x=width-w-24
        local total=0
        for _,v in ipairs(notices) do
            v.lines=ui.wrap(v.text,w-44,17,3);v.h=50+22*#v.lines;total=total+v.h+8
        end
        local y=(height-total)/2
        for _,v in ipairs(notices)do
            rect(a,x,y,w,v.h,18,ui.surface,'0B','1')
            label(a,x+18,y+21,ui.shorten(v.name,math.floor((w-32)/10)),15,4,accent,nil,true)
            for i,line in ipairs(v.lines)do label(a,x+18,y+22+i*22,line,17,4)end
            ui.hit(x,y,w,v.h,function()if not view.closed then ui.open();switch(true)end end)
            y=y+v.h+8
        end
    end
    return {
        draw=draw,open=open,bubbles=bubbles,
        waiting=function()return view.waiting end,
        active=function()return not view.closed end,
        blur=function()focus(false)end,
        escape=function()if chat then switch(false)elseif not view.waiting then ui.close()end end,
        wheel=function(n)offset=math.max(0,offset+(chat and -3*n or n))end,
        title=function()return tr('Chat','Discussion')..' · '..(view.count or 1)end
    }
end
