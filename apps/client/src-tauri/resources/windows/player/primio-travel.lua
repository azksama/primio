-- Only report embedded tracks after the decoder has delivered a video frame.
-- No title, path, metadata text or external track leaves this process.
local mp=require('mp')
local utils=require('mp.utils')
mp.register_event('playback-restart',function()
    local audio,subs={},{}
    local video=false
    for _,v in ipairs(mp.get_property_native('track-list',{})) do
        if not v.external and not v.albumart then
            local language=(v.lang or ''):lower()
            if #language>16 or not language:match('^[a-z][a-z0-9%-]+$') then language='und' end
            if v.type=='video' and v.selected then video=true
            elseif v.type=='audio' and #audio<32 then table.insert(audio,language)
            elseif v.type=='sub' and #subs<64 then table.insert(subs,language) end
        end
    end
    if video and #audio>0 and mp.get_property_number('video-params/w',0)>0 then
        local result={audio=audio,subtitles=subs,duration=math.floor(mp.get_property_number('duration',0))}
        io.write('PRIMIO_TRAVEL '..utils.format_json(result)..'\n')
        io.flush()
    end
    mp.commandv('quit')
end)
