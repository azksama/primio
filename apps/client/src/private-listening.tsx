import { useEffect, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Headphones, PhoneOff } from 'lucide-react'
import { api } from './platform'
import { playbackUrl, streams } from './addons'
import { sourceFingerprint } from './source-preferences'
import { scopeId } from './local-scope'
import { t } from './i18n'
import type { RemotePlayback } from './handoff'
import type { Addon } from './types'

type Clock = {
  ok: boolean
  source: string
  language: string
  paused: boolean
  position: number
  speed: number
  ack: boolean
}
type Output = { ready: boolean; headset: boolean; duration: number; buffering: boolean }
type Props = { profileId: string; token: string; remote: RemotePlayback; addons: Addon[] }
export function audioTarget(c: Clock, rtt: number, offset: number) {
  return Math.max(
    0,
    c.position +
      (c.paused ? 0 : (Math.min(Math.max(0, rtt), 800) * c.speed) / 2000) +
      offset / 1000,
  )
}
export function PrivateListening({ profileId, token, remote, addons }: Props) {
  const [active, toggle] = useState(false),
    [status, message] = useState(''),
    [delay, adjust] = useState(0)
  const [listening, setListening] = useState(false)
  const offset = useRef(0),
    release = useRef<() => void>(() => {})
  const { session, videoId, type, duration } = remote
  useEffect(() => {
    if (!active) return
    const id = crypto.randomUUID(),
      controller = new AbortController()
    let current = true,
      task: ReturnType<typeof setTimeout> | undefined,
      source = '',
      started = false,
      ready = false
    const call = (action: string, data: object = {}) =>
      invoke<Output>('private_audio', { payload: { id, action, ...data } })
    const pulse = (action: string) =>
      api<Clock>(
        '/account/presence',
        'POST',
        { profileId, session, videoId, headphones: { action, id, source } },
        token,
      )
    const stop = (reason = '', requested = false) => {
      if (!current) return
      current = false
      clearTimeout(task)
      controller.abort()
      if (started) {
        void call('stop').catch(() => {})
        if (requested) void pulse('stop').catch(() => {})
      }
      if (reason) {
        message(reason)
        toggle(false)
        setListening(false)
      }
    }
    // Only the explicit release action may restore the speaker without pausing.
    // An unmount, a lost session or an unplug must expire safely on the PC.
    release.current = () => stop('', true)
    const hidden = () => {
      if (document.hidden) stop(t('Écoute privée interrompue'))
    }
    document.addEventListener('visibilitychange', hidden)
    const now = () => performance.now()
    const begin = now()
    const tick = async () => {
      try {
        const from = now()
        const clock = await pulse(ready ? 'ready' : 'inspect')
        if (!current) return
        if (!clock.ok || clock.source !== source || !Number.isFinite(clock.position))
          return stop(t('La séance a changé ou la connexion est indisponible.'))
        const output = await call('sync', {
          position: audioTarget(clock, now() - from, offset.current),
          duration,
          speed: clock.speed,
          paused: clock.paused,
          ack: clock.ack,
        })
        if (!current) return
        if (!output.headset) return stop(t('Branchez un casque ou des écouteurs.'))
        if (output.ready && Math.abs(output.duration - duration) > 2)
          return stop(t('La durée de cette source est différente.'))
        ready = output.ready && !output.buffering
        if (!clock.ack && now() - begin > 35000)
          return stop(t('Le téléphone n’a pas pu se synchroniser.'))
        setListening(clock.ack && ready)
        message(
          clock.ack && ready
            ? clock.paused
              ? t('En pause')
              : t('Audio synchronisé')
            : t('Synchronisation…'),
        )
        task = setTimeout(() => void tick(), ready ? 750 : 500)
      } catch {
        stop(t('Écoute privée interrompue'))
      }
    }
    async function start() {
      try {
        message(t('Recherche de la même source…'))
        const c = await pulse('inspect')
        if (!current) return
        if (!c.ok || !c.source)
          return stop(t('La séance a changé ou la connexion est indisponible.'))
        source = c.source
        const options = await streams(addons, type, videoId, undefined, controller.signal)
        if (!current) return
        const results = await Promise.all(
          options.items
            .filter((s) => s.url?.startsWith('https://'))
            .slice(0, 200)
            .map(async (item) => ({
              item,
              key: await scopeId(session + (await sourceFingerprint(item))),
            })),
        )
        if (!current) return
        const match = results.find((r) => r.key === source)?.item
        if (!match) return stop(t('Cette source est indisponible sur le téléphone.'))
        started = true
        const output = await call('start', {
          url: playbackUrl(match),
          language: c.language,
          position: c.position,
          headers: match.behaviorHints?.proxyHeaders?.request ?? {},
        })
        if (!current) {
          void call('stop').catch(() => {})
          return
        }
        if (!output.headset) return stop(t('Branchez un casque ou des écouteurs.'))
        await tick()
      } catch {
        stop(t('Écoute privée indisponible. Vérifiez le casque et la source.'))
      }
    }
    void start()
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      stop()
    }
  }, [active, profileId, session, videoId, token, duration, type, addons])
  return (
    <section className="private-listening" data-live={active && listening}>
      <button
        className="row"
        aria-pressed={active}
        onClick={() => {
          if (active) release.current()
          message('')
          setListening(false)
          toggle(!active)
        }}
      >
        {active ? <PhoneOff /> : <Headphones />}
        <strong>{active ? t('Arrêter l’écoute') : t('Écoute privée')}</strong>
      </button>
      <small role="status">
        {status ||
          t(
            'Le téléphone rouvre la même source en audio seul. Gardez cette fenêtre ouverte avec vos écouteurs.',
          )}
      </small>
      {active && (
        <label>
          {t('Décalage audio')}
          <output>
            {delay > 0 ? '+' : ''}
            {delay} ms
          </output>
          <input
            type="range"
            min={-1500}
            max={1500}
            step={25}
            value={delay}
            onChange={(event) => {
              offset.current = Number(event.target.value)
              adjust(offset.current)
            }}
          />
        </label>
      )}
    </section>
  )
}
