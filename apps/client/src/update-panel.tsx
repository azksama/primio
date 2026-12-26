import { Choice } from './components'
import { useEffect, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { Download, RefreshCw } from './icons'
import { DialogShell } from './dialog-shell'
import { t } from './i18n'
import { readSecure, writeSecure } from './platform'
interface Update {
  version: string
  size: number
  downloaded: boolean
  channel: string
  notes?: string
}
export function UpdateChannel({ onChange }: { onChange: () => void }) {
  const [channel, setChannel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  useEffect(() => {
    void readSecure('updateChannel')
      .then(value => setChannel(value === 'preview' ? 'preview' : 'stable'))
      .catch(() => setError(true))
  }, [])
  return <div className="update-channel">
    <Choice label={t('Canal de mise à jour')} value={channel || 'stable'} disabled={!channel || busy}
      options={[[ 'stable', t('Stable') ], [ 'preview', t('Bêta') ]]} onChange={async value=>{
        setBusy(true)
        setError(false)
        try {
          await writeSecure('updateChannel', value)
          setChannel(value)
          onChange()
          window.dispatchEvent(new Event('primio-check-update'))
        } catch { setError(true) } finally { setBusy(false) }
      }}/>
    <small>{t('La bêta inclut les versions de test. Revenir au canal stable conserve la version installée jusqu’à la prochaine mise à jour stable plus récente.')}</small>
    {error && <small role="alert">{t('Impossible d’enregistrer')}</small>}
  </div>
}

function Changelog({ notes }: { notes: string }) {
  // Render the subset used in release notes as React text. No raw HTML or remote images.
  const lines = notes.split(/\r?\n/).filter(line => line.trim() && !/^# Primio [0-9]/.test(line))
  if (!lines.length) return null
  return <section tabIndex={0} className="update-notes" aria-label={t('Nouveautés')}>
    <h3>{t('Nouveautés')}</h3>
    {lines.map((line, i) => {
      const text = line.replace(/^#{1,4}\s+/, '').replace(/\*\*/g, '').replace(/^[-*] /, '• ')
      return line.startsWith('#') ? <h4 key={i}>{text}</h4> : <p key={i}>{text}</p>
    })}
  </section>
}

export function UpdatePanel({ ready }: { ready: boolean }) {
  const [update, setUpdate] = useState<Update | null>(null),
    [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [downloaded, setDownloaded] = useState(false),
    [error, setError] = useState(''),
    [progress, setProgress] = useState(0)
  const checks = useRef(Promise.resolve())
  useEffect(() => {
    if (!ready || !isTauri()) return
    // Native checks hold the download lock until the entire manifest read
    // completes. Only the newest request may display its result or error.
    let latest = 0
    const check = (manual = false) => {
      const request = ++latest
      checks.current = checks.current.then(async () => {
        if (request !== latest) return
        try {
          const next = await invoke<Update | null>('update_check')
          if (request !== latest) return
          setUpdate(next)
          setDownloaded(next?.downloaded ?? false)
          setProgress(next?.downloaded ? 1 : 0)
          setError('')
          if (next || manual) setOpen(true)
        } catch (e) {
          if (manual && request === latest) {
            setUpdate(null)
            setError(String(e))
            setOpen(true)
          }
        }
      })
    }
    const handler = () => check(true)
    window.addEventListener('primio-check-update', handler)
    check()
    return () => {
      latest++
      window.removeEventListener('primio-check-update', handler)
    }
  }, [ready])
  useEffect(() => {
    if (!isTauri()) return
    const stop = listen<{ received: number; total: number }>('update-progress', (e) =>
      setProgress(e.payload.total > 0 ? Math.max(0, Math.min(1, e.payload.received / e.payload.total)) : 0),
    )
    return () => {
      void stop.then((fn) => fn())
    }
  }, [])
  if (!open) return null
  return (
    <DialogShell className="update-dialog"
      title={t('Mises à jour')}
      onClose={() => {
        if (!busy) setOpen(false)
      }}
    >
      <h2>{t(update ? 'Mise à jour disponible' : 'Mises à jour')}</h2>
      <p>
        {update
          ? `Primio ${update.version} · ${update.channel === 'preview' ? t('Bêta') : t('Stable')} · ${Math.ceil(update.size / 1e6)} MB`
          : error
            ? ''
            : t('Votre application est à jour.')}
      </p>
      {update?.notes && <Changelog notes={update.notes} />}
      {update && (busy || downloaded) && <div className="update-transfer" role="status">
        <div className="update-transfer-label"><strong>{t(downloaded ? 'Prête à installer' : 'Téléchargement…')}</strong><span>{Math.round(progress * 100)} %</span></div>
        <progress value={progress} max={1} aria-label={t('Téléchargement')} />
        <small>{downloaded ? t('Le fichier a été vérifié. Vous pouvez reprendre l’installation.') : `${Math.round(progress * update.size / 1e6)} / ${Math.ceil(update.size / 1e6)} MB`}</small>
      </div>}
      {error && <p role="alert">{error}</p>}
      {update && (
        <button
          className="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            setError('')
            try {
              if (downloaded) await invoke('update_install')
              else {
                await invoke('update_download', { version: update.version })
                setDownloaded(true)
              }
            } catch (e) {
              setError(String(e))
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? <RefreshCw /> : <Download />}
          {t(
            busy
              ? downloaded ? 'Installation…' : 'Téléchargement…'
              : downloaded
                ? 'Installer et redémarrer'
                : 'Télécharger la mise à jour',
          )}
        </button>
      )}
      <button className="secondary" disabled={busy} onClick={() => setOpen(false)}>
        {t(update ? 'Plus tard' : 'Fermer')}
      </button>
    </DialogShell>
  )
}
