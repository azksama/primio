local mp = require 'mp'
local utils = require 'mp.utils'
local config = {}
local f = io.open(os.getenv('PRIMIO_PLAYER_CONFIG') or '', 'r')
if f then config = utils.parse_json(f:read('*a')) or {}; f:close() end
local base_output = config.previewPath or ''
local output = base_output
local job, requested, timeout, pending, displayed
local x, y, generation = 0, 0, 0
local cache, order, strips, failures = {}, {}, {}, {}
local cursor, bytes, count, ready_at = 0, 0, 0, 0
local active = false
local empty_batches = 0
local disk_budget = 512 * 1024 * 1024
local batch_size = 30
local frame_bytes = 240 * 135 * 4
local interval = 1
local function strip_path(prefix,key) return prefix..'.strip-'..key..'.bgra' end
local function raw_output(args,path,filter)
  -- Store display-ready pixels. overlay-add can read one frame by byte offset.
  table.insert(args,'--vf=lavfi=['..filter..'scale=240:134:force_original_aspect_ratio=decrease:force_divisible_by=2,format=bgra,pad=240:135:-1:-1,setsar=1]')
  table.insert(args,'--of=rawvideo'); table.insert(args,'--ovc=rawvideo'); table.insert(args,'--o='..path)
end
local function status()
  mp.set_property_native('user-data/primio/preview-cache', {
    interval=interval, frames=count, total=math.ceil(mp.get_property_number('duration',0)), bytes=bytes,
    running=job~=nil, suspended=mp.get_property_native('paused-for-cache',false), limited=bytes+frame_bytes*(batch_size+24)>disk_budget,
  })
end
local function hide()
  requested = nil
  displayed=nil
  if pending then pending:kill(); pending=nil end
  mp.commandv('overlay-remove',43)
  mp.set_property_native('user-data/primio/preview',{visible=false})
end
local function show(key)
  local frame=cache[key]
  if not frame or not requested then return end
  displayed=key
  mp.commandv('overlay-add',43,x,y,frame.path,frame.offset,'bgra',240,135,960)
  mp.set_property_native('user-data/primio/preview',{visible=true,seconds=key,target=requested,loading=key~=requested,x=x,y=y})
end
local function base_args()
  return {config.previewExecutable,'--no-config','--load-scripts=no','--audio=no','--sub=no',
    '--hwdec=no','--vd-lavc-threads=1','--ovcopts=threads=1','--priority=idle',
    '--demuxer-max-bytes=8MiB','--demuxer-max-back-bytes=0','--cache=no',
    '--hr-seek=yes','--really-quiet','--network-timeout=8'}
end
local function source_args(args, path, remote)
  if remote then for _,header in ipairs(config.previewHeaders or {}) do
    table.insert(args,'--http-header-fields-append='..header)
  end end
  table.insert(args,'--'); table.insert(args,path)
  return args
end
local schedule
local function launch(args,kind,key,last,callback)
  local token=generation
  local prefix=output
  local current={kind=kind,key=key,last=last,
    path=kind=='background' and strip_path(output,key) or output..'.'..key..'.bgra'}
  job=current
  current.id=mp.command_native_async({name='subprocess',args=args,playback_only=true,capture_stdout=false,capture_stderr=false},function(success,result)
    current.finished=true
    if token~=generation then
      if kind=='background' then os.remove(strip_path(prefix,key))
      else os.remove(prefix..'.'..key..'.bgra') end
      return
    end
    job=nil
    if timeout then timeout:kill(); timeout=nil end
    callback(success and result.status==0,current.cancelled)
    if requested and not cache[requested] then schedule() end
    status()
  end)
  timeout=mp.add_timeout(kind=='background' and 45 or 12,function()
    if job==current then mp.abort_async_command(current.id) end
  end)
  status()
end
local function cancel_background()
  if job and job.kind=='background' and not job.cancelled then
    job.cancelled=true; mp.abort_async_command(job.id)
  end
end
-- Dispatch at most one decoder, coalescing motion to the latest target. Never
-- restart a foreground seek on every mouse event: HTTP startup can take seconds.
local pump
schedule=function()
  if not pending then pending=mp.add_timeout(.025,function() pending=nil; pump() end) end
end
pump=function()
  if not active or output=='' or not config.previewExecutable then return end
  if mp.get_property_native('paused-for-cache',false) then cancel_background(); status(); return end
  local path=mp.get_property('path')
  if not path then return end
  local buffered=mp.get_property_number('demuxer-cache-duration',0)
  local stream=mp.get_property('stream-open-filename',path)
  local remote=path:match('^https?://') or stream:match('^https?://')
  local remaining=mp.get_property_number('duration',0)-mp.get_property_number('time-pos',0)
  local warming_buffer=remote and buffered<math.min(12,math.max(0,remaining-.5)) and not mp.get_property_native('pause')
  local limited=remote and remaining>buffered+1
  if job then
    if job.kind=='background' and (warming_buffer or (requested and not cache[requested] and
        (failures[requested] or 0)<mp.get_time())) then cancel_background() end
    return
  end
  if requested~=nil and not cache[requested] and (failures[requested] or 0)<mp.get_time() then
    local key=requested
    local destination=output..'.'..key..'.bgra'
    local args=base_args()
    table.insert(args,'--start='..key)
    table.insert(args,'--frames=1')
    raw_output(args,destination,'')
    launch(source_args(args,path,true),'foreground',key,key,function(success,cancelled)
      if cancelled then os.remove(destination);return end
      local info=utils.file_info(destination)
      if success and info and info.size==frame_bytes then
        cache[key]={path=destination,offset=0}
        order[#order+1]=key
        if #order>24 then
          local old=table.remove(order,1)
          os.remove(output..'.'..old..'.bgra')
          if cache[old] and cache[old].path==output..'.'..old..'.bgra' then cache[old]=nil end
        end
        if requested and (key==requested or not displayed or math.abs(key-requested)<math.abs(displayed-requested)) then show(key) end
      else
        os.remove(destination); failures[key]=mp.get_time()+10
        if requested==key and not displayed then mp.set_property_native('user-data/primio/preview',{visible=false,unavailable=true,seconds=key}) end
      end
    end)
    return
  end
  if mp.get_time()<ready_at or bytes+frame_bytes*(batch_size+24)>disk_budget then return end
  if warming_buffer or (limited and buffered<=0) then return end
  local total=math.ceil(mp.get_property_number('duration',0))
  if total<=0 or total==math.huge then return end
  -- Leave space for 24 on-demand frames and a final partial strip.
  if count==0 then interval=math.max(1,math.ceil(total/(math.floor(disk_budget/frame_bytes)-24-batch_size))) end
  -- For a long stream, warm around playback instead of downloading the whole
  -- title. A direct scrub still has priority, including outside this window.
  local horizon=total
  if limited and total>90 then
    local pos=math.floor(mp.get_property_number('time-pos',0))
    horizon=math.min(total,pos+math.min(90,math.floor(buffered)))
    if cursor<pos-30 or cursor>horizon then cursor=pos end
  end
  cursor=math.ceil(cursor/interval)*interval
  while cursor<total and cache[cursor] do cursor=cursor+interval end
  if cursor>=horizon and horizon<total then return end
  if cursor>=total then status(); return end
  -- Reopening a short HTTP clip for every batch may transfer the same bytes
  -- several times. Use a single bounded pass once the main buffer is full.
  local batch=batch_size
  if remote and not limited and total<=90 and total>batch and cursor==0 then
    local size=mp.get_property_number('file-size',0)
    local pixels=mp.get_property_number('width',0)*mp.get_property_number('height',0)
    if size>0 and size<=8*1024*1024 and pixels>0 and pixels<=1920*1080 then batch=total end
  end
  local first,last=cursor,math.min(horizon-1,cursor+batch*interval-1)
  if horizon<total and last-first<9 then return end
  local args=base_args()
  local destination=strip_path(output,first)
  local frames=math.ceil((last-first+1)/interval)
  table.insert(args,'--start='..first); table.insert(args,'--length='..(last-first+1))
  table.insert(args,'--frames='..frames)
  raw_output(args,destination,'fps=1/'..interval..':round=up:eof_action=pass,')
  launch(source_args(args,path,true),'background',first,last,function(success,cancelled)
    local before=count
    local info=utils.file_info(destination)
    if success and info and info.size>0 and info.size<=frames*frame_bytes and info.size%frame_bytes==0 then
      local actual=info.size/frame_bytes
      strips[destination]=true
      bytes=bytes+info.size
      -- A container may run slightly longer than its last video frame.
      if last~=total-1 or frames-actual>2 then frames=actual end
      for i=0,frames-1 do
        local key=first+i*interval
        cache[key]={path=destination,offset=math.min(i,actual-1)*frame_bytes}
        count=count+1
        if requested==key then show(key) end
      end
      cursor=first+frames*interval
    else os.remove(destination) end
    ready_at=mp.get_time()+(success and .5 or cancelled and 1 or 10)
    if not success and not cancelled then cursor=last+1 end
    if count==before and not cancelled then
      empty_batches=empty_batches+1; ready_at=mp.get_time()+10
      if empty_batches>=3 then cursor=last+1; empty_batches=0 end
    else empty_batches=0 end
  end)
end
mp.register_script_message('preview',function(seconds,px,py)
  local duration=mp.get_property_number('duration',0)
  if duration<=0 then return end
  x=math.floor(tonumber(px) or 0); y=math.floor(tonumber(py) or 0)
  local key=math.floor(math.max(0,math.min(tonumber(seconds) or 0,math.max(0,duration-.001))))
  requested=key
  if cache[key] then show(key); return end
  -- Keep the closest local image under the cursor while refining a cold seek.
  local near
  for d=1,math.min(8,math.max(3,interval)) do
    if cache[key-d] then near=key-d;break end
    if cache[key+d] then near=key+d;break end
  end
  if near then show(near)
  elseif displayed and cache[displayed] then show(displayed)
  else mp.set_property_native('user-data/primio/preview',{visible=false,loading=true,seconds=key}) end
  schedule()
end)
mp.register_script_message('hide',hide)
local function clear()
  active=false; generation=generation+1; hide()
  if job then mp.abort_async_command(job.id); os.remove(job.path); job=nil end
  if timeout then timeout:kill(); timeout=nil end
  for _,key in ipairs(order) do os.remove(output..'.'..key..'.bgra') end
  for path in pairs(strips) do os.remove(path) end
  cache={}; order={}; strips={}; interval=1; failures={}; cursor=0; bytes=0; count=0
  empty_batches=0; output=base_output=='' and '' or base_output..'.g'..generation
  status()
end
mp.register_event('file-loaded',function() active=true; ready_at=mp.get_time()+2 end)
mp.observe_property('paused-for-cache','bool',function(_,buffering) if buffering then cancel_background() end end)
mp.add_periodic_timer(.2,pump)
-- Allow the aborted encoder to close its file before Lua shuts down. Its
-- completion callback removes the partial strip for the previous generation.
mp.add_hook('on_unload',50,function(hook)
  local pending=job
  clear()
  if not pending or pending.finished then return end
  hook:defer()
  local deadline=mp.get_time()+.6
  local timer
  timer=mp.add_periodic_timer(.01,function()
    os.remove(pending.path)
    if (pending.finished and not utils.file_info(pending.path)) or mp.get_time()>=deadline then
      timer:kill();hook:cont()
    end
  end)
end)
mp.register_event('shutdown',clear)
