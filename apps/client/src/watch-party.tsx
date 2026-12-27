import { useEffect, useRef, useState } from 'react'
import { CalendarPlus,Signal,SignalMedium,SignalLow,ChevronRight, Ellipsis, Link2, MessageCircle, Play, Send, X } from 'lucide-react'
import { api, isDesktop } from './platform'
import { DialogShell } from './dialog-shell'
import { t } from './i18n'
import { episodeOrigin } from './anime-seasons'
import { circleCode, partyCode, JoinField, InviteCode } from './invitation'
import { MediaImage } from './media-image'
export { partyCode } from './invitation'
import type { Meta } from './types'

export type PartySeed = { meta: Meta; videoId: string; position: number }
export type Room = {
  code: string; joinCode?:string; name: string; type: string; id: string; videoId: string; host: boolean
  started?:boolean; participants?: Participant[]; me?: string; readyCount?: number; waiting?: boolean
  revision?: number; lastMessage?: number; messages?: ChatLine[]
  permanent?:boolean; epoch?: number; lastReaction?: number; canSwitch?: boolean; private?: boolean
  position: number; count: number; capacity: number; paused: boolean; advertise?: boolean
}
export type Invitation = { seed?: PartySeed; code?: string }
const latency=new Map<string,{ms:number;at:number}>()
export async function partyRequest(token:string,action:string,fields:object){
  const before=performance.now()
  const code=(fields as {code?:string}).code
  const previous=code&&latency.get(code)
  const rtt=previous&&before-previous.at<15000?previous.ms:undefined
  const room=await api<Room>('/account/party','POST',{action,protocol:3,...fields,rtt},token)
  const at=performance.now()
  if(room.code){
    if(latency.size>=24)latency.clear()
    latency.set(room.code,{ms:Math.min(10000,Math.max(1,Math.round(at-before))),at})
  }else if(code&&action==='leave')latency.delete(code)
  return room
}
export function Connection({rtt}:{rtt?:number}){
  if(!rtt)return null
  const Mark=rtt<120?Signal:rtt<300?SignalMedium:SignalLow
  return <span className="party-ping" data-rating={rtt<120?'good':rtt<300?'fair':'slow'} title={t('Temps aller-retour du salon')}>
    <Mark size={16} aria-hidden="true"/>{rtt} ms
  </span>
}

export function WatchParty({ invite, token, presence, login, start, close, joinCircle,plan }: {
  plan?:(seed:PartySeed)=>void;
  joinCircle:(code:string)=>void; invite: Invitation; token: string; presence: boolean; login: () => void
  start: (room: Room, meta?: Meta) => void; close: () => void
}) {
  const { seed } = invite
  const [input, setInput] = useState(invite.code ?? '')
  const [room, setRoom] = useState<Room>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [advertise, setAdvertise] = useState(false)
  const active = useRef(true)
  const code = partyCode(input)
  const circle = circleCode(input)
  const episode = seed?.meta.videos?.find(v=>v.id===seed.videoId)
  useEffect(() => {
    active.current = true
    return () => {active.current = false}
  }, [])
  const action = async () => {
    if (busy) return
    if (!token) { login(); return }
    if (!room && !seed && circle) { joinCircle(circle); return }
    setBusy(true)
    setError('')
    try {
      if (room) {
        const next = await partyRequest(token, room.host ? 'status' : 'join', {code:room.code})
        if (active.current) start({...next, advertise:next.host && advertise && presence}, seed?.meta)
      } else if (seed) {
        const source = episodeOrigin(seed.meta, seed.videoId)
        const next = await partyRequest(token,'create',{
          name:source.name.slice(0,240), type:source.type, id:source.id,
          videoId:seed.videoId, position:seed.position,
        })
        if (active.current) setRoom(next)
      } else if (code) {
        const next = await partyRequest(token,'peek',{code})
        if (active.current) setRoom(next)
      }
    } catch (e) {
      if (active.current) setError((e as {status?:number})?.status === 409
        ? t('La séance est complète.') : t('Séance indisponible. Vérifiez le lien et votre connexion.'))
    } finally { if (active.current) setBusy(false) }
  }
  const link = room ? 'https://primio.azks.fr/watch#'+room.code : ''
  const dismiss = () => {
    if (busy) return
    if (room?.host && seed) void partyRequest(token,'leave',{code:room.code}).catch(() => {})
    close()
  }
  return <DialogShell title="Watch Party" className={seed?'party-dialog party-feature':'party-dialog'} onClose={dismiss}>
    {seed&&<div className="party-art"><MediaImage src={seed.meta.background || episode?.thumbnail || seed.meta.poster} fallback={seed.meta.poster} eager/></div>}
    <div className="dialog-head">
      <h2>{!seed&&!room?t('Rejoindre'):'Watch Party'}</h2>
      <button className="icon" aria-label={t('Fermer')} disabled={busy} onClick={dismiss}><X /></button>
    </div>
    {!token ? <p>{t('Connectez-vous à Primio pour regarder ensemble.')}</p> : <>
      {(seed || room) && <div className="invitation-media">
        <div><h3>{seed?.meta.name ?? room?.name}</h3>
        {episode?.episode ? <small>{t('Saison {n}',{n:episode.season??1})} · {t('Épisode {n}',{n:episode.episode})}</small> : null}
        {room && !room.participants && <small>{room.count} / {room.capacity} · {room.paused ? t('En pause') : t('En cours de lecture')} · {Math.floor(room.position/60)}:{String(Math.floor(room.position%60)).padStart(2,'0')}</small>}
        </div>
      </div>}
      {!seed && !room && <form id="party-entry" onSubmit={e=>{e.preventDefault();if(code||circle)void action()}}>
        <JoinField value={input} change={value=>{setInput(value);setError('')}}/>
      </form>}
      {room?.host && !room.private && <InviteCode link={link} code={room.joinCode}/>}
      {room?.participants && <PartyLobby room={room} token={token} active={!busy} showMembers={!!room.host}/>}
      {room?.host && !room.private && isDesktop() && presence && <label className="party-opt">
        <input type="checkbox" checked={advertise} onChange={e => setAdvertise(e.target.checked)} />
        {t('Afficher le lien pour rejoindre la séance sur mon profil Discord')}
      </label>}
      {(seed || room)&&<p className="party-tip">{t('Chacun choisit sa source. La lecture démarre quand tout le monde est prêt.')}</p>}
    </>}
    {seed&&token&&!room&&plan&&<button className="secondary party-schedule" disabled={busy} onClick={()=>plan(seed)}>
      <CalendarPlus/>{t('Programmer une séance')}</button>}
    {error && <small role="alert">{error}</small>}
    <button className="primary" disabled={busy || (!!token && !seed && !room && !code&&!circle)} onClick={() => void action()}>
      {!token ? <ChevronRight/> : room ? <Play/> : seed ? <Link2/> : null}
      {!token ? t('Se connecter') : room ? room.host ? t('Choisir ma source') : t('Rejoindre la séance')
        : seed ? t('Inviter') : t('Continuer')}
    </button>
  </DialogShell>
}

type Participant = {
  id: string; name: string; host: boolean; control: boolean; eligible: boolean
  rtt?:number; prepared?:boolean; state: 'choosing' | 'loading' | 'ready'
}
type ChatLine = { id: number; name: string; author: string; text: string }

export function PartyLobby({ room, token, active = true, showMembers = false }: { room: Room; token: string; active?: boolean; showMembers?:boolean }) {
  const [snapshot, setSnapshot] = useState(room)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [offline, setOffline] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [expanded, setExpanded] = useState(showMembers)
  const [menu,setMenu]=useState('')
  const serial = useRef(0)
  const history = useRef<HTMLDivElement>(null)
  const {code} = room
  useEffect(() => {
    if (!active || busy) return
    const seq = ++serial.current
    let timer: ReturnType<typeof setTimeout>
    const update = async () => {
      try {
        const next = await partyRequest(token, 'status', {code})
        if (seq === serial.current) { setSnapshot(next); setOffline(false) }
      } catch {
        if (seq === serial.current) setOffline(true)
      }
      if (seq === serial.current) timer = setTimeout(update, 2200)
    }
    timer = setTimeout(update, 1200)
    return () => { ++serial.current; clearTimeout(timer) }
  }, [code, token, active, busy])
  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight
  }, [snapshot.lastMessage, expanded])
  const send = async (action: string, fields: object) => {
    if (busy || !active) return
    ++serial.current
    setBusy(true)
    setFailed(false)
    setConfirm('');setMenu('')
    try {
      setSnapshot(await partyRequest(token, action, {code,...fields}))
      if (action === 'chat') setDraft('')
      setOffline(false)
    } catch { setFailed(true) }
    finally { setBusy(false) }
  }
  if (!snapshot.participants) return null
  return <section className="party-lobby">
    <button type="button" className="party-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <span className="party-faces">{snapshot.participants.slice(0,3).map(p=><b key={p.id} aria-hidden="true">{Array.from(p.name)[0]?.toLocaleUpperCase()}</b>)}</span><strong>{t('Participants')}</strong>
      <span className="party-count">{snapshot.count} / {snapshot.capacity}</span>
      {!!snapshot.lastMessage&&<MessageCircle size={17}/>}<ChevronRight size={18}/>
    </button>
    {expanded&&<div className="party-ready">{snapshot.readyCount} / {snapshot.count} {t('prêts')}<progress max={snapshot.count} value={snapshot.readyCount}/></div>}
    {offline && <small role="status">{t('Reconnexion…')}</small>}
    {expanded && <>
      {snapshot.participants.map(p => <div key={p.id} className="party-person">
        <div><b>{p.name}{p.id === snapshot.me && ' · '+t('Vous')}</b> <Connection rtt={p.rtt}/>
          <small>{p.host && t('Hôte')+' · '}{p.control && t('Contrôle')+' · '}
            {p.state === 'ready' ? t('Prêt') : p.state === 'loading' ? t('Chargement') : t('Choix de la source')}</small>
        </div>
        {snapshot.host && (!p.host||!p.control) && <button className="party-more" aria-label={t('Autres options')+' · '+p.name}
          type="button" aria-expanded={menu===p.id} onClick={()=>{setMenu(menu===p.id?'':p.id);setConfirm('')}}><Ellipsis size={19}/></button>}
        {menu===p.id&&<div className="party-actions">
        {snapshot.host && p.eligible && !p.control && (p.host || p.state === 'ready') &&
          <button type="button" disabled={busy || !active} onClick={() => void send('control',{target:p.id})}>
            {p.host ? t('Reprendre le contrôle') : t('Donner le contrôle')}</button>}
        {snapshot.host && !p.host && <button type="button" disabled={busy || !active}
          onClick={() => confirm === p.id ? void send('kick',{target:p.id}) : setConfirm(p.id)}>
          {confirm === p.id ? t('Confirmer') : t('Retirer')}</button>}
        </div>}
      </div>)}
      <div className="party-log" role="log" ref={history}>
        {snapshot.messages?.map(m => <p key={m.id}><b>{m.name}</b> {m.text}</p>)}
      </div>
      <div className="party-compose">
        <input aria-label={t('Discussion')} placeholder={t('Écrire un message…')} maxLength={240}
          value={draft} disabled={busy || !active} onChange={e => setDraft(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && draft.trim()) {
            e.preventDefault(); e.stopPropagation(); void send('chat',{text:draft})
          }}}/>
        <button type="button" disabled={!draft.trim() || busy || !active} aria-label={t('Envoyer')} onClick={() => void send('chat',{text:draft})}><Send size={18}/></button>
      </div>
      {failed && <small role="alert">{t('Action impossible. Vérifiez le message ou la connexion.')}</small>}
    </>}
  </section>
}
