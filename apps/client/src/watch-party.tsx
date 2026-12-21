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
  position: number; count: number; capacity: number; paused: boolean; advertise?: boolean
}
export type Invitation = { seed?: PartySeed; code?: string }
export function partyCode(input: string) {
  return /^(?:https:\/\/primio\.azks\.fr\/watch#|primio:\/\/party\/)?([a-zA-Z0-9_-]{16})$/.exec(input.trim())?.[1]
}
export const partyRequest = (token: string, action: string, fields: object) =>
  api<Room>('/account/party', 'POST', { action, ...fields }, token)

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
  useEffect(() => {
    if (!room?.host) return
    let mounted = true
    const id = room.code
    const timer = setInterval(() => {
      void partyRequest(token, 'status', {code:id}).then(next => {
        if (mounted) setRoom(next)
      }).catch(() => {})
    }, 5000)
    return () => { mounted = false; clearInterval(timer) }
  }, [room?.host, room?.code, token])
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
      <p className="muted">{t('L’hôte contrôle la lecture. Chaque participant choisit sa propre source.')}</p>
      {room && <p className="party-count"><Users size={18}/>{room.count} / {room.capacity} · {room.paused ? t('En pause') : t('En cours de lecture')} · {Math.floor(room.position/60)}:{String(Math.floor(room.position%60)).padStart(2,'0')}</p>}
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
