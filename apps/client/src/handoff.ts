import { useCallback, useEffect, useState } from 'react'
import { api, isAndroid } from './platform'

export type DevicePlatform = 'windows' | 'android'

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
  | 'pause'
  | 'toggle_pause'
  | 'seek'
  | 'volume'
  | 'mute'
  | 'next'
  | 'close'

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
      (playback.platform === 'windows' || playback.platform === 'android') &&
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

/**
 * Polls the account presence relay for an active playback on another platform
 * under the same profile so the user can hand off playback with one tap/click.
 */
export function useRemotePlayback(scope: string, token: string, active: boolean) {
  const [remote, setRemote] = useState<RemotePlayback | null>(null)
  const [dismissed, setDismissed] = useState('')
  const platform = currentDevicePlatform()

  useEffect(() => {
    setRemote(null)
    if (!active || !token) return
    let profileId = ''
    try {
      const parsed = JSON.parse(scope)
      if (Array.isArray(parsed) && typeof parsed[1] === 'string') profileId = parsed[1]
    } catch {
      return
    }
    if (!profileId) return

    let current = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = (ms: number) => {
      clearTimeout(timer)
      if (!current) return
      timer = setTimeout(() => void poll(), ms)
    }
    const poll = async () => {
      if (!current) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        schedule(5000)
        return
      }
      const result = await api<{ active?: boolean; playback?: RemotePlayback }>(
        '/account/presence',
        'POST',
        { profileId },
        token,
      ).catch(() => null)
      if (!current) return
      setRemote(isOtherDevicePlayback(result?.playback, platform) ? result.playback : null)
      schedule(5000)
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
  }, [active, platform, scope, token])

  const clear = useCallback(() => setRemote(null), [])
  const dismissSession = useCallback((session: string) => setDismissed(session), [])
  const visible = remote && remote.session !== dismissed ? remote : null
  return { remote: visible, clear, dismissSession }
}
