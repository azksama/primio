import { describe, expect, it, vi } from 'vitest'
import { nearEnd, prepareExtras } from './playback-preparation'
import { posterRange } from './poster-window'
import { alternatePoster, posterSources } from './media-image'
import { playbackDelta } from './playback-sync'
import { playbackRevision, sameSnapshot } from './account-sync'
import { createState, snapshotState } from './preferences'
import type { Subtitle } from './types'

const track = { id: 'fr', lang: 'fra', url: 'https://example.invalid/sub.srt' }
const intro = { start: 5, end: 15, kind: 'intro' as const, label: 'Intro', provider: 'local' }

describe('nonblocking player preparation', () => {
  it('delivers only missing entries even if they resolve while opening', async () => {
    const extras = prepareExtras(Promise.resolve([track, { ...track }, { ...track, url: 'new' }]), Promise.resolve([intro]))
    const opening = extras.snapshot([track])
    expect(opening.subs).toEqual([track])
    expect(opening.segments).toEqual([])
    await extras.settled
    const send = vi.fn()
    opening.afterOpen(() => true, send)
    await Promise.resolve()
    expect(send.mock.calls).toEqual([[{ subtitles: [{ ...track, url: 'new' }] }], [{ skipSegments: [intro] }]])
    const ready = extras.snapshot([track])
    expect(ready.segments).toEqual([intro])
    ready.afterOpen(() => true, send)
    await Promise.resolve()
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('ignores stale replies and failed optional providers', async () => {
    let finish!: (value: Subtitle[]) => void
    const extras = prepareExtras(new Promise(done => { finish = done }), Promise.reject(Error('offline')))
    let current = true
    const send = vi.fn()
    extras.snapshot([]).afterOpen(() => current, send)
    current = false
    finish([track])
    await extras.settled
    expect(send).not.toHaveBeenCalled()
  })

  it('tracks a late, valid ending and the native automatic skip, including chapters', async () => {
    const ending = { ...intro, kind: 'outro' as const, start: 1080, end: 1190, episodeLength: 1200 }
    const extras = prepareExtras(Promise.resolve([]), Promise.resolve([intro, ending]))
    expect(extras.snapshot([]).segments).toEqual([])
    await extras.settled
    expect(nearEnd(1049, 1200, extras.segments)).toBe(false)
    expect(nearEnd(1050, 1200, extras.segments)).toBe(true)
    expect(nearEnd(1080, 1200, extras.segments)).toBe(true)
    expect(nearEnd(1000, 1200, [intro], 1070)).toBe(false)
    expect(nearEnd(1040, 1200, [intro], 1070)).toBe(true)
    expect(nearEnd(1040, 1200, extras.segments, 1070)).toBe(false)
    expect(nearEnd(1000, 1200, [{...ending, episodeLength: 1400}])).toBe(true)
    expect(nearEnd(1000, 1200, [{...ending, end: 1300}])).toBe(true)
    expect(nearEnd(950, 1200, [{...ending, start: 980}])).toBe(true)
  })

  it('only warms the next episode at the end of real playback', () => {
    expect(nearEnd(900, 1200)).toBe(false)
    expect(nearEnd(989, 1200)).toBe(false)
    expect(nearEnd(990, 1200)).toBe(true)
    expect(nearEnd(1140, 1200)).toBe(true)
    expect(nearEnd(149, 200)).toBe(false)
    expect(nearEnd(150, 200)).toBe(true)
    expect(nearEnd(1200, 1200)).toBe(false)
    expect(nearEnd(0, 0)).toBe(false)
    expect(nearEnd(2, 30)).toBe(false)
    expect(nearEnd(25, 30)).toBe(true)
  })
})

it('preserves fractional grid height, including the last partial row, in both directions', () => {
  for (const columns of [3, 5, 6]) for (const top of [-500, 28000, 100000]) {
    const stride = 235.125
    for (const forward of [true, false]) {
      const r = posterRange(1000, columns, stride, top, 844, forward)
      expect(r.before + (r.end - r.start) / columns * stride + r.after).toBe(Math.ceil(1000 / columns) * stride)
      expect(r.end - r.start).toBeLessThan(80)
      expect(r.start).toBeLessThan(1000)
      expect(r.start % columns).toBe(0)
    }
  }
})

it('leaves signed, third-party and non-poster URLs alone', () => {
  expect(posterSources('https://image.tmdb.org/t/p/w500/x.jpg')).toContain('w185/x.jpg 185w')
  expect(posterSources('https://image.tmdb.org/t/p/w500/x.jpg')).not.toContain('780w')
  expect(posterSources('https://image.tmdb.org/t/p/w500/x.jpg?size=1')).toBeUndefined()
  expect(posterSources('https://example.invalid/t/p/w500/x.jpg')).toBeUndefined()
})

it('sends changed episodes and explicit deletions only within the right profile', () => {
  const item = { type: 'series', id: 'a', name: 'A', videoId: 'v', position: 1, duration: 30, updatedAt: 1 }
  const saved = [{ id: 'p', progress: [item] }, { id: 'q', progress: [item] }]
  const tombstone = { type: 'series', videoId: 'v', updatedAt: 2 }
  expect(playbackDelta(structuredClone(saved), saved)).toEqual([])
  expect(playbackDelta([saved[0], { id: 'q', progress: [], deletedProgress: [tombstone] }], saved))
    .toEqual([{ id: 'q', progress: [], deletedProgress: [tombstone] }])
  const changed = { ...item, position: 22, updatedAt: 3 }
  expect(playbackDelta([{ id: 'p', progress: [changed] }, saved[1]], saved))
    .toEqual([{ id: 'p', progress: [changed], deletedProgress: [] }])
})

it('accepts a single progress revision only with the full matching set of profiles', () => {
  const base = snapshotState(createState())
  const profiles = base.profiles.map(p => ({ id: p.id, progress: [], lastPlaybackAt: 123 }))
  expect(playbackRevision(base, 4, { version: 6, profiles })).toBeUndefined()
  expect(playbackRevision(base, 4, { version: 5, profiles: [] })).toBeUndefined()
  const next = playbackRevision(base, 4, { version: 5, profiles })!
  expect(next.state?.profiles[0].lastPlaybackAt).toBe(123)
  expect(next.state?.profiles[0].settings).toBe(base.profiles[0].settings)
  expect(next.state?.library).toBe(base.library)
})

it('ignores object field order but keeps library order, explicit nulls and deletions', () => {
  expect(sameSnapshot({ a: 2, b: [1, 2], c: undefined }, { b: [1, 2], a: 2 })).toBe(true)
  expect(sameSnapshot({ a: [1, 2] }, { a: [2, 1] })).toBe(false)
  expect(sameSnapshot({ a: null }, {})).toBe(false)
  expect(sameSnapshot({ deletedProgress: [{}] }, { deletedProgress: [] })).toBe(false)
})

it('only switches hosts for public Metahub posters with a plain IMDb identifier', () => {
  const src = 'https://images.metahub.space/poster/small/tt1234567/img'
  expect(alternatePoster(src)).toBe(src.replace('images.', 'live.'))
  expect(alternatePoster(alternatePoster(src))).toBe(src)
  expect(alternatePoster(src + '?private=1')).toBeUndefined()
  expect(alternatePoster(src.replace('images.', 'untrusted.'))).toBeUndefined()
})
