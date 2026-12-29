import { useCallback, useEffect, useRef, useState } from 'react'
import { api, isAndroid } from './platform'

export type DevicePlatform = 'windows' | 'android' | 'tv'

export type RemotePlayback = {
  session: string
  platform: DevicePlatform
  id: string
  type: string
  name: string
  poster?: string
  category?: 'anime'
  seasonCount?: number
  videoId: string
  position: number
  duration: number
  paused?: boolean
  season?: number
  episode?: number
  updatedAt: number
}

export type RemoteCommandType =
  'pause' | 'toggle_pause' | 'seek' | 'volume' | 'mute' | 'next' | 'close'

export type RemoteCommand = {
  type: RemoteCommandType
  delta?: number
}

export function currentDevicePlatform(): DevicePlatform {
  return isAndroid() ? 'android' : 'windows'
}

export function isOtherDevicePlayback(
  playback: RemotePlayback | null | undefined,
  current: DevicePlatform = currentDevicePlatform(),
): playback is RemotePlayback {
  return Boolean(
    playback &&
    playback.session &&
    (playback.platform === 'windows' ||
      playback.platform === 'android' ||
      playback.platform === 'tv') &&
    playback.platform !== current &&
    playback.id &&
    playback.type &&
    playback.videoId &&
    playback.duration > 0,
  )
}

export function formatTimecode(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  const ss = String(rest).padStart(2, '0')
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`
  return `${minutes}:${ss}`
}

export function remoteCommandPayload(
  profileId: string,
  session: string,
  command: RemoteCommand,
): { profileId: string; session: string; command: RemoteCommand } {
  const range = command.type === 'seek' ? 600 : command.type === 'volume' ? 100 : 0
  const delta =
    range > 0 && typeof command.delta === 'number' && Number.isFinite(command.delta)
      ? Math.max(-range, Math.min(range, command.delta))
      : undefined
  return {
    profileId,
    session,
    command: delta === undefined ? { type: command.type } : { type: command.type, delta },
  }
}

export async function sendRemoteCommand(
  profileId: string,
  session: string,
  token: string,
  command: RemoteCommand,
): Promise<boolean> {
  if (!profileId || !session || !token) return false
  const result = await api<{ ok?: boolean }>(
    '/account/presence',
    'POST',
    remoteCommandPayload(profileId, session, command),
    token,
  ).catch(() => null)
  return result?.ok === true
}

export type TvMedia = Pick<RemotePlayback, 'id' | 'type' | 'name' | 'videoId' | 'position'>

export async function sendToTv(profileId: string, token: string, receiver: string, media: TvMedia) {
  const { id, type, name, videoId, position } = media
  const result = await api<{ ok: boolean }>(
    '/account/presence',
    'POST',
    {
      profileId,
      tv: {
        op: 'send',
        receiver,
        media: { id, type, name: name.slice(0, 500), videoId, position },
      },
    },
    token,
  ).catch(() => null)
  return result?.ok === true
}

/**
 * Polls the account presence relay for an active playback on another platform
 * under the same profile so the user can hand off playback with one tap/click.
 */
export function useRemotePlayback(
  scope: string,
  token: string,
  active: boolean,
  tv = false,
  receive?: (media: TvMedia) => void,
) {
  const [remote, setRemote] = useState<RemotePlayback | null>(null)
  const [dismissed, setDismissed] = useState('')
  const platform = tv ? 'tv' : currentDevicePlatform()
  const [receiver, setReceiver] = useState('')
  const listener = useRef(receive)
  listener.current = receive
  const available = !!receive

  useEffect(() => {
    setRemote(null)
    setReceiver('')
    if (!active || !token) return
    let profileId = ''
    try {
      const parsed = JSON.parse(scope)
      if (Array.isArray(parsed) && typeof parsed[1] === 'string') profileId = parsed[1]
    } catch {
      return
    }
    if (!profileId) return

    const id = tv && available ? crypto.randomUUID() : ''
    const ready = () =>
      document.visibilityState === 'visible' && !document.querySelector('dialog[open]')
    let current = true
    let polling = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = (ms: number) => {
      clearTimeout(timer)
      if (!current) return
      timer = setTimeout(() => void poll(), ms)
    }
    const poll = async () => {
      if (!current || polling) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        schedule(5000)
        return
      }
      polling = true
      const listen = id && ready()
      const result = await api<{ playback?: RemotePlayback; receiver?: string; offer?: string }>(
        '/account/presence',
        'POST',
        listen ? { profileId, tv: { op: 'listen', receiver: id } } : { profileId },
        token,
      ).catch(() => null)
      if (!current) return
      setReceiver((!tv && result?.receiver) || '')
      const next = isOtherDevicePlayback(result?.playback, platform) ? result.playback : null
      setRemote((previous) =>
        previous?.session === next?.session &&
        previous?.updatedAt === next?.updatedAt &&
        previous?.paused === next?.paused
          ? previous
          : next,
      )
      if (listen && result?.offer && ready() && listener.current) {
        const accepted = await api<{ media?: TvMedia }>(
          '/account/presence',
          'POST',
          {
            profileId,
            tv: { op: 'take', receiver: id, offer: result.offer },
          },
          token,
        ).catch(() => null)
        if (current && accepted?.media && ready()) listener.current?.(accepted.media)
      }
      polling = false
      schedule(id ? 2200 : 5000)
    }
    const wake = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') void poll()
    }
    void poll()
    window.addEventListener('focus', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      current = false
      clearTimeout(timer)
      window.removeEventListener('focus', wake)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [active, platform, scope, token, tv, available])

  const clear = useCallback(() => setRemote(null), [])
  const dismissSession = useCallback((session: string) => setDismissed(session), [])
  const visible = remote && remote.session !== dismissed ? remote : null
  return {
    remote: active ? visible : null,
    receiver: active ? receiver : '',
    clear,
    dismissSession,
  }
}
