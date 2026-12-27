// Runs the production Lua controls in mpv against an owned synthetic video.
// It verifies the native controls; it does not simulate Android or the Rust IPC host.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { mkdir, writeFile, readFile, access } from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'
const root = path.resolve(import.meta.dirname, '..')
const output = process.env.PRIMIO_PARTY_QA ?? path.join(root, '.impeccable/review/playback-feedback/windows')
const binary = process.env.PRIMIO_MPV ?? path.join(root, 'apps/client/src-tauri/resources/windows/mpv/primio-player.exe')
const video = process.env.PRIMIO_QA_VIDEO ?? path.join(output, 'fixture-4x3.mp4')
await access(binary)
await mkdir(output, { recursive: true })
try { await access(video) } catch (error) {
  if (process.env.PRIMIO_QA_VIDEO) throw error
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x480:rate=10',
    '-t', '120', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '36', '-pix_fmt', 'yuv420p', '-y', video], { windowsHide: true })
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
async function until(read, test, message = 'player state', timeout = 15000) {
  const end = Date.now() + timeout
  let latest
  while (Date.now() < end) {
    try { const value = await read(); latest = value; if (test(value)) return value } catch {}
    await delay(50)
  }
  throw Error('Timed out waiting for ' + message + ': ' + JSON.stringify(latest))
}
const episodes = [
  { id: 'special', season: 0, episode: 1, title: 'Special', watched: false },
  ...Array.from({ length: 45 }, (_, index) => ({ id: `s1e${index + 1}`, season: 1, episode: index + 1, watched: false,
    title: `Episode ${index + 1} with a deliberately long title that stays inside its image row`,
    description: 'A synthetic episode synopsis with enough text to exercise the two line limit and the fixed image height. '.repeat(3),
    thumbnail: 'https://qa.example/episode.jpg' })),
  { id: 's2e1', season: 2, episode: 1, title: 'Next season', watched: false },
]
const base = { locale: 'en', title: 'QA Show · Episode 20', currentVideoId: 's1e20', nextVideoId: 's1e21', episodes,
  displayTitle: 'QA SHOW', episodeLabel: 'Saison 1  ·  Épisode 20',
  autoSkipIntro: true, autoNextEpisode: true, reduceMotion: true,
  theme: { material: 'glass', accent: '#FFD15A', background: '#000000', surface: '#121212', text: '#FFFFFF', muted: '#C4C4C4' } }
const cases = []
async function player(name, extra, inspect, media=video, geometry='1280x720') {
  if (process.env.PRIMIO_PLAYER_CASES && !process.env.PRIMIO_PLAYER_CASES.split(',').includes(name)) return
  const directory = path.join(output, name)
  await mkdir(directory, { recursive: true })
  const images = path.join(directory, 'images')
  await mkdir(images, { recursive: true })
  // Raw thumbnail fixture has the same format as the Rust artwork downloader.
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', video, '-frames:v', '1', '-vf', 'scale=268:139', '-pix_fmt', 'bgra', '-f', 'rawvideo', '-y', path.join(images, 'episode-20-268-139.bgra')], { windowsHide: true })
  const config = path.join(directory, 'player.json'), log = path.join(directory, 'mpv.log')
  await writeFile(config, JSON.stringify({ ...base, episodeImagePath: images.replaceAll('\\', '/'), ...extra }))
  const pipe = `\\\\.\\pipe\\primio-playback-feedback-${process.pid}-${name}`
  const child = spawn(binary, [`--config-dir=${path.join(root, 'apps/client/src-tauri/resources/windows/player')}`,
    '--load-scripts=no', `--script=${path.join(root, 'apps/client/src-tauri/resources/windows/player/scripts/primio.lua')}`,
    `--script=${path.join(root, 'apps/client/src-tauri/resources/windows/player/scripts/primio-ui.lua')}`,
    `--input-ipc-server=${pipe}`, '--fullscreen=no', '--geometry='+geometry, '--keepaspect-window=no', '--border=no',
    '--title=Primio playback regression', '--input-cursor=no', '--osc=no', '--osd-level=0', '--pause=yes', '--volume=0', '--keep-open=yes', `--log-file=${log}`, media],
    { windowsHide: true, env: { ...process.env, PRIMIO_PLAYER_CONFIG: config }, stdio: 'ignore' })
  let socket
  try {
    socket = await until(() => new Promise((resolve, reject) => {
      const candidate = net.connect(pipe)
      candidate.once('connect', () => resolve(candidate))
      candidate.once('error', () => { candidate.destroy(); reject(Error('Starting')) })
    }), Boolean, 'IPC connection')
    let buffer = '', sequence = 0
    const pending = new Map()
    socket.on('error', () => {})
    socket.on('data', bytes => {
      buffer += bytes
      while (buffer.includes('\n')) {
        const end = buffer.indexOf('\n'), message = JSON.parse(buffer.slice(0, end))
        buffer = buffer.slice(end + 1)
        const waiter = pending.get(message.request_id)
        if (waiter) {
          pending.delete(message.request_id); clearTimeout(waiter.timer)
          message.error === 'success' ? waiter.resolve(message.data) : waiter.reject(Error(message.error))
        }
      }
    })
    const command = (...command) => new Promise((resolve, reject) => {
      const request_id = ++sequence, timer = setTimeout(() => { pending.delete(request_id); reject(Error('IPC timeout')) }, 3000)
      pending.set(request_id, { resolve, reject, timer }); socket.write(JSON.stringify({ command, request_id }) + '\n')
    })
    const get = name => command('get_property', name)
    const seek = async position => {
      await command('seek', position, 'absolute+exact')
      await until(() => get('time-pos'), p => Math.abs(p - position) < .15, 'seek ' + position)
      await delay(100)
    }
    const click = async (x, y) => {
      const scale = (await get('user-data/primio/ui')).scale
      await command('mouse', Math.round(x * scale), Math.round(y * scale)); await command('keypress', 'MBTN_LEFT')
      await delay(100) // Cross-script messages finish before a subsequent seek.
    }
    const capture = async name => command('screenshot-to-file', path.join(directory, name + '.png'), 'window')
    await until(() => get('user-data/primio/ui'), ui => ui && !ui.loading, 'Lua UI loading')
    await inspect({ command, get, seek, click, capture })
    const text = await readFile(log, 'utf8')
    assert(!/Lua error|stack traceback|\[e\]\[primio(?:_ui)?\]/.test(text), 'No Lua errors')
    cases.push(name)
  } finally { socket?.destroy(); if (child.exitCode === null) child.kill() }
}
await player('pip-search',{},async({command,get,capture})=>{
  await command('set_property','window-minimized',true)
  const frame=await until(()=>get('user-data/primio/window'),value=>value?.pip&&value.w>320&&value.h>180,'PiP window')
  console.log('PiP sizing',frame.w,frame.h,'owned handle available',!!frame.hwnd)
  assert.ok(frame.hwnd>0,'mpv Windows handle')
  await command('keypress','Ctrl+f')
  await until(()=>get('user-data/primio/search'),value=>Number.isFinite(value),'PiP search event')
  assert.equal((await get('user-data/primio/ui')).pip,true)
  const size=await until(()=>get('osd-dimensions'),d=>Math.abs(d.w/d.h-4/3)<0.025,'PiP final layout')
  await command('mouse',Math.round(size.w/2),Math.round(size.h/2))
  await delay(240)
  await capture('controls')
  await command('keypress','MBTN_LEFT')
  await until(()=>get('pause'),v=>v===false,'PiP center play button')
})
await player('learning',{canLearn:true,locale:'fr'},async({command,get,click,seek,capture})=>{
  const paths=['one','two'].map(name=>path.join(output,'learning',name+'.srt'))
  for(const [index,file] of paths.entries()){
    await writeFile(file,'1\n00:00:10,000 --> 00:00:18,000\n'+(index?'A morning walk':'Une balade matinale')+'\n')
    await command('sub-add',file,index?'auto':'select',index?'English':'Français',index?'eng':'fra')
  }
  await seek(12)
  await until(()=>get('sub-text'),v=>v?.includes('balade'),'learning subtitle')
  await command('keypress','l')
  await until(()=>get('user-data/primio/ui'),v=>v?.panel==='lesson','learning panel')
  await delay(150);await capture('learning')
  await click(830,235)
  await until(()=>get('user-data/primio/lesson-sid'),v=>v===2,'second subtitle choice')
  await command('keypress','l')
  await delay(180)
  await click(830,310)
  await until(()=>get('user-data/primio/ui'),v=>v?.panel==='lesson-line','choose line')
  await capture('words')
  await click(735,367)
  await capture('selected-word')
  await click(858,388)
  await until(()=>get('user-data/primio/lesson-word'),v=>v?.word==='balade'&&v.translate===false,'vocabulary event')
  await click(858,255)
  await until(()=>get('pause'),v=>!v,'replay line')
  const replay=await get('time-pos')
  assert.ok(replay>=9.6&&replay<11)
})
await player('headphones',{},async({command,get})=>{
  const id='bcf3c21d-bdcc-4a64-a5bb-5ffeadf1b3cd'
  const pulse=mode=>command('script-message','primio-listener',mode,id)
  await command('set_property','mute',false)
  await pulse('renew')
  await until(()=>get('mute'),Boolean,'muted on listener acknowledgement')
  assert.equal(await get('user-data/primio/listener'),id)
  await pulse('stop')
  await until(()=>get('mute'),v=>v===false,'previous audio state')
  await command('set_property','mute',true)
  await pulse('renew');await delay(60);await pulse('stop');await delay(60)
  assert.equal(await get('mute'),true)
  await command('set_property','mute',false)
  await command('set_property','pause',false)
  await pulse('renew')
  await until(()=>get('mute'),Boolean,'renew')
  await until(()=>get('pause'),Boolean,'pause protects against accidental unmuting on lease expiry',7500)
  assert.equal(await get('mute'),false)
})
for(const bars of [true,false]){
  const name=bars?'ultrawide':'full-frame'
  if(process.env.PRIMIO_PLAYER_CASES&&!process.env.PRIMIO_PLAYER_CASES.split(',').includes(name))continue
  const fixture=path.join(output,name+'.mp4')
  execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i',
    bars?'testsrc2=size=1280x536:rate=15,pad=1280:720:0:92':'testsrc2=size=1280x720:rate=15',
    '-t','18','-c:v','libx264','-preset','ultrafast','-crf','38','-y',fixture],{windowsHide:true})
  await player(name,{ultrawide:true},async({get,command,capture})=>{
    await command('set_property','pause',false)
    await until(()=>get('vf'),vf=>vf?.some(f=>f.label==='primioscope'),'temporary black band detector')
    await until(()=>get('vf'),vf=>!vf?.some(f=>f.label==='primioscope'),'detector removed after sampling',9500)
    await delay(200)
    assert.equal(await get('video-crop'),bars?'1280x540+0+90':'')
    await capture('result')
    if(bars){
      await command('keypress','z')
      await until(()=>get('video-crop'),v=>v==='','manual framing takes priority')
    }
  },fixture,'1152x480')
}
await player('drag-and-double', {theme:{material:'glass'}}, async ({command,get,capture})=>{
  const ui=()=>get('user-data/primio/ui')
  const move=async(x,y)=>{await command('mouse',x,y);await command('keypress','mouse_move')}
  await move(640,320)
  await command('keypress','MBTN_LEFT_DBL')
  await until(()=>get('pause'),p=>p===false,'double-click resumes video')
  await command('keypress','MBTN_LEFT_DBL')
  await until(()=>get('pause'),p=>p===true,'second double-click still handled by Primio')
  assert.equal(await get('fullscreen'),false)
  await move(214,662)
  await command('keydown','MBTN_LEFT');await delay(60)
  await move(271,630)
  await until(()=>get('volume'),v=>Math.abs(v-77)<2,'volume during drag')
  await capture('volume')
  await move(364,596)
  await command('keyup','MBTN_LEFT')
  await until(()=>get('volume'),v=>v===100,'clamped volume')
  await command('script-message-to','primio_ui','open','episodes')
  await until(ui,s=>s.selectedVideoId==='s1e20','playing thumbnail')
  await command('seek',40,'absolute+exact')
  await until(()=>get('time-pos'),p=>Math.abs(p-40)<.3,'thumbnail progress')
  await move(116,546);await delay(400)
  await capture('episode-selection')
  await move(730,540)
  await command('keydown','MBTN_LEFT');await delay(60)
  await move(443,540);await delay(60)
  await command('keyup','MBTN_LEFT')
  await until(ui,s=>s.selectedVideoId==='s1e21','swipe without playback')
  await move(116,546);await delay(400)
  await capture('episode-hover')
  await command('script-message-to','primio_ui','close')
  await until(ui,s=>s.controls,'controls after drag')
  await command('set_property','fullscreen',true)
  await until(ui,s=>s.fullscreen,'fullscreen')
  const {w,h}=await get('osd-dimensions')
  await move(Math.floor(w/2),Math.floor(h/2))
  await command('keypress','MBTN_LEFT_DBL')
  await until(()=>get('pause'),p=>p===false,'fullscreen double click')
  await command('script-message-to','primio_ui','open','episodes')
  await until(ui,s=>s.fullscreen&&s.panel==='episodes','fullscreen controls remain usable')
})
await player('party', {party:true,locale:'fr',theme:{material:'glass'}},async ({command,get,capture,click})=>{
  const people=[{name:'Léna',host:true,control:true,eligible:true,state:'ready',id:'1234567890abcdef'},
    {name:'Sam',host:false,control:false,eligible:true,state:'choosing',id:'0123456789abcdef'}]
  const send=async(data)=>{await command('script-message','primio-party',JSON.stringify({host:true,me:people[0].id,
    participants:people,count:2,waiting:false,readyCount:2,...data}));await delay(320)}
  const ui=()=>get('user-data/primio/ui')
  await send({waiting:true,readyCount:1,messages:[]})
  assert.equal((await ui()).panel,'party')
  await capture('loading')
  people[1].state='ready'
  await send({})
  assert.equal((await ui()).panel,'')
  const m={sentAt:Date.now(),author:people[1].id,name:'Sam',text:'Vous êtes prêts ? On commence !'}
  await send({messages:[m],notices:[m]})
  await capture('bubble')
  await delay(4100)
  await capture('gone')
  await send({reactions:[{id:1,emoji:'🔥'},{id:1,emoji:'🔥'},{id:2,emoji:'invalid'}],canAdvance:true})
  await capture('reaction')
  await command('keypress','t')
  await delay(150)
  assert.equal((await ui()).panel,'party')
  for(const key of ['S','a','l','u','t','SPACE','é','BS','!'])await command('keypress',key)
  await delay(250)
  await capture('chat')
  await command('keypress','ENTER')
  await delay(250)
  const sent=await get('user-data/primio/party-command')
  assert.equal(sent.action,'chat')
  assert.equal(sent.text,'Salut !')
  await click(777,658)
  await click(871,600)
  const reaction=await get('user-data/primio/party-command')
  assert.equal(reaction.action,'react')
  assert.equal(reaction.emoji,'😂')
  await click(1135,52)
  await capture('people')
  await click(1110,656)
  assert.equal((await get('user-data/primio/party-command')).action,'next')
  await click(1220,208)
  await capture('roster')
  await click(906,263)
  const transfer=await get('user-data/primio/party-command')
  assert.equal(transfer.action,'control')
  assert.equal(transfer.target,people[1].id)
  await send({closed:true})
  assert.equal((await ui()).panel,'')
})
await player('dismiss-controls', { autoNextEpisode: false }, async ({ get, click, capture, command }) => {
  const pos = await get('time-pos')
  await until(() => get('glsl-shaders'), list => list.some(p => p.endsWith('primio-controls.glsl')), 'controls blur')
  await capture('controls')
  await click(640, 566)
  await until(() => get('user-data/primio/ui'), ui => !ui.controls, 'hide while paused')
  await until(() => get('glsl-shaders'), list => !list.some(p => p.endsWith('primio-controls.glsl')), 'remove blur')
  await delay(400)
  assert.equal((await get('user-data/primio/ui')).controls, false)
  await capture('hidden')
  assert.equal(await get('pause'), true)
  assert.equal(await get('time-pos'), pos)
  await command('mouse', 720, 340)
  await command('keypress', 'mouse_move')
  await until(() => get('user-data/primio/ui'), ui => ui.controls, 'show on motion')
})
await player('player-tools', {nightAudio:true,shuffleEpisode:true}, async ({command,get,capture,seek,click})=>{
  assert.match(JSON.stringify(await get('af')),/acompressor/)
  await command('keypress','i')
  await until(()=>get('user-data/primio/ui'),ui=>ui.panel==='info','technical panel')
  await capture('stream-info')
  await click(152,206)
  await until(()=>get('user-data/primio/ui'),ui=>!ui.panel,'dismiss info without pausing')
  assert.equal(await get('pause'),true)
  for(const name of ['tracks','style','subtitle-delay','speed']){
    await command('script-message-to','primio_ui','open',name)
    await until(()=>get('user-data/primio/ui'),ui=>ui?.panel===name,name)
    await until(()=>get('glsl-shaders'),shaders=>shaders.some(s=>s.endsWith('primio-panel.glsl')),'side panel shader')
    await capture(name)
    if(name==='style'||name==='subtitle-delay'){
      await command('keypress','ESC')
      await until(()=>get('user-data/primio/ui'),ui=>ui?.panel==='tracks','return to tracks')
    }
  }
  await command('keypress','ESC')
  await command('script-message','primio-chapters',JSON.stringify([{kind:'intro',start:16,end:27}]))
  await command('script-message','primio-segments','[]')
  await seek(14)
  await until(()=>get('user-data/primio/countdown'),c=>c.visible&&c.key==='intro:16','chapter fallback')
  await command('seek',17,'absolute+exact')
  await until(()=>get('time-pos'),p=>Math.abs(p-27)<.2,'skip embedded chapter')
  await seek(78)
  assert.equal(await get('user-data/primio/inferred-watched').catch(()=>undefined),undefined)
})
await player('segments', { skipSegments: [{ start: 12, end: 20, kind: 'intro' }, { start: 105, end: 120, kind: 'outro' }] }, async ({ command, get, seek, click, capture }) => {
  await seek(9.5)
  await until(() => get('user-data/primio/countdown'), c => c.visible && c.key === 'intro:12', '3 second opening countdown')
  await capture('countdown')
  await click(1228, 532)
  await until(() => get('user-data/primio/countdown'), c => !c.visible && c.key === '', 'cancelled countdown')
  await seek(13)
  assert(Math.abs(await get('time-pos') - 13) < .15, 'Cancelled opening remains watchable')
  await capture('skip-intro')
  await click(1100, 532)
  await until(() => get('time-pos'), p => Math.abs(p - 20) < .15, 'manual skip after cancellation')
  await command('script-message-to', 'primio_ui', 'open', 'episodes')
  const artwork = await until(() => get('user-data/primio/episode-images'), r => r?.indices?.length > 0, 'current episode scrolling')
  assert.deepEqual(artwork.indices, [18, 19, 21, 22], 'Episode 20 is centered with its thumbnail fixture present')
  await capture('episodes-current')
  await click(401, 525)
  await until(() => get('user-data/primio/ui'), ui => ui.selectedVideoId === 's1e19', 'preview previous episode')
  await click(206, 371)
  await until(() => get('user-data/primio/watched'), w => w?.videoId === 's1e19' && w.watched === true)
  assert.equal((await get('user-data/primio/ui')).panel, 'episodes', 'Marking watched keeps the list open')
  await click(206, 371)
  await until(() => get('user-data/primio/watched'), w => w?.videoId === 's1e19' && w.watched === false)
  assert.equal((await get('user-data/primio/ui')).panel, 'episodes', 'Marking unwatched keeps the list open')
  await command('keypress', 'RIGHT')
  await delay(120)
  await command('keypress', 'WHEEL_DOWN')
  await until(() => get('user-data/primio/episode-images'), r => r.indices.at(-1) === 23, 'scroll to next episode')
  await command('keypress', 'WHEEL_UP')
  await until(() => get('user-data/primio/episode-images'), r => r.indices[0] === 18, 'scroll back')
  await command('script-message-to', 'primio_ui', 'close')
  await seek(60)
  assert.equal(await get('user-data/primio/inferred-watched').catch(() => undefined), undefined, 'Exactly 50% does not infer watched')
  await seek(60.2)
  const changes = await until(() => get('user-data/primio/inferred-watched'), c => Array.isArray(c), 'inferred watched batch')
  assert.deepEqual(changes.map(c => c.videoId), Array.from({ length: 18 }, (_, i) => 's1e' + (i + 1)), 'Earlier regular episodes, preserving manual edit')
  await seek(102.5)
  await until(() => get('user-data/primio/countdown'), c => c.visible && c.key === 'outro:105', 'ending countdown')
  await click(1228, 532)
  await seek(106)
  assert.equal(await get('user-data/primio/request').catch(() => undefined), undefined, 'Cancelled ending does not launch next')
  // Force a window focus event without touching another application.
  await command('set_property', 'panscan', 1)
  await command('set_property', 'window-minimized', true)
  await until(() => get('user-data/primio/ui'), ui => ui.pip === true, 'PiP after cancelled ending')
  assert.equal(await get('panscan'), 0, 'PiP fits the real video')
  await until(() => get('osd-dimensions'), d => d.w > 480 && Math.abs(d.w / d.h - 4 / 3) < .025, 'PiP 4:3 window resize')
  await delay(240)
  await capture('pip-4x3')
  await command('keypress', 'MBTN_LEFT_DBL')
  await until(() => get('user-data/primio/ui'), ui => ui.pip === false, 'PiP restored')
  assert.equal(await get('panscan'), 1, 'Previous fit preference is restored')
  await seek(119.6)
  await until(() => get('user-data/primio/request'), r => r?.id === 's1e21' && r.auto && r.completed, 'next episode after complete ending')
})
await player('repeated-seeks', { skipSegments: [], autoNextEpisode: false, reduceMotion: false, seekForward: 20, seekBackward: 5 }, async ({ command, get, seek, capture }) => {
  await command('mouse', 1000, 460)
  await command('set_property', 'speed', 1.25)
  await command('set_property', 'pause', false)
  await command('keydown', 'MBTN_LEFT')
  await until(() => get('speed'), s => s === 2, 'stationary hold speed')
  await capture('hold-speed')
  await command('keyup', 'MBTN_LEFT')
  await until(() => get('speed'), s => s === 1.25, 'release restores 1.25x')
  await command('set_property', 'pause', true)
  await command('set_property', 'speed', 1)
  await seek(30)
  await command('mouse', 1000, 460)
  await command('keypress', 'MBTN_LEFT_DBL')
  await until(() => get('time-pos'), p => Math.abs(p - 50) < .15, 'first configured double click')
  await command('keypress', 'MBTN_LEFT_DBL')
  await until(() => get('time-pos'), p => Math.abs(p - 70) < .15, 'second configured double click')
  await command('keypress', 'MBTN_LEFT')
  await until(() => get('time-pos'), p => Math.abs(p - 90) < .15, 'additional tap in seek burst')
  await capture('forward-60')
  await command('mouse', 180, 460)
  await command('keypress', 'MBTN_LEFT_DBL')
  await until(() => get('time-pos'), p => Math.abs(p - 85) < .15, 'configured backwards double click')
  await command('keypress', 'MBTN_LEFT_DBL')
  await until(() => get('time-pos'), p => Math.abs(p - 80) < .15, 'cumulative backwards seek')
  await capture('backward-10')
})
await player('fallback', { skipSegments: [] }, async ({ command, get, seek, click }) => {
  await seek(57.5)
  await until(() => get('user-data/primio/countdown'), c => c.visible && c.key === 'next', 'fallback countdown')
  await click(1228, 532)
  await seek(119.6)
  assert.equal(await get('user-data/primio/request').catch(() => undefined), undefined, 'Fallback cancellation also blocks EOF auto next')
  await command('script-message-to', 'primio', 'next')
  await until(() => get('user-data/primio/request'), r => r?.id === 's1e21' && r.auto && !r.completed, 'manual next remains available')
})
const displays = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-Command',
  'Add-Type -AssemblyName System.Windows.Forms; ConvertTo-Json -Compress -InputObject @([System.Windows.Forms.Screen]::AllScreens | ForEach-Object { @{name=$_.DeviceName; width=$_.Bounds.Width; height=$_.Bounds.Height} })'],
  { encoding: 'utf8', windowsHide: true }).trim())
await player('screens-and-seasons', { displays, autoNextEpisode: false }, async ({ command, get, click, capture, seek }) => {
  await seek(10)
  await click(101, 672)
  await until(() => get('user-data/primio/ui'), ui => ui.panel === 'displays', 'screen icon')
  await click(1208, 69)
  await until(() => get('user-data/primio/ui'), ui => !ui.panel, 'panel close')
  await click(1230, 43)
  await until(() => get('user-data/primio/ui'), ui => ui.panel === 'episodes', 'episode header')
  await capture('season-in-header')
  const initialCursor=await get('cursor-autohide')
  await command('mouse',140,556)
  await command('keypress','mouse_move')
  await until(()=>get('cursor-autohide'),v=>v==='always','grab cursor')
  await click(926,286)
  await until(()=>get('user-data/primio/ui'),ui=>!ui.panel,'outside episode gallery')
  assert.equal(await get('cursor-autohide'),initialCursor)
  assert.equal(await get('pause'),true)
  await click(1230,43)
  await until(()=>get('user-data/primio/ui'),ui=>ui.panel==='episodes','reopen episodes')
  await click(345, 445)
  await until(() => get('user-data/primio/ui'), ui => ui.season === 2 && ui.selectedVideoId === 's2e1', 'switch season')
  await capture('season-two')
  await click(74, 371)
  await until(() => get('user-data/primio/request'), r => r?.id === 's2e1', 'episode selected from season two')
})
await player('multimonitor-focus', { displays, episodes: [], autoNextEpisode: false }, async ({ command, get, click, capture, seek }) => {
  await seek(10)
  await command('set_property', 'fullscreen', true)
  for (let i = 0; i < displays.length; i++) {
    await command('keypress', 'Ctrl+m')
    await until(() => get('user-data/primio/ui'), ui => ui.panel === 'displays', 'screen menu')
    await capture('screen-menu-' + i)
    const dimensions = await get('osd-dimensions'), scale = (await get('user-data/primio/ui')).scale
    const width = dimensions.w / scale, height = dimensions.h / scale
    await click(width - 180, Math.min(26,height*.035) + 112 + i * 60 + 24)
    await until(() => get('display-names'), names => names?.[0] === displays[i].name, 'display switch ' + i)
    await until(() => get('fullscreen'), value => value === true, 'fullscreen restored on destination')
    assert.equal((await get('user-data/primio/ui')).pip, false)
    assert(Math.abs(await get('time-pos') - 10) < .2, 'Screen switch keeps playback position')
  }
  await command('set_property', 'pause', false)
  const helper = spawn(binary, ['--no-config', '--pause=yes', '--volume=0', '--keep-open=yes', '--screen=0', '--geometry=320x240', '--title=Primio focus regression', video], { windowsHide: true, stdio: 'ignore' })
  try {
    console.log('Focus the owned window named Primio focus regression to verify fullscreen playback on the other display.')
    await until(() => get('focused'), focused => focused === false, 'focus on another owned window', Number(process.env.PRIMIO_QA_FOCUS_WAIT ?? 15000))
    await until(() => get('time-pos'), position => position > 11, 'unfocused playback keeps advancing')
    assert.equal(await get('fullscreen'), true)
    assert.equal(await get('window-minimized'), false)
    assert.equal((await get('user-data/primio/ui')).pip, false)
    await capture('fullscreen-without-focus')
  } finally { helper.kill() }
})
await writeFile(path.join(output, 'results.json'), JSON.stringify({ cases, ...(process.env.PRIMIO_PLAYER_CASES ? {} : { displaysTested: displays.length, fullscreenWithoutFocus: true, seasonSelectorInHeader: true, countdownSeconds: 3, clickCancelsOpeningAndEnding: true,
  manualSkipStillWorks: true, fixedEpisodeRowsAndCurrentScroll: true, priorEpisodesAfter50Percent: true,
  manualWatchedChoicePreserved: true, pipAspect4x3: true, cancelledFallbackPreventsAutoNext: true, luaErrors: false }) }, null, 2) + '\n')
console.log('PASS: native Windows cases: ' + cases.join(', '))
