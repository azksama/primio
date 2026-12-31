import { describe, it, expect } from 'vitest'
import { createState, switchProfile, snapshotState } from './preferences'
import { recordProgress, resumePosition, isWatched, mergeNativeProgress, findProgress, viewingFraction } from './progress'
import { withoutDeleted } from './progress-deletions'
const movie = { id: 'tt1', type: 'movie', name: 'Film' }
describe('playback history', () => {
  const series = { id: 'show', type: 'series', name: 'Show', videos: [
    { id: 'special', title: 'Special', season: 0, episode: 1 },
    { id: 'one', title: 'One', season: 1, episode: 1 },
    { id: 'two', title: 'Two', season: 1, episode: 2 },
    { id: 'three', title: 'Three', season: 2, episode: 1 },
    { id: 'four', title: 'Four', season: 2, episode: 2 },
  ] }
  it('marks earlier regular episodes only after passing 50 percent', () => {
    const half = recordProgress([], series, 'three', 50, 100, 1)
    expect(half).toHaveLength(1)
    const passed = recordProgress(half, series, 'three', 51, 100, 2)
    expect(isWatched(findProgress(passed, 'series', 'one'))).toBe(true)
    expect(isWatched(findProgress(passed, 'series', 'two'))).toBe(true)
    expect(isWatched(findProgress(passed, 'series', 'three'))).toBe(false)
    expect(findProgress(passed, 'series', 'four')).toBeUndefined()
    expect(findProgress(passed, 'series', 'special')).toBeUndefined()
  })
  it('preserves measured positions and later manual unwatched choices', () => {
    let items = recordProgress([], series, 'one', 20, 100, 1)
    items = recordProgress(items, series, 'three', 60, 100, 2)
    expect(findProgress(items, 'series', 'one')).toMatchObject({ position: 20, duration: 100, watched: true })
    items = recordProgress(items, series, 'one', 20, 100, 3, false)
    items = recordProgress(items, series, 'three', 61, 100, 4)
    expect(isWatched(findProgress(items, 'series', 'one'))).toBe(false)
  })
  it('applies inference to the native session profile and honors history deletions', () => {
    const state = createState()
    state.deletedProgress = [{ type: 'series', videoId: 'one', updatedAt: 30 }]
    const result = mergeNativeProgress(state, { context: { profileId: 'main', meta: series, videoId: 'three' }, position: 60, duration: 100, updatedAt: 20 })
    expect(findProgress(result.progress, 'series', 'one')).toBeUndefined()
    expect(isWatched(findProgress(result.progress, 'series', 'two'))).toBe(true)
  })
  it('does not infer earlier episodes from a playhead deleted while offline', () => {
    const state = createState()
    state.deletedProgress = [{ type: 'series', videoId: 'three', updatedAt: 20 }]
    const event = {
      context: { profileId: 'main', meta: series, videoId: 'three' },
      position: 60, duration: 100, updatedAt: 20,
    }
    const stale = mergeNativeProgress(state, event)
    expect(stale.progress).toEqual([])
    const replay = mergeNativeProgress(stale, { ...event, updatedAt: 21 })
    expect(replay.progress.map(p => p.videoId)).toEqual(['three', 'one', 'two'])
  })
  it('uses the newest removal even if a legacy list contains an older duplicate last', () => {
    const items = recordProgress([], movie, movie.id, 12, 100, 8)
    const deletion = { type: movie.type, videoId: movie.id, updatedAt: 8 }
    expect(withoutDeleted(items, [deletion, { ...deletion, updatedAt: 2 }])).toEqual([])
    expect(withoutDeleted(items, [{ ...deletion, type: 'series' }])).toEqual(items)
  })
  it('only a new play or explicit edit can bring back an earlier deleted episode', () => {
    const deleted = [{ type: 'series', videoId: 'one', updatedAt: 8 }]
    const stale = recordProgress([], series, 'one', 98, 100, 7)
    const later = recordProgress(stale, series, 'three', 55, 100, 9, undefined, deleted)
    expect(later.map(p => p.videoId)).toEqual(['three', 'two'])
    const replay = recordProgress(stale, series, 'one', 9, 100, 10, undefined, deleted)
    expect(replay[0]).toMatchObject({ videoId: 'one', position: 9, watched: false })
  })
  it('does not reapply an old native mark over a newer unmark while updating the playhead', () => {
    const progress = recordProgress([], movie, movie.id, 30, 100, 20, false)
    const next = mergeNativeProgress({ ...createState(), progress }, {
      context: { profileId: 'main', meta: movie, videoId: movie.id },
      updatedAt: 21, position: 40, duration: 100,
      watchedChanges: [{ videoId: movie.id, updatedAt: 18, watched: true }],
    })
    expect(next.progress[0]).toMatchObject({ updatedAt: 21, position: 40, watched: false })
  })
  it('indexes a large immutable history once and keeps the first match per type and profile', () => {
    let reads = 0
    const rows = Array.from({ length: 500 }, (_, i) => ({
      ...movie, type: i === 498 ? 'movie' : 'series',
      get videoId() { reads++; return String(Math.min(i, 497)) },
      updatedAt: 500 - i, position: i, duration: 1000,
    }))
    for (let i = 0; i < 2400; i++) findProgress(rows, 'series', String(i))
    expect(reads).toBeLessThan(5000)
    expect(findProgress(rows, 'series', '497')).toBe(rows[497])
    expect(findProgress(rows, 'movie', '497')).toBe(rows[498])
    const other = [...rows.slice(0, 497), { ...rows[497], position: 1 }]
    expect(resumePosition(other, 'series', '497')).toBe(1)
    expect(resumePosition(rows, 'series', '497')).toBe(497)
  })
  it('keeps an imported resume percentage across manual status edits until playback is measured', () => {
    const imported = { ...movie, videoId: movie.id, updatedAt: 1, duration: 0, position: 0, resumePercent: 37 }
    const marked = recordProgress([imported], movie, movie.id, 0, 1, 2, true)
    const unmarked = recordProgress(marked, movie, movie.id, 0, 1, 3, false)
    expect(viewingFraction(unmarked[0])).toBe(0.37)
    const live = recordProgress(unmarked, movie, movie.id, 43, 100, 4)
    expect(viewingFraction(live[0])).toBe(0.43)
    expect(live[0].resumePercent).toBeUndefined()
    const next = mergeNativeProgress({ ...createState(), progress: [imported] }, {
      context: { profileId: 'main', meta: movie, videoId: 'other' },
      updatedAt: 5, position: 0, duration: 0,
      watchedChanges: [{ videoId: movie.id, updatedAt: 4, watched: false }],
    })
    expect(viewingFraction(next.progress[0])).toBe(0.37)
  })
  it('keeps manual edits ahead of inferences on long series, including a manual unmark', () => {
    const videos = Array.from({ length: 2400 }, (_, i) => ({
      id: 'e' + i, title: 'Episode ' + i, season: 1, episode: i + 1,
    }))
    const next = mergeNativeProgress(createState(), {
      context: { profileId: 'main', meta: { ...series, videos }, videoId: 'e2399' },
      updatedAt: 90, position: 51, duration: 100,
      watchedChanges: [
        { videoId: 'e0', updatedAt: 85, watched: true },
        { videoId: 'e2398', updatedAt: 86, watched: false },
      ],
    })
    expect(next.progress).toHaveLength(500)
    expect(next.progress[0].videoId).toBe('e2399')
    expect(findProgress(next.progress, 'series', 'e0')).toMatchObject({ watched: true, updatedAt: 85 })
    expect(findProgress(next.progress, 'series', 'e2398')).toMatchObject({ watched: false, updatedAt: 86 })
    expect(findProgress(next.progress, 'series', 'e2397')?.watched).toBe(true)
  })
  it('does not reserve history slots for stale journal edits outside the retained window', () => {
    const videos = Array.from({ length: 501 }, (_, i) => ({
      id: 'e' + i, title: 'Episode ' + i, season: 1, episode: i + 1,
    }))
    const progress = videos.slice(0, 500).map(v => ({
      id: 'show', name: 'Show', type: 'series', videoId: v.id,
      watched: false, position: 25, duration: 100, updatedAt: 20,
    }))
    const next = mergeNativeProgress({ ...createState(), progress }, {
      context: { profileId: 'main', meta: { ...series, videos }, videoId: 'e500' },
      updatedAt: 30, position: 51, duration: 100,
      watchedChanges: videos.map(v => ({ videoId: 'old-' + v.id, updatedAt: 10, watched: true })),
    })
    expect(next.progress).toHaveLength(500)
    expect(next.progress[0].videoId).toBe('e500')
    expect(findProgress(next.progress, 'series', 'e499')).toMatchObject({ watched: true, position: 25 })
  })
  it('retains episode artwork and numbering after a restart or source change', () => {
    const meta = {
      id: 'series',
      type: 'series',
      name: 'Series',
      videos: [
        { id: 's1e1', title: 'First', episode: 1, season: 1 },
        {
          id: 's2e3',
          title: 'Third',
          episode: 3,
          season: 2,
          thumbnail: 'https://example.org/episode.jpg',
        },
      ],
    }
    let items = recordProgress([], meta, 's2e3', 42, 1400, 1)
    items = JSON.parse(JSON.stringify(items))
    items = recordProgress(
      items,
      { id: 'series', type: 'series', name: 'Series' },
      's2e3',
      60,
      1400,
      2,
    )
    expect(items[0]).toMatchObject({
      episode: 3,
      season: 2,
      seasonCount: 2,
      episodeThumbnail: 'https://example.org/episode.jpg',
      position: 60,
    })
    const next = recordProgress(items, meta, 's1e1', 30, 1400, 3)
    expect(next[0].episode).toBe(1)
    expect(next[0].episodeThumbnail).toBeUndefined()
  })

  it('resumes by content identity and isolates different types and episodes', () => {
    let items = recordProgress([], movie, 'tt1', 135, 7200, 1)
    items = recordProgress(items, { ...movie, type: 'series' }, 'tt1', 45, 3600, 2)
    items = recordProgress(items, { ...movie, type: 'series' }, 'tt1:1:2', 90, 3600, 3)
    expect(resumePosition(items, 'movie', 'tt1')).toBe(135)
    expect(resumePosition(items, 'series', 'tt1')).toBe(45)
    expect(resumePosition(items, 'series', 'tt1:1:3')).toBe(0)
  })
  it('preserves valid history across opening, unavailable duration and stale events', () => {
    const items = recordProgress([], movie, 'tt1', 135, 7200, 10)
    expect(recordProgress(items, movie, 'tt1', 0, 0, 11)).toBe(items)
    expect(recordProgress(items, movie, 'tt1', NaN, 7200, 12)).toBe(items)
    expect(recordProgress(items, movie, 'tt1', 60, 7200, 9)).toBe(items)
  })
  it('marks completion, restarts completed media, and supports marking unwatched', () => {
    let items = recordProgress([], movie, 'tt1', 96, 100, 1)
    expect(isWatched(items[0])).toBe(true)
    expect(resumePosition(items, 'movie', 'tt1')).toBe(0)
    items = recordProgress(items, movie, 'tt1', 0, 100, 2, false)
    expect(isWatched(items[0])).toBe(false)
  })
  it('recovers the native journal after restart and does not restore removed history twice', () => {
    const state = createState()
    const event = {
      context: { profileId: state.activeProfileId, meta: movie, videoId: 'tt1' },
      position: 71,
      duration: 200,
      updatedAt: 1234,
    }
    const restored = mergeNativeProgress(state, event)
    expect(restored.progress[0].position).toBe(71)
    const restarted = JSON.parse(JSON.stringify(snapshotState({ ...restored, progress: [] })))
    expect(mergeNativeProgress(restarted, event)).toBe(restarted)
  })
  it('routes delayed native progress to the profile that started playback', () => {
    let state = createState()
    const first = state.activeProfileId
    state.profiles.push({ ...state.profiles[0], id: 'second', name: 'Second' })
    state = switchProfile(state, 'second')
    state = mergeNativeProgress(state, {
      context: { profileId: first, meta: movie, videoId: 'tt1' },
      position: 71,
      duration: 200,
      updatedAt: 1234,
    })
    expect(state.progress).toHaveLength(0)
    expect(switchProfile(state, first).progress[0].position).toBe(71)
  })
})
