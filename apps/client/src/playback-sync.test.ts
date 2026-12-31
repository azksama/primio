import { describe, expect, it } from 'vitest'
import { mergePlaybackState, playbackDelta } from './playback-sync'
import { createState } from './preferences'
import type { Progress } from './types'

describe('playback sync', () => {
  it('does not resend acknowledged playback or deletions when the API reorders fields', () => {
    const item = { type: 'movie', videoId: 'v', id: 'm', name: 'Film', position: 15, duration: 60, updatedAt: 8 }
    const deleted = { type: 'movie', videoId: 'old', updatedAt: 7 }
    const saved = [{
      id: 'main',
      progress: [{ ...item, category: undefined }],
      deletedProgress: [deleted],
    }]
    const reordered = {
      id: 'main',
      progress: [{ updatedAt: 8, duration: 60, position: 15, name: 'Film', id: 'm', videoId: 'v', type: 'movie' }],
      deletedProgress: [{ updatedAt: 7, videoId: 'old', type: 'movie' }],
    }
    expect(playbackDelta([reordered], saved)).toEqual([])
    const newer = { ...deleted, updatedAt: 9 }
    expect(playbackDelta([{ ...reordered, deletedProgress: [newer] }], saved))
      .toEqual([{ id: 'main', progress: [], deletedProgress: [newer] }])
    const edited = { ...item, watched: false }
    expect(playbackDelta([{ ...reordered, progress: [edited] }], saved))
      .toEqual([{ id: 'main', progress: [edited], deletedProgress: [] }])
  })
  it('keeps equal-time order across types and sends only inserted or modified rows after a move', () => {
    const film = { type: 'movie', id: 'm', name: 'Film', videoId: 'v', position: 15, duration: 60, updatedAt: 8 }
    const episode = { ...film, type: 'series', id: 's' }
    const other = { ...film, id: 'n', videoId: 'other' }
    const saved = [{ id: 'main', progress: [film, episode, other] }]
    const state = mergePlaybackState(createState(), saved)
    expect(state.progress).toEqual(saved[0].progress)
    const newer = { ...other, updatedAt: 10 }
    const edit = { id: 'main', progress: [newer, film, episode] }
    expect(playbackDelta([edit], saved)).toEqual([{ id: 'main', progress: [newer], deletedProgress: [] }])
    const removed = { type: episode.type, videoId: episode.videoId, updatedAt: 9 }
    const merged = mergePlaybackState(state, [{ ...edit, deletedProgress: [removed] }])
    expect(merged.progress).toEqual([newer, film])
    expect(merged.deletedProgress).toEqual([removed])
  })
  it('applies deletions before limiting history so deleted entries cannot evict live progress', () => {
    const state = createState()
    const live: Progress = { id: 'keep', type: 'movie', videoId: 'keep', name: 'Keep', position: 20, duration: 90, updatedAt: 1 }
    state.progress = [live]
    const removed = Array.from({ length: 500 }, (_, index) => ({ ...live, id: String(index), videoId: String(index), updatedAt: index + 2 }))
    const result = mergePlaybackState(state, [{ id: 'main', progress: removed, deletedProgress: removed.map(p => ({ type: p.type, videoId: p.videoId, updatedAt: 1000 })) }])
    expect(result.progress).toEqual([live])
  })
  it('receives an episode on another device and preserves newer local positions and settings', () => {
    const state = createState()
    const episode: Progress = {
      id: 'series',
      type: 'series',
      name: 'Series',
      videoId: 'series:1:2',
      position: 40,
      duration: 600,
      updatedAt: 1000,
      episode: 2,
      season: 1,
      poster: '/poster.jpg',
    }
    const received = mergePlaybackState(state, [{ id: 'main', progress: [episode] }])
    expect(received.progress).toEqual([episode])
    expect(received.settings).toEqual(state.settings)
    const newer = { ...received, progress: [{ ...episode, position: 120, updatedAt: 2000 }] }
    expect(
      mergePlaybackState(newer, [{ id: 'main', progress: [episode] }]).progress[0].position,
    ).toBe(120)
    expect(
      mergePlaybackState(state, [{ id: 'another-profile', progress: [episode] }]).progress,
    ).toEqual([])
  })
})


it('propagates history deletions and permits a later intentional replay', async () => {
  const { removeProgress } = await import('./progress-deletions')
  const { snapshotState, switchProfile } = await import('./preferences')
  const state = createState()
  const entry: Progress = { id: 'film', type: 'movie', videoId: 'film', name: 'Film', position: 20, duration: 90, updatedAt: 100 }
  state.progress = [entry]
  state.profiles.push({ ...state.profiles[0], id: 'other', progress: [entry] })
  const deleted = removeProgress(state, entry, 200)
  const merged = mergePlaybackState(deleted, [{ id: 'main', progress: [entry] }])
  expect(merged.progress).toEqual([])
  expect(switchProfile(snapshotState(merged), 'other').progress).toEqual([entry])
  const secondDevice = mergePlaybackState(state, snapshotState(deleted).profiles)
  expect(secondDevice.progress).toEqual([])
  expect(mergePlaybackState(secondDevice, [{ id: 'main', progress: [{ ...entry, updatedAt: 300 }] }]).progress).toHaveLength(1)
})
