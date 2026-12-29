import { useEffect, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { DialogShell } from './dialog-shell'
import type { Authenticated } from './email-verification'
import { History, RefreshCw, X } from './icons'
import { t } from './i18n'
import { api } from './platform'
import './tv-pairing.css'

interface Ticket {
  reference: string
  code: string
  device: string
  expiresIn: number
  interval: number
}
interface Status {
  status: 'waiting' | 'approved' | 'expired' | 'denied'
  expiresIn?: number
}
type Phase = 'loading' | 'waiting' | 'offline' | 'connecting' | 'denied' | 'expired' | 'failed' | 'wrong'
type PairingProps = {
  onConnected: (session: Authenticated) => Promise<void>
  onRemote: () => void
  onClose: () => void
  owner?: string
}

function Validity({ until }: { until: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.ceil((until - now) / 1000))
  const time = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
  return <span className="tv-pair-time"><History />{t('Expire dans {time}', { time })}</span>
}

export function TvPairing({ onConnected, onRemote, onClose, owner }: PairingProps) {
  const [phase, setPhase] = useState<Phase>('loading')
  const [attempt, setAttempt] = useState(0)
  const [display, setDisplay] = useState<{ code: string; url: string; until: number }>()
  const connected = useRef(onConnected)
  connected.current = onConnected
  const working = phase === 'connecting'
  const retry = ['denied', 'expired', 'failed', 'wrong'].includes(phase)
  const retryButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (retry) retryButton.current?.focus()
  }, [retry])

  useEffect(() => {
    let closed = false, consumed = false, until = 0
    let ticket: Ticket | undefined
    let timer: ReturnType<typeof setTimeout>, expiry: ReturnType<typeof setTimeout>
    const cancel = (device: string) => {
      void api('/auth/tv/cancel', 'POST', { device }).catch(() => {})
    }
    const finish = (state: Phase) => {
      clearTimeout(timer)
      clearTimeout(expiry)
      if (!closed) {
        setDisplay(undefined)
        setPhase(state)
      }
    }
    const check = async () => {
      if (closed || !ticket || consumed) return
      if (Date.now() >= until) return finish('expired')
      const { device, interval } = ticket
      if (document.hidden || !navigator.onLine) {
        if (!navigator.onLine) setPhase('offline')
        timer = setTimeout(check, interval * 1000)
        return
      }
      let reply: Status
      try {
        reply = await api<Status>('/auth/tv/status', 'POST', { device })
      } catch (error) {
        if (closed || Date.now() >= until) return
        setPhase('offline')
        const retryAfter = Number((error as {data?:{retryAfter?:number}})?.data?.retryAfter)
        timer = setTimeout(check, Math.max(interval * 2, retryAfter || 0) * 1000)
        return
      }
      if (closed || Date.now() >= until) return
      if (reply.status === 'waiting') {
        setPhase('waiting')
        timer = setTimeout(check, interval * 1000)
        return
      }
      if (reply.status !== 'approved') return finish(reply.status === 'denied' ? 'denied' : 'expired')
      // Only status checks may be retried. Never repeat an ambiguous redemption.
      finish('connecting')
      let session: Authenticated | undefined
      try {
        session = await api<Authenticated>('/auth/tv/redeem', 'POST', { device })
        consumed = true
        const address = session.user?.email
        if (!session.token || !address || closed || (owner && owner.trim().toLowerCase() !== address.trim().toLowerCase())) {
          if (session.token) void api('/account/logout', 'POST', {}, session.token).catch(() => {})
          return finish(owner && address ? 'wrong' : 'failed')
        }
        await connected.current(session)
      } catch {
        if (session?.token) void api('/account/logout', 'POST', {}, session.token).catch(() => {})
        finish('failed')
      }
    }
    const request = async () => {
      if (closed) return
      setPhase('loading')
      try {
        const response = await api<Ticket>('/auth/tv/start', 'POST', {})
        if (closed) return cancel(response.device)
        if (!/^[a-f0-9-]{36}$/.test(response.reference) || !/^[A-Z2-9]{8}$/.test(response.code) ||
            !/^[\w-]{43}$/.test(response.device) || !Number.isInteger(response.expiresIn) ||
            response.expiresIn < 1 || response.expiresIn > 600 ||
            !Number.isInteger(response.interval) || response.interval < 2 || response.interval > 30) {
          return finish('failed')
        }
        ticket = response
        until = Date.now() + ticket.expiresIn * 1000
        setDisplay({
          code: ticket.code.slice(0, 4) + ' ' + ticket.code.slice(4),
          url: 'https://primio.azks.fr/tv#' + ticket.reference,
          until,
        })
        setPhase('waiting')
        timer = setTimeout(check, ticket.interval * 1000)
        expiry = setTimeout(() => finish('expired'), ticket.expiresIn * 1000)
      } catch {
        finish('failed')
      }
    }
    // A strict-mode remount or an immediate Back must not issue two tickets.
    timer = setTimeout(request, 0)
    return () => {
      closed = true
      clearTimeout(timer)
      clearTimeout(expiry)
      if (ticket && !consumed) cancel(ticket.device)
    }
  }, [attempt, owner])

  const title = t('Connectez votre TV')
  return (
    <DialogShell className="tv-pair" title={title} onClose={() => { if (!working) onClose() }}>
      <button className="icon tv-pair-close" aria-label={t('Fermer')} disabled={working} onClick={onClose}><X /></button>
      <div className="tv-pair-media">
        {display
          ? <QRCodeSVG value={display.url} level="M" marginSize={4} size={384} title={t('Scanner avec le téléphone')} />
          : <img src="/brand/mark.svg" alt="Primio" />}
      </div>
      <div className="tv-pair-copy">
        <h2>{title}</h2>
        {display && <>
          <p>{t('Dans Primio sur votre téléphone, ouvrez votre profil puis « Connecter une TV ».')}</p>
          <p>{t('Ou saisissez ce code sur')} <b dir="ltr">primio.azks.fr/tv</b></p>
          <strong className="tv-pair-code" dir="ltr">{display.code}</strong>
          {phase === 'offline' ? <p role="status">{t('En attente du réseau…')}</p> : <Validity until={display.until} />}
        </>}
        {!display && <p role="status">
          {phase === 'denied' ? t('Connexion refusée sur le téléphone.') :
            phase === 'expired' ? t('Ce code a expiré.') :
            phase === 'wrong' ? t('Reconnectez-vous au même compte pour conserver vos modifications.') :
            phase === 'failed' ? t('Connexion impossible. Réessayez.') :
            working ? t('Connexion en cours…') : t('Chargement…')}
        </p>}
        <div className="tv-pair-actions">
          {retry && <button className="primary" ref={retryButton} onClick={() => {
            setPhase('loading')
            setAttempt(n => n + 1)
          }}>
            <RefreshCw />{t('Nouveau code')}
          </button>}
          <button className="secondary" disabled={working} onClick={onRemote}>{t('Utiliser la télécommande')}</button>
        </div>
      </div>
    </DialogShell>
  )
}
