import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Cast, Pause, Play, X } from './icons'
import { Square } from 'lucide-react'
import { DialogShell } from './dialog-shell'
import { isAndroid } from './platform'
import { t } from './i18n'
import type { Meta, Stream } from './types'
import './cast-panel.css'

export type CastTarget = {
  meta: Meta
  videoId: string
  stream: Stream
  position: number
  profileId: string
  connected?: string
}
type Status = { position: number; duration: number; connected?: boolean }
export function CastPanel({
  target,
  onClose,
  onProgress,
}: {
  target: CastTarget
  onClose: () => void
  onProgress: (position: number, duration: number) => void
}) {
  const [devices, setDevices] = useState<{ id: string; name: string }[]>([])
  const [connection, setConnection] = useState(target.connected ?? ''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [status, setStatus] = useState<Status>({ position: target.position, duration: 0 })
  const [preview, setPreview] = useState<number>()
  const dragging = useRef(false)
  const progress = useRef(onProgress)
  progress.current = onProgress
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const command = (id: string, action: string, position?: number) =>
    id === 'google' || id.startsWith('google:')
      ? invoke<Status>('google_cast', {
          action,
          data: {
            id,
            url: target.stream.url,
            title: target.meta.name,
            position: position ?? target.position,
          },
        })
      : invoke<Status>('cast_control', {
          id,
          action,
          url: target.stream.url,
          position: position ?? null,
        })
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch {
      if (alive.current)
        setError(
          t(
            'Diffusion impossible. Vérifiez le réseau et la compatibilité de la source avec le téléviseur.',
          ),
        )
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  const discover = () =>
    run(async () => {
      const found = await invoke<{ id: string; name: string }[]>('cast_discover')
      if (alive.current) setDevices(found)
    })
  useEffect(() => {
    if (!connection && !Object.keys(target.stream.behaviorHints?.proxyHeaders?.request ?? {}).length)
      void discover()
  }, [connection])
  useEffect(() => {
    if (!connection) return
    let stopped = false,
      polling = false
    const poll = async () => {
      if (polling) return
      polling = true
      try {
        const next = await command(connection, 'status')
        if (!stopped) {
          if (next.connected === false) {
            setConnection('')
            return
          }
          setError('')
          setStatus(next)
          if (next.duration > 0 && Number.isFinite(next.position))
            progress.current(next.position, next.duration)
        }
      } catch {
        if (!stopped) setError(t('Le téléviseur ne répond pas.'))
      } finally {
        polling = false
      }
    }
    void poll()
    const timer = setInterval(poll, 5000)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [connection])
  const connect = (id: string) =>
    run(async () => {
      await command(id, 'load')
      if (!alive.current) return
      setConnection(id)
      if (id !== 'google' && target.position > 0) await command(id, 'seek', target.position)
    })
  const protectedSource =
    Object.keys(target.stream.behaviorHints?.proxyHeaders?.request ?? {}).length > 0
  const close = () => {
    if (connection.startsWith('google:')) void command(connection, 'detach').catch(() => {})
    onClose()
  }
  const seek = (position: number) => {
    dragging.current = false
    setPreview(undefined)
    setStatus((s) => ({ ...s, position }))
    void run(() => command(connection, 'seek', position))
  }
  const elapsed = (v: number) => {
    const seconds = Math.max(0, Math.floor(v))
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .slice(seconds >= 3600 ? 0 : 1)
      .map((x, i) => (i ? String(x).padStart(2, '0') : String(x)))
      .join(':')
  }
  return (
    <DialogShell className="cast-panel" title={t('Diffuser sur un téléviseur')} onClose={close}>
      <div className="dialog-head">
        <Cast />
        <strong>{target.meta.name}</strong>
        <button className="icon" aria-label={t('Fermer')} onClick={close}><X /></button>
      </div>
      {protectedSource ? (
        <p role="status">
          {t(
            'Cette source exige des en-têtes privés. Choisissez une source directe pour la diffusion.',
          )}
        </p>
      ) : connection ? (
        <>
          <p role="status">
            {connection.startsWith('google')
              ? 'Chromecast'
              : devices.find((d) => d.id === connection)?.name}
          </p>
          <input
            aria-label={t('Position de lecture')}
            type="range"
            min="0"
            max={Math.max(status.duration, 1)}
            value={preview ?? status.position}
            disabled={busy || !status.duration}
            onPointerDown={(e) => {
              dragging.current = true
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerCancel={() => { dragging.current = false; setPreview(undefined) }}
            onPointerUp={e => { if (dragging.current) seek(+e.currentTarget.value) }}
            onChange={(e) => {
              if (dragging.current) setPreview(+e.target.value)
              else seek(+e.target.value)
            }}
          />
          <div className="cast-time"><span>{elapsed(preview ?? status.position)}</span><span>{elapsed(status.duration)}</span></div>
          <div className="collection-actions">
            <button
              disabled={busy}
              aria-label={t('Lecture')}
              onClick={() => void run(() => command(connection, 'play'))}
            >
              <Play />
            </button>
            <button
              disabled={busy}
              aria-label={t('Pause')}
              onClick={() => void run(() => command(connection, 'pause'))}
            >
              <Pause />
            </button>
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await command(connection, 'stop')
                  setConnection('')
                })
              }
            >
              <Square size={17} fill="currentColor" />
              {t('Arrêter')}
            </button>
          </div>
          <p className="muted">
            {t(
              'Gardez cette télécommande ouverte pour enregistrer la progression de la diffusion.',
            )}
          </p>
        </>
      ) : (
        <div className="cast-devices">
          {isAndroid() && (
            <button disabled={busy} onClick={() => void connect('google')}>
              <Cast />
              Google Cast / Android TV
            </button>
          )}
          <p className="muted">DLNA · {t('Même réseau Wi-Fi')}</p>
          {devices.map((d) => (
            <button disabled={busy} key={d.id} onClick={() => void connect(d.id)}>
              <Cast />
              {d.name}
            </button>
          ))}
          {!devices.length && (
            <p role="status">
              {t(busy ? 'Recherche de téléviseurs…' : 'Aucun téléviseur DLNA détecté.')}
            </p>
          )}
          <button disabled={busy} onClick={() => void discover()}>
            {t('Actualiser')}
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </DialogShell>
  )
}
