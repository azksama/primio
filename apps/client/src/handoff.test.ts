import { describe, expect, it } from 'vitest'
import { isOtherDevicePlayback, type RemotePlayback } from './handoff'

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
})
