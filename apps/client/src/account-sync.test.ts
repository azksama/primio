import { describe, expect, it } from 'vitest'
import { mergeAccount, mergeValue, synchronizeAccount } from './account-sync'
import { createState, snapshotState, switchProfile } from './preferences'

describe('automatic account synchronization', () => {
  it('keeps source choices separate when different content uses the same video id', () => {
    const preference = { videoId: '1', provider: 'source', quality: '', format: '', audio: [], subtitles: [] }
    const movie = { ...preference, contentId: 'movie:1' }, series = { ...preference, contentId: 'series:show' }
    const base = createState(), local = createState(), remote = createState()
    base.settings.sourcePreferences = [movie, series]
    local.settings.sourcePreferences = [{ ...movie, quality: '1080p' }, series]
    remote.settings.sourcePreferences = [movie, { ...series, quality: '2160p' }]
    const result = mergeAccount(base, local, snapshotState(remote))
    expect(result.settings.sourcePreferences).toEqual([{ ...movie, quality: '1080p' }, { ...series, quality: '2160p' }])
  })
  it('keeps the OLED accent when first connecting to a legacy state without it', () => {
    const local = createState(), remote = createState()
    local.settings.oledAccent = '#26CBA8'
    const result = mergeAccount(null, local, snapshotState(remote))
    expect(result.settings.oledAccent).toBe('#26CBA8')
    expect(result.profiles[0].settings.oledAccent).toBe('#26CBA8')
    remote.settings.oledAccent = '#EE6600'
    expect(mergeAccount(null, local, snapshotState(remote)).settings.oledAccent).toBe('#EE6600')
  })
  it('merges independent edits and keeps library deletions across devices', () => {
    const base = createState()
    base.library = [
      { id: 'a', type: 'movie', name: 'A' },
      { id: 'b', type: 'movie', name: 'B' },
    ]
    const local = structuredClone(base),
      remote = structuredClone(base)
    local.library = local.library.filter((x) => x.id !== 'a')
    remote.library.push({ id: 'c', type: 'movie', name: 'C' })
    local.settings.audioLanguage = 'jpn'
    remote.settings.subtitleLanguage = 'fra'
    const result = mergeAccount(snapshotState(base), local, snapshotState(remote))
    expect(result.library.map((x) => x.id)).toEqual(['b', 'c'])
    expect(result.settings.audioLanguage).toBe('jpn')
    expect(result.settings.subtitleLanguage).toBe('fra')
  })
  it('does not switch the active profile to another device selection', () => {
    const local = createState()
    local.profiles.push({ ...local.profiles[0], id: 'second', name: 'Second', avatar: '02' })
    local.activeProfileId = 'second'
    const remote = structuredClone(local)
    remote.activeProfileId = 'main'
    expect(mergeAccount(snapshotState(local), local, snapshotState(remote)).activeProfileId).toBe(
      'second',
    )
  })
  it('does not publish another revision just for a different active profile', async () => {
    const state = createState()
    state.profiles.push({
      ...state.profiles[0], id: 'second', name: 'Second', avatar: '15',
      library: [{ id: 'solo', type: 'movie', name: 'Solo' }], deletedProgress: [], collections: [],
    })
    const remote = snapshotState({ ...state, deletedProgress: [], collections: [] })
    const local = switchProfile(remote, 'second')
    const methods: string[] = []
    const request = async <T>(_path: string, method = 'GET') => {
      methods.push(method)
      return (method === 'GET' ? { version: 3, state: remote } : { version: 4 }) as T
    }
    const result = await synchronizeAccount(local, remote, 'fixture', request)
    expect(methods).toEqual(['GET'])
    expect(result.state.activeProfileId).toBe('second')
    expect(result.state.library).toEqual(local.library)
    const edited = { ...local, library: [] }
    const updated = await synchronizeAccount(edited, result.state, 'fixture', request)
    expect(methods).toEqual(['GET', 'GET', 'PUT'])
    expect(updated.state.profiles[1].library).toEqual([])
  })
  it('does not discard a remote reorder when only object key order changed locally', () => {
    const a = { type: 'movie', id: 'a', name: 'A' }
    const b = { type: 'movie', id: 'b', name: 'B' }
    const base = snapshotState({ ...createState(), library: [a, b] })
    const local = { ...base, library: [{ name: 'A', id: 'a', type: 'movie' }, b] }
    const remote = snapshotState({ ...base, library: [b, a] })
    expect(mergeAccount(base, local, remote).library).toEqual([b, a])
  })
  it('keeps track preferences independent for movies and series with the same id', () => {
    const audio = { language: 'fra', title: 'French', forced: false }
    const movie = { contentId: 'same', contentType: 'movie', audio }
    const series = { ...movie, contentType: 'series' }
    const editedMovie = { ...movie, audio: { ...audio, language: 'eng' } }
    const editedSeries = { ...series, audio: { ...audio, language: 'jpn' } }
    const state = createState()
    const base = snapshotState({
      ...state, settings: { ...state.settings, trackPreferences: [movie, series] },
    })
    const local = { ...base, settings: { ...base.settings, trackPreferences: [editedMovie, series] } }
    const remote = { ...base, settings: { ...base.settings, trackPreferences: [movie, editedSeries] } }
    expect(mergeAccount(base, local, remote).settings.trackPreferences)
      .toEqual([editedMovie, editedSeries])
  })
  it('preserves newer playback and does not upload the pending-import queue', () => {
    const local = createState(),
      remote = createState()
    local.progress = [
      {
        id: 'a',
        type: 'movie',
        name: 'A',
        videoId: 'a',
        position: 10,
        duration: 100,
        updatedAt: 1,
      },
    ]
    remote.progress = [{ ...local.progress[0], position: 50, updatedAt: 2 }]
    expect(mergeAccount(null, local, snapshotState(remote)).progress[0].position).toBe(50)
    expect(mergeAccount(null, local, remote).pendingImports).toBeUndefined()
  })
  it('retries an optimistic conflict against the new server version', async () => {
    const local = createState()
    local.library = [{ id: 'a', type: 'movie', name: 'A' }]
    let puts = 0,
      gets = 0
    const result = await synchronizeAccount(
      local,
      null,
      'token',
      async <T>(_path: string, method = 'GET') => {
        if (method === 'GET') return { version: ++gets, state: snapshotState(createState()) } as T
        if (++puts === 1) throw Object.assign(Error('conflict'), { status: 409 })
        return { version: 3 } as T
      },
    )
    expect(result.version).toBe(3)
    expect(puts).toBe(2)
    expect(gets).toBe(2)
    expect(result.state.library).toEqual(local.library)
  })
  it('keeps edits made while a request is in flight', () => {
    expect(
      mergeValue(
        { name: 'before', setting: 1 },
        { name: 'during', setting: 1 },
        { name: 'before', setting: 2 },
      ),
    ).toEqual({ name: 'during', setting: 2 })
  })
  it('only reapplies in-flight edits once an old deletion has fallen out of the marker window', () => {
    const film = { type: 'movie', id: 'm', name: 'Film', videoId: 'm', position: 13, duration: 100, updatedAt: 1 }
    const deletedProgress = Array.from({ length: 2000 }, (_, i) => ({
      type: 'movie', videoId: 'old-' + i, updatedAt: 3000 - i,
    }))
    const sent = snapshotState({ ...createState(), progress: [film], deletedProgress })
    const remote = snapshotState({
      ...createState(), deletedProgress: [{ type: film.type, videoId: film.videoId, updatedAt: 2 }],
    })
    const confirmed = mergeAccount(null, sent, remote)
    expect(confirmed.progress).toEqual([])
    expect(confirmed.deletedProgress).toHaveLength(2000)
    const other = { ...film, id: 'new', videoId: 'new', updatedAt: 4000 }
    const now = { ...sent, progress: [other, film], settings: { ...sent.settings, subtitles: false } }
    const applied = mergeAccount(sent, now, confirmed, 'in-flight')
    expect(applied.progress).toEqual([other])
    expect(applied.settings.subtitles).toBe(false)
    const replay = { ...film, position: 44, updatedAt: 4001 }
    expect(mergeAccount(sent, { ...now, progress: [replay, other] }, confirmed, 'in-flight').progress)
      .toEqual([replay, other])
  })
})

it('merges concurrent collection membership changes and removals', () => {
  expect(mergeValue(['a', 'b'], ['a', 'c'], ['a', 'b', 'd'])).toEqual(['a', 'c', 'd'])
})
