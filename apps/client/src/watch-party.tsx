import { useEffect, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { ChevronRight, Copy, Link2, MessageCircle, Play, Users, X } from 'lucide-react'
import { api, isDesktop, openLink } from './platform'
import { DialogShell } from './dialog-shell'
import { t } from './i18n'
import { episodeOrigin } from './anime-seasons'
import { playbackTitle } from './episodes'
import type { Meta } from './types'

export type PartySeed = { meta: Meta; videoId: string; position: number }
export type Room = {
  code: string; name: string; type: string; id: string; videoId: string; host: boolean
  participants?: Participant[]; me?: string; readyCount?: number; waiting?: boolean
  revision?: number; lastMessage?: number; messages?: ChatLine[]
  position: number; count: number; capacity: number; paused: boolean; advertise?: boolean
}
export type Invitation = { seed?: PartySeed; code?: string }
export function partyCode(input: string) {
  return /^(?:https:\/\/primio\.azks\.fr\/watch#|primio:\/\/party\/)?([a-zA-Z0-9_-]{16})$/.exec(input.trim())?.[1]
}
export const partyRequest = (token: string, action: string, fields: object) =>
  api<Room>('/account/party', 'POST', { action, protocol: 2, ...fields }, token)

export function WatchParty({ invite, token, presence, login, start, close }: {
  invite: Invitation; token: string; presence: boolean; login: () => void
  start: (room: Room, meta?: Meta) => void; close: () => void
}) {
  const { seed } = invite
  const [input, setInput] = useState(invite.code ?? '')
  const [room, setRoom] = useState<Room>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [advertise, setAdvertise] = useState(false)
  const active = useRef(true)
  const code = partyCode(input)
  useEffect(() => {
    active.current = true
    return () => {active.current = false}
  }, [])
  const action = async () => {
    if (busy) return
    if (!token) { login(); return }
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
  const share = async (discord: boolean) => {
    setError('')
    try {
      if (isTauri()) await invoke('copy_text', { text:link })
      else await navigator.clipboard.writeText(link)
      setCopied(true)
      if (discord) await openLink('https://discord.com/channels/@me')
    } catch { setError(t('Copiez le lien ci-dessus pour inviter vos amis.')) }
  }
  const dismiss = () => {
    if (busy) return
    if (room?.host && seed) void partyRequest(token,'leave',{code:room.code}).catch(() => {})
    close()
  }
  return <DialogShell title="Watch Party" className="party-dialog" onClose={dismiss}>
    <div className="dialog-head"><Users /><strong>Watch Party</strong>
      <button className="icon" aria-label={t('Fermer')} onClick={dismiss}><X /></button>
    </div>
    {!token ? <p>{t('Connectez-vous à Primio pour regarder ensemble.')}</p> : <>
      {(seed || room) && <h2>{seed ? playbackTitle(seed.meta,seed.videoId) : room?.name}</h2>}
      {!seed && !room && <label>{t('Lien ou code d’invitation')}
        <input autoFocus maxLength={96} value={input} onChange={e => setInput(e.target.value)}
          autoCapitalize="none" spellCheck={false} placeholder="https://primio.azks.fr/watch#…" />
      </label>}
      <p className="muted">{t('Chacun choisit sa source. La lecture démarre quand tout le monde est prêt.')}</p>
      {room && !room.participants && <p className="party-count"><Users size={18}/>{room.count} / {room.capacity} · {room.paused ? t('En pause') : t('En cours de lecture')} · {Math.floor(room.position/60)}:{String(Math.floor(room.position%60)).padStart(2,'0')}</p>}
      {room?.participants && <PartyLobby room={room} token={token} active={!busy}/>}
      {room?.host && <>
        <input aria-label={t('Lien d’invitation')} readOnly value={link} onFocus={e => e.currentTarget.select()} />
        <div className="party-share">
          <button className="secondary" onClick={() => void share(false)}><Copy />{t('Copier le lien')}</button>
          <button className="secondary" onClick={() => void share(true)}><MessageCircle />{t('Inviter sur Discord')}</button>
        </div>
        <small role="status">{copied ? t('Lien copié. Collez-le dans votre conversation.') : t('Toute personne connectée disposant du lien peut rejoindre la séance.')}</small>
        {isDesktop() && presence && <label className="party-opt">
          <input type="checkbox" checked={advertise} onChange={e => setAdvertise(e.target.checked)} />
          {t('Afficher le lien pour rejoindre la séance sur mon profil Discord')}
        </label>}
      </>}
    </>}
    {error && <small role="alert">{error}</small>}
    <button className="primary" disabled={busy || (!!token && !seed && !room && !code)} onClick={() => void action()}>
      {!token ? <ChevronRight/> : room ? <Play/> : <Link2/>}
      {!token ? t('Se connecter') : room ? room.host ? t('Lancer la séance') : t('Rejoindre la séance')
        : seed ? t('Créer une invitation') : t('Voir la séance')}
    </button>
  </DialogShell>
}

type Participant = {
  id: string; name: string; host: boolean; control: boolean; eligible: boolean
  state: 'choosing' | 'loading' | 'ready'
}
type ChatLine = { id: number; name: string; author: string; text: string }

export function PartyLobby({ room, token, active = true }: { room: Room; token: string; active?: boolean }) {
  const [snapshot, setSnapshot] = useState(room)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [offline, setOffline] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [expanded, setExpanded] = useState(false)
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
    setConfirm('')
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
      <Users size={17}/><strong>{t('Participants')}</strong>
      <span>{snapshot.readyCount} / {snapshot.count} {t('prêts')}</span>
      <MessageCircle size={16}/>{snapshot.lastMessage || ''}<ChevronRight size={17}/>
    </button>
    <progress max={snapshot.count} value={snapshot.readyCount}/>
    {offline && <small role="status">{t('Reconnexion…')}</small>}
    {expanded && <>
      {snapshot.participants.map(p => <div key={p.id} className="party-person">
        <div><b>{p.name}{p.id === snapshot.me && ' · '+t('Vous')}</b>
          <small>{p.host && t('Hôte')+' · '}{p.control && t('Contrôle')+' · '}
            {p.state === 'ready' ? t('Prêt') : p.state === 'loading' ? t('Chargement') : t('Choix de la source')}</small>
        </div>
        {snapshot.host && p.eligible && !p.control && (p.host || p.state === 'ready') &&
          <button type="button" disabled={busy || !active} onClick={() => void send('control',{target:p.id})}>
            {p.host ? t('Reprendre le contrôle') : t('Donner le contrôle')}</button>}
        {snapshot.host && !p.host && <button type="button" disabled={busy || !active}
          onClick={() => confirm === p.id ? void send('kick',{target:p.id}) : setConfirm(p.id)}>
          {confirm === p.id ? t('Confirmer') : t('Retirer')}</button>}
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
        <button type="button" disabled={!draft.trim() || busy || !active} onClick={() => void send('chat',{text:draft})}>{t('Envoyer')}</button>
      </div>
      {failed && <small role="alert">{t('Action impossible. Vérifiez le message ou la connexion.')}</small>}
    </>}
  </section>
}
