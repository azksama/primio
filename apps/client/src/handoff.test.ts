import { describe, expect, it } from 'vitest'
import {
  formatTimecode,
  isOtherDevicePlayback,
  remoteCommandPayload,
  type RemotePlayback,
} from './handoff'

const sample = (overrides: Partial<RemotePlayback> = {}): RemotePlayback => ({
  session: 's1',
  platform: 'windows',
  id: 'tt123',
  type: 'movie',
  name: 'Sample Movie',
  videoId: 'tt123',
  position: 120,
  duration: 3600,
  updatedAt: 1000,
  ...overrides,
})

describe('handoff', () => {
  it('accepts active playback from the opposite platform only', () => {
    expect(isOtherDevicePlayback(sample({ platform: 'android' }), 'tv')).toBe(true)
    expect(isOtherDevicePlayback(sample({ platform: 'tv' }), 'android')).toBe(true)
    expect(isOtherDevicePlayback(sample({ platform: 'tv' }), 'tv')).toBe(false)
    expect(isOtherDevicePlayback(sample({ platform: 'windows' }), 'android')).toBe(true)
    expect(isOtherDevicePlayback(sample({ platform: 'android' }), 'windows')).toBe(true)
    expect(isOtherDevicePlayback(sample({ platform: 'windows' }), 'windows')).toBe(false)
    expect(isOtherDevicePlayback(sample({ platform: 'android' }), 'android')).toBe(false)
  })

  it('rejects incomplete or zero-duration playback entries', () => {
    expect(isOtherDevicePlayback(null, 'android')).toBe(false)
    expect(isOtherDevicePlayback(sample({ duration: 0 }), 'android')).toBe(false)
    expect(isOtherDevicePlayback(sample({ videoId: '' }), 'android')).toBe(false)
  })

  it('keeps the paused flag on a valid remote playback', () => {
    const playback = sample({ paused: true })
    expect(isOtherDevicePlayback(playback, 'android')).toBe(true)
    expect(playback.paused).toBe(true)
  })

  it('formats durations with and without hours', () => {
    expect(formatTimecode(0)).toBe('0:00')
    expect(formatTimecode(12)).toBe('0:12')
    expect(formatTimecode(754)).toBe('12:34')
    expect(formatTimecode(3725)).toBe('1:02:05')
    expect(formatTimecode(-5)).toBe('0:00')
    expect(formatTimecode(Number.NaN)).toBe('0:00')
  })

  it('builds presence payloads for each remote command', () => {
    expect(remoteCommandPayload('p1', 'win-1', { type: 'pause' })).toEqual({
      profileId: 'p1',
      session: 'win-1',
      command: { type: 'pause' },
    })
    expect(remoteCommandPayload('p1', 'win-1', { type: 'seek', delta: 30 })).toEqual({
      profileId: 'p1',
      session: 'win-1',
      command: { type: 'seek', delta: 30 },
    })
    expect(remoteCommandPayload('p1', 'win-1', { type: 'volume', delta: -15 })).toEqual({
      profileId: 'p1',
      session: 'win-1',
      command: { type: 'volume', delta: -15 },
    })
    expect(remoteCommandPayload('p1', 'win-1', { type: 'mute' }).command).toEqual({ type: 'mute' })
    expect(remoteCommandPayload('p1', 'win-1', { type: 'next' }).command).toEqual({ type: 'next' })
    expect(remoteCommandPayload('p1', 'win-1', { type: 'close' }).command).toEqual({
      type: 'close',
    })
  })

  it('clamps seek and volume deltas and drops deltas on other commands', () => {
    expect(remoteCommandPayload('p1', 's1', { type: 'seek', delta: 900 }).command).toEqual({
      type: 'seek',
      delta: 600,
    })
    expect(remoteCommandPayload('p1', 's1', { type: 'seek', delta: -900 }).command).toEqual({
      type: 'seek',
      delta: -600,
    })
    expect(remoteCommandPayload('p1', 's1', { type: 'volume', delta: 180 }).command).toEqual({
      type: 'volume',
      delta: 100,
    })
    expect(remoteCommandPayload('p1', 's1', { type: 'volume', delta: -180 }).command).toEqual({
      type: 'volume',
      delta: -100,
    })
    expect(remoteCommandPayload('p1', 's1', { type: 'seek' }).command).toEqual({ type: 'seek' })
    expect(
      remoteCommandPayload('p1', 's1', { type: 'seek', delta: Number.NaN }).command,
    ).toEqual({ type: 'seek' })
    expect(remoteCommandPayload('p1', 's1', { type: 'pause', delta: 10 }).command).toEqual({
      type: 'pause',
    })
  })
})
