-- Prefer provider metadata. An embedded chapter can fill in a missing kind.
return function(config)
    local supplied, chapters = config.skipSegments or {}, {}
    local function merge()
        local result = {}
        for _,s in ipairs(supplied) do result[#result+1]=s end
        for _,c in ipairs(chapters) do
            local use=true
            for _,s in ipairs(supplied) do
                if s.kind==c.kind or (s.start<c['end'] and s['end']>c.start) then use=false end
            end
            if use then result[#result+1]=c end
        end
        config.skipSegments=result
    end
    mp.register_script_message('primio-chapters',function(raw)
        chapters=require('mp.utils').parse_json(raw) or {}
        merge()
    end)
    return function(s) supplied=s;merge() end
end
