import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { CheckCircle2, ChevronRight, ScanQrCode, Tv, X } from 'lucide-react'
import { api } from './platform'
import { t } from './i18n'
import { DialogShell } from './dialog-shell'
import './phone-tv.css'

type Ticket = { reference: string; code: string; expiresIn: number }
type Account = { account: number; email: string }
type Scan = { status: 'ok' | 'cancelled' | 'denied' | 'invalid'; reference?: string }
const reference = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const validCode = /^[BCDFGHJKLMNPQRSTVWXYZ23456789]{8}$/
const formatCode = (code: string) => code.replace(/^(.{4})(.+)$/, '$1 $2')

// Only the explicit decision sends an approval. A scan is a read-only lookup.
export function PhoneTv({ token, onClose, login }: {
  token: string; onClose: () => void; login: () => void
}) {
  const [code, setCode] = useState('')
  const [ticket, setTicket] = useState<Ticket>()
  const [who, setWho] = useState<Account>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [result, setResult] = useState('')
  const [manual, setManual] = useState(false)
  const lock = useRef(false)
  const mounted = useRef(true)
  const expiry = useRef<number | undefined>(undefined)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; clearTimeout(expiry.current) }
  }, [])
  const submit = <T,>(body: object) => api<T>('/account/tv', 'POST', body, token)
  const reset = (error = '') => {
    clearTimeout(expiry.current)
    setTicket(undefined)
    setCode('')
    setMessage(error)
  }
  async function run(action: 'scan' | 'manual' | 'approve' | 'deny') {
    if (lock.current) return
    const decision = action === 'approve' || action === 'deny'
    lock.current = true
    setBusy(true)
    setMessage('')
    try {
      if (decision) {
        if (!who || !ticket) return
        clearTimeout(expiry.current)
        const reply = await submit<{status: string}>({ action, account: who.account, reference: ticket.reference, code: ticket.code })
        if (!mounted.current) return
        if (reply.status !== (action === 'approve' ? 'approved' : 'denied')) throw Error()
        reset()
        setResult(action === 'approve' ? t('TV autorisée') : t('Connexion refusée'))
        return
      }
      let lookup: { reference: string } | { code: string }
      if (action === 'scan') {
        const scan = await invoke<Scan>('scan_tv_code').catch(() => null)
        if (!mounted.current || scan?.status === 'cancelled') return
        if (!scan || scan.status === 'denied') {
          setManual(true)
          setMessage(t('Caméra indisponible. Saisissez le code affiché sur la TV.'))
          return
        }
        if (scan.status !== 'ok' || !scan.reference || !reference.test(scan.reference)) {
          setMessage(t('Ce QR code ne correspond pas à une TV Primio.'))
          return
        }
        lookup = { reference: scan.reference }
      } else {
        if (!validCode.test(code)) return
        lookup = { code }
      }
      const account = await submit<Account>({ action: 'info' })
      if (!mounted.current) return
      if (!account.email || !Number.isInteger(account.account)) throw Error()
      const next = await submit<Ticket>({ action: 'preview', account: account.account, ...lookup })
      if (!mounted.current) return
      if (!validCode.test(next.code) || !reference.test(next.reference) ||
          ('reference' in lookup ? next.reference !== lookup.reference : next.code !== lookup.code) ||
          !Number.isInteger(next.expiresIn) || next.expiresIn < 1 || next.expiresIn > 300) throw Error()
      setWho(account)
      setTicket(next)
      setCode('')
      expiry.current = window.setTimeout(() => reset(t('Ce code a expiré.')), next.expiresIn * 1000)
    } catch (error) {
      if (!mounted.current) return
      const status = (error as {status?: number})?.status
      if (status === 401) return login()
      if (decision && !status) {
        reset()
        setResult(t('Vérifiez la connexion sur la TV avant de réessayer.'))
      } else reset(status === 410 ? t('Code incorrect ou expiré.') :
        status === 429 ? t('Trop de tentatives. Réessayez dans quelques minutes.') :
        t('Connexion impossible. Réessayez.'))
    } finally {
      lock.current = false
      if (mounted.current) setBusy(false)
    }
  }

  return <DialogShell title={t('Connecter une TV')} className="phone-tv" onClose={() => { if (!lock.current) onClose() }}>
    <div className="dialog-head">
      <strong>{t('Connecter une TV')}</strong>
      <button className="icon" aria-label={t('Fermer')} disabled={busy} onClick={onClose}><X /></button>
    </div>
    <div className="phone-tv-guide">
      {result ? <CheckCircle2 /> : <Tv />}
      <p role="status">{result || (ticket ? t('Vérifiez que ce code est identique sur votre TV.') : t('Sur la TV, choisissez « Se connecter avec le téléphone ».'))}</p>
      {ticket && <><strong dir="ltr">{formatCode(ticket.code)}</strong><small>{who?.email}</small></>}
    </div>
    {message && <p role="alert">{message}</p>}
    {result ? <button className="primary" onClick={onClose}>{t('Fermer')}</button> :
      ticket ? <>
        <button className="primary" disabled={busy} onClick={() => void run('approve')}>{t('Autoriser cette TV')}</button>
        <button className="secondary" disabled={busy} onClick={() => void run('deny')}>{t('Refuser')}</button>
      </> : <>
        <button className="primary" disabled={busy} onClick={() => void run('scan')}><ScanQrCode />{t('Scanner le QR code')}</button>
        {!manual ? <button className="secondary" disabled={busy} onClick={() => setManual(true)}>{t('Saisir le code')}<ChevronRight /></button> :
          <form onSubmit={e => { e.preventDefault(); void run('manual') }}>
            <input aria-label={t('Saisir le code')} autoComplete="off" autoCapitalize="characters" spellCheck={false}
              dir="ltr" placeholder="•••• ••••" value={formatCode(code)} disabled={busy}
              onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))} />
            <button type="submit" className="secondary" disabled={busy || !validCode.test(code)}>{t('Continuer')}</button>
          </form>}
      </>}
  </DialogShell>
}
