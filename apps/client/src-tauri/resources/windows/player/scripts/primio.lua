local mp = require 'mp'
local utils = require 'mp.utils'
local config = {}
local file = io.open(os.getenv('PRIMIO_PLAYER_CONFIG') or '', 'r')
if file then config = utils.parse_json(file:read('*a')) or {}; file:close() end
local fr = (config.locale or config.language or ''):sub(1, 2) == 'fr'
local translations = {}
local language_file = io.open(mp.find_config_file('locales/' .. (config.locale or 'en') .. '.json') or '', 'r')
if language_file then translations = utils.parse_json(language_file:read('*a')) or {}; language_file:close() end
local function text(en, french) return fr and french or translations[french] or en end
local requested, offered = false, false
local handled = {}
local cancelled_segments, watched_edits = {}, {}
local cancelled_next, inferred_previous = false, false
local supply_segments=dofile(mp.find_config_file('primio-chapters.lua'))(config)
mp.register_script_message('primio-segments', function(raw)
    local segments=utils.parse_json(raw)
    if type(segments)~='table' then return end
    local pos=mp.get_property_number('time-pos',0)
    for _,segment in ipairs(segments) do
        if segment.start<=pos then cancelled_segments[segment.start]=true end
    end
    supply_segments(segments)
end)
mp.register_script_message('cancel-skip', function(key)
    if key=='next' then cancelled_next=true
    else local start=tonumber((key or ''):match(':(.+)$'));if start then cancelled_segments[start]=true end end
end)
mp.register_script_message('watched-state', function(id) watched_edits[id]=true end)
local cache_guard
cache_guard = mp.add_periodic_timer(0.1, function()
    local used = mp.get_property_number('demuxer-cache-state/file-cache-bytes', 0)
    if used > math.max(0, (config.cacheLimitBytes or 0) - 128000000) then
        mp.set_property_native('cache-on-disk', false)
        cache_guard:kill()
    end
end)
local function episode(id, auto, completed)
    if requested or not id or id == '' then return end
    if config.party and not mp.get_property_native('user-data/primio/party-ended') and id~=config.currentVideoId then
        mp.set_property_native('user-data/primio/party-command',{action='episode',videoId=id,seq=mp.get_time()})
        return
    end
    requested = true
    mp.set_property_native('user-data/primio/request', {id=id,auto=auto == true,completed=completed==true})
    mp.add_timeout(0.8, function() mp.commandv('quit') end)
end
mp.register_script_message('episode', function(id) episode(id, false) end)
mp.register_script_message('next', function() episode(config.nextVideoId, true) end)
mp.add_key_binding('n', 'next', function() episode(config.nextVideoId, true) end)
mp.add_key_binding(nil, 'back', function() mp.commandv('script-message-to','primio_ui','seek','back') end)
mp.add_key_binding(nil, 'forward', function() mp.commandv('script-message-to','primio_ui','seek','forward') end)
mp.add_key_binding('e', 'episodes', function() mp.commandv('script-message-to','primio_ui','open','episodes') end)
local function style(force)
    mp.set_property('sub-ass-override', force and 'force' or 'no')
    mp.set_property_number('sub-font-size', config.subtitleSize or 40)
    local fonts = {['sans-serif']='Inter',serif='Georgia',monospace='Consolas'}
    mp.set_property('sub-font', config.subtitleFont=='custom' and config.customFont and config.customFont.family or fonts[config.subtitleFont] or 'Inter')
    mp.set_property('sub-color', config.subtitleColor or '#FFFFFF')
    mp.set_property_number('sub-border-size', config.subtitleOutline or 2)
    mp.set_property('sub-back-color', config.subtitleBackground and '#99000000' or '#00000000')
end
local forced = config.forceSubtitleStyle == true
style(forced)
mp.register_event('file-loaded', function()
    style(forced)
    if config.sourceChanged then
        mp.osd_message(text('Resumed · New source','Lecture reprise · Nouvelle source'), 2)
        config.sourceChanged = false
    end
    if config.nightAudio then
        mp.set_property('af','lavfi=[acompressor=threshold=0.1:ratio=4:attack=10:release=250:makeup=2.5,alimiter=limit=0.93]')
    end
    if config.audioLanguage == 'original' then
        for _, track in ipairs(mp.get_property_native('track-list', {})) do
            local title = (track.title or ''):lower()
            if track.type == 'audio' and (title:find('original',1,true) or title:match('%f[%a]vo%f[%A]')) then
                mp.set_property_number('aid', track.id)
                break
            end
        end
    end
end)
mp.add_key_binding(nil, 'style', function()
    forced = not forced;style(forced)
    mp.osd_message(forced and text('Primio subtitle style','Style Primio des sous-titres') or text('Embedded subtitle style','Style intégré des sous-titres'))
end)
local function offer_next()
    if offered or not config.nextVideoId or config.nextVideoId == '' then return end
    offered=true
    mp.commandv('script-message-to','primio_ui','next-offer')
end
mp.observe_property('time-pos', 'number', function(_, pos)
    if not pos or requested then return end
    local duration=mp.get_property_number('duration',0)
    if not config.shuffleEpisode and not inferred_previous and duration>0 and pos/duration>.5 then
        inferred_previous=true
        local current
        for _,ep in ipairs(config.episodes or {})do if ep.id==config.currentVideoId then current=ep;break end end
        local changes={}
        if current and (current.season or 1)>0 then
            -- The active playhead uses one of the 500 progress slots. Preserve
            -- explicit choices and infer only the nearest previous episodes.
            local remaining=499
            for id in pairs(watched_edits) do
                if id~=config.currentVideoId then remaining=remaining-1 end
            end
            local episodes,seen=config.episodes or {},{}
            for i=#episodes,1,-1 do
                if #changes>=remaining then break end
                local ep=episodes[i]
                if type(ep.id)=='string' and ep.id~='' and ep.id~=current.id and not seen[ep.id] and
                   (ep.season or 1)>0 and not ep.watched and not watched_edits[ep.id] and
                   ((ep.season or 1)<(current.season or 1) or ((ep.season or 1)==(current.season or 1) and (ep.episode or 0)<(current.episode or 0))) then
                    seen[ep.id]=true
                    changes[#changes+1]={videoId=ep.id,watched=true,season=ep.season,episode=ep.episode}
                end
            end
            -- Keep chronological order for edits sharing the same timestamp.
            for i=1,math.floor(#changes/2) do
                local other=#changes-i+1
                changes[i],changes[other]=changes[other],changes[i]
            end
        end
        if #changes>0 then mp.set_property_native('user-data/primio/inferred-watched',changes);mp.commandv('script-message-to','primio_ui','inferred-watched',utils.format_json(changes))end
    end
    for i, segment in ipairs(config.skipSegments or {}) do
        if not handled[segment.start] and segment.start>=0 and segment['end']<=duration and pos >= segment.start and pos < segment['end'] and (not segment.episodeLength or segment.episodeLength==0 or math.abs(duration-segment.episodeLength)<math.max(10,duration*.03)) then
            handled[segment.start]=true
            if segment.kind=='outro' then
                if not cancelled_next and not cancelled_segments[segment.start] and config.autoNextEpisode then episode(config.nextVideoId,true,true) else offer_next() end
            elseif not cancelled_segments[segment.start] and ((segment.kind=='intro' and config.autoSkipIntro) or (segment.kind=='recap' and config.autoSkipRecap)) then mp.commandv('seek',segment['end'],'absolute') end
        end
    end
    if duration>0 and duration-pos<=30 then offer_next() end
    if not cancelled_next and config.autoNextEpisode and duration>0 and duration-pos<=0.5 then episode(config.nextVideoId,true,true) end
end)

local function lang(value)
    local v=(value or ''):lower()
    return ({fra='fr',fre='fr',eng='en',jpn='ja',kor='ko',zho='zh',chi='zh',deu='de',ger='de',spa='es',por='pt'})[v] or v
end
local function forced(track)
    local title=(track.title or ''):lower()
    return track.forced==true or title:find('forced',1,true)~=nil or title:find('forc',1,true)~=nil or title:find('signs',1,true)~=nil or title:find('songs',1,true)~=nil
end
local preferences=config.trackPreferences or {}
local restored={}
mp.register_script_message('remember-track',function(kind,id)
    restored[kind=='audio' and 'audio' or 'subtitle']=true
    local choice
    for _,track in ipairs(mp.get_property_native('track-list',{})) do if track.type==kind and tostring(track.id)==id then choice=track;break end end
    preferences[kind=='audio' and 'audio' or 'subtitle']={language=lang(choice and choice.lang),title=choice and (choice.title or ''):sub(1,200) or '',forced=choice and forced(choice) or false,off=id=='no'}
    mp.set_property_native('user-data/primio/track-preferences',preferences)
end)
local function restore_preferences()
    for _,pair in ipairs({{'audio','audio','aid'},{'subtitle','sub','sid'}}) do
        local pref=preferences[pair[1]]
        if pref then pref.language=lang(pref.language);pref.title=pref.title or '' end
        if pref and not restored[pair[1]] then
            if pref.off and pair[2]=='sub' then mp.set_property('sid','no');restored[pair[1]]=true
            else
                local best,score=nil,-1
                for _,track in ipairs(mp.get_property_native('track-list',{})) do
                    if track.type==pair[2] and ((pref.language~='' and lang(track.lang)==lang(pref.language)) or (pref.language=='' and pref.title~='' and track.title==pref.title)) and (pair[2]~='sub' or forced(track)==pref.forced) then
                        local rank=track.title==pref.title and 2 or 1
                        if rank>score then best=track;score=rank end
                    end
                end
                if best then restored[pair[1]]=true;mp.set_property_number(pair[3],best.id);if pair[2]=='sub' then mp.set_property_native('sub-visibility',true) end end
            end
        end
    end
end
mp.register_event('file-loaded',restore_preferences)
mp.observe_property('track-list','native',restore_preferences)
