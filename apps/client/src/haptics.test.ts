import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ android: true, allowed: true }))

vi.mock('./platform', () => ({ isAndroid: () => state.android }))
vi.mock('./motion', () => ({ allowMotion: () => state.allowed }))

import { hapticLight, hapticMedium, hapticSelect } from './haptics'

describe('haptics', () => {
  const vibrate = vi.fn((_milliseconds: number | number[]) => true)

  beforeEach(() => {
    state.android = true
    state.allowed = true
    vibrate.mockClear()
    vi.stubGlobal('navigator', { vibrate })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('uses subtle durations on Android when motion is allowed', () => {
    hapticLight()
    hapticMedium()
    hapticSelect()
    expect(vibrate.mock.calls.map(([milliseconds]) => milliseconds)).toEqual([10, 18, 8])
  })

  it('does not vibrate on desktop', () => {
    state.android = false
    hapticLight()
    hapticMedium()
    hapticSelect()
    expect(vibrate).not.toHaveBeenCalled()
  })

  it('does not vibrate when reduced motion is requested', () => {
    state.allowed = false
    hapticLight()
    hapticMedium()
    hapticSelect()
    expect(vibrate).not.toHaveBeenCalled()
  })

  it('ignores platforms without a vibrate API', () => {
    vi.stubGlobal('navigator', {})
    expect(() => hapticLight()).not.toThrow()
    vi.stubGlobal('navigator', undefined)
    expect(() => hapticSelect()).not.toThrow()
  })

  it('never throws when the vibrate call fails', () => {
    vi.stubGlobal('navigator', {
      vibrate: () => {
        throw new Error('blocked')
      },
    })
    expect(() => hapticLight()).not.toThrow()
    expect(() => hapticMedium()).not.toThrow()
  })
})
