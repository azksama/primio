import { describe, expect, it } from 'vitest'
import { mergeAccount, syncSnapshot, synchronizeAccount, playbackRevision } from './account-sync'
import { createState, snapshotState } from './preferences'
import { finishLogin, stageLogin, finishLogout, markLogout, restoreLocalState } from './restore-state'
import { mergeNativeProgress, recordProgress } from './progress'
import { removeProgress } from './progress-deletions'
import { createSyncQueue } from './sync-queue'
import { mergePlaybackState } from './playback-sync'

const film = { type: 'movie', id: 'm', name: 'Film' }
const first = { ...film, videoId: 'm', updatedAt: 1, position: 11, duration: 100 }
const full = Array.from({ length: 500 }, (_, i) => ({
  ...first, videoId: 'video-' + i, updatedAt: 500 - i,
}))

describe('local snapshot recovery', () => {
  it('leaves a guest intact before login commit, then completes local account writes without a second sign-in', async () => {
    const session = { token: 'fixture', email: 'reader@example.invalid', version: 5 }
    const account = snapshotState({ ...createState(), library: [film] })
    for (let stop = 0; stop < 6; stop++) {
      const storage = new Map([['state', JSON.stringify(createState())], ['session', '{}']])
      const read = async (key: string) => storage.get(key) ?? null
      let step = 0
      const write = async (key: string, value: string) => {
        if (step++ === stop) throw Error('Interrupted')
        storage.set(key, value)
      }
      const login = async () => {
        await stageLogin(session, account, write)
        await finishLogin(session, account, write)
      }
      if (stop < 5) await expect(login()).rejects.toThrow('Interrupted')
      else await login()
      if (stop >= 2 && stop < 5)
        expect(JSON.parse(storage.get('session')!)).toMatchObject({ email: '', token: '' })
      const restored = await restoreLocalState(read, write, async () => { throw Error('Unexpected request') })
      expect(restored.state?.library).toEqual(stop < 2 ? [] : [film])
      expect(restored.session.token).toBe(stop < 2 ? '' : 'fixture')
      expect(JSON.parse(storage.get('session')!).pendingLogin).toBeUndefined()
    }
  })

  it('never restores a staged account for a different identity', async () => {
    const storage = new Map<string, string>()
    const session = { token: 'fixture', email: 'reader@example.invalid', version: 5 }
    await stageLogin(session, createState(), async (key, value) => { storage.set(key, value) })
    storage.set('accountSync', JSON.stringify({ account: 'other@example.invalid', state: createState() }))
    const writes: string[] = []
    await expect(restoreLocalState(async key => storage.get(key) ?? null, async key => { writes.push(key) }))
      .rejects.toThrow('Invalid sync baseline')
    expect(writes).toEqual([])
  })

  it('only resumes a validated interrupted logout and preserves unrelated data', async () => {
    for (const failedKey of ['accountSync', 'state', 'onboarding', 'session']) {
      const storage = new Map([
        ['state', JSON.stringify({ ...createState(), library: [film] })],
        ['session', JSON.stringify({ token: 'fixture', email: 'local@example.invalid' })],
        ['onboarding', 'done'], ['accountSync', 'old'], ['plugins', '[]'],
      ])
      const read = async (key: string) => storage.get(key) ?? null
      const write = async (key: string, value: string) => { storage.set(key, value) }
      await markLogout('fr', write)
      await expect(finishLogout('fr', async (key, value) => {
        if (key === failedKey) throw Error('Interrupted')
        await write(key, value)
      })).rejects.toThrow('Interrupted')
      expect(JSON.parse(storage.get('session')!)).toMatchObject({ token: '', pendingLogout: true })
      const restored = await restoreLocalState(read, write)
      expect(restored).toMatchObject({
        state: { library: [], settings: { uiLanguage: 'fr' } },
        session: { token: '', email: '' }, onboarding: true,
      })
      expect(storage.get('accountSync')).toBe('')
      expect(storage.get('plugins')).toBe('[]')
      expect(JSON.parse(storage.get('session')!).pendingLogout).toBeUndefined()
    }
  })

  it('does not erase data when a malformed session mimics interrupted cleanup', async () => {
    let writes = 0
    await expect(restoreLocalState(async key => key === 'session'
      ? JSON.stringify({ pendingLogout: true }) : null, async () => { writes++ })).rejects.toThrow()
    expect(writes).toBe(0)
  })

  it('only reads a remote backup for a signed-in session with a genuinely absent snapshot', async () => {
    const requestLog: string[] = []
    const state = snapshotState({ ...createState(), library: [film] })
    const session = JSON.stringify({ token: 'fixture', email: 'reader@example.invalid', version: 1 })
    const store = new Map([['session', session]])
    const read = async (key: string) => store.get(key) ?? null
    const write = async () => { throw Error('Unexpected local write') }
    const request = async <T>(path: string, method = 'GET') => {
      requestLog.push(method + ' ' + path)
      return { state, version: 2 } as T
    }
    await expect(restoreLocalState(read, write, async <T>() => ({ state: null, version: 0 }) as T)).rejects.toThrow()
    expect(await restoreLocalState(read, write, request)).toMatchObject({
      state: { library: [film] }, session: { version: 2 },
    })
    store.set('state', '{}')
    await expect(restoreLocalState(read, write, request)).rejects.toThrow()
    store.clear()
    expect((await restoreLocalState(read, write, request)).state).toBeUndefined()
    expect(requestLog).toEqual(['GET /account/sync'])
  })

  it('does not open a snapshot containing a broken addon location', async () => {
    const raw = JSON.stringify({ ...createState(), addons: [{ url: 'missing-host', enabled: false }] })
    await expect(restoreLocalState(async key => key === 'state' ? raw : null)).rejects.toThrow()
  })

  it('refuses structural corruption before opening persistence', async () => {
    const saved = createState()
    const invalid = [
      '', '[]', '0', 'false', '{}', '"text"', '{"profiles":[]}',
      JSON.stringify({ ...saved, progress: {} }),
      JSON.stringify({ ...saved, profiles: [{ ...saved.profiles[0], library: null }] }),
      JSON.stringify({ ...saved, library: [null] }),
      JSON.stringify({ ...saved, addons: [null] }),
      JSON.stringify({ ...saved, profiles: [saved.profiles[0], saved.profiles[0]] }),
    ]
    for (const raw of invalid) {
      await expect(restoreLocalState(async key => key === 'state' ? raw : null)).rejects.toThrow()
    }
  })

  it('restores legacy libraries and profile snapshots without top-level duplicates', async () => {
    const saved = createState()
    saved.library = [film]
    saved.progress = [first]
    const profile = snapshotState(saved).profiles[0]
    const raw = { activeProfileId: profile.id, profiles: [profile], addons: [] }
    const restored = await restoreLocalState(async key => key === 'state' ? JSON.stringify(raw) : null)
    expect(snapshotState(restored.state!).profiles[0].library).toEqual([film])
    expect(restored.state?.progress).toEqual([first])
    const legacy = { library: [film], progress: [first] }
    expect((await restoreLocalState(async key => key === 'state' ? JSON.stringify(legacy) : null))
      .state?.library).toEqual([film])
  })
})

describe('account reconciliation', () => {
  it('does not upload state over a truncated or malformed account response', async () => {
    const saved = snapshotState(createState())
    for (const payload of [
      { version: 1 }, { version: 1, state: null }, { state: saved }, { version: -1, state: null },
      { version: 1, state: [] }, { version: 1, state: { ...saved, profiles: [] } },
    ]) {
      let puts = 0
      const request = async <T>(_path: string, method = 'GET') => {
        if (method === 'PUT') puts++
        return payload as T
      }
      await expect(synchronizeAccount(saved, null, 'fixture', request)).rejects.toThrow()
      expect(puts).toBe(0)
    }
  })

  it('does not acknowledge or persist broken playback entries that would prevent a restart', () => {
    const saved = createState()
    const invalid = { ...first, duration: NaN }
    expect(() => mergePlaybackState(saved, [{ id: 'main', progress: [invalid] }])).toThrow()
    expect(saved.progress).toEqual([])
  })

  it('applies all deletions before keeping just the 2,000 most recent markers', () => {
    const deletedProgress = Array.from({ length: 2000 }, (_, i) => ({
      type: 'movie', videoId: 'old-' + i, updatedAt: i + 100,
    }))
    const local = snapshotState({ ...createState(), progress: [first], deletedProgress })
    const deletion = { type: 'movie', videoId: first.videoId, updatedAt: first.updatedAt }
    const remote = snapshotState({ ...createState(), deletedProgress: [deletion] })
    const merged = mergeAccount(null, local, remote)
    expect(merged.progress).toEqual([])
    expect(merged.deletedProgress).toHaveLength(2000)
    expect(merged.deletedProgress?.at(-1)?.updatedAt).toBe(100)
    expect(removeProgress(local, first, 3).progress).toEqual([])
    expect(mergeAccount(null, local, snapshotState({ ...remote, deletedProgress: [{ ...deletion, updatedAt: 0 }] })).progress).toEqual([first])
  })

  it('falls back to a full read when a playback-only response is malformed', () => {
    const state = snapshotState(createState())
    const patch = { version: 2, profiles: [{ id: 'main' }] } as Parameters<typeof playbackRevision>[2]
    expect(playbackRevision(state, 1, patch)).toBeUndefined()
  })

  it.each([
    { watched: true, edited: 0, current: 240, changed: 900, expected: true },
    { watched: false, edited: 970, current: 990, changed: 880, expected: false },
    { watched: false, edited: 500, current: 960, changed: 880, expected: true },
    { watched: true, edited: 100, current: 120, changed: 870, expected: false },
  ])('merges current playback and a manual mark without losing either ($edited → $current)',
    ({ watched, edited, current, changed, expected }) => {
      const state = { ...createState(), deletedProgress: [{ type: film.type, videoId: 'm', updatedAt: 875 }] }
      const watchedChanges = [{ videoId: 'm', watched, updatedAt: changed, position: edited, duration: 1000 }]
      const next = mergeNativeProgress(state, {
        context: { profileId: 'main', meta: film, videoId: 'm' },
        updatedAt: 900, position: current, duration: 1000, watchedChanges,
      })
      expect(next.progress).toHaveLength(1)
      expect(next.progress[0]).toMatchObject({ watched: expected, position: current, duration: 1000 })
    })

  it('keeps current changes at equal time before trimming the oldest entries', () => {
    const changes = Array.from({ length: 501 }, (_, i) => ({
      videoId: 'v' + i, watched: true, updatedAt: 900,
    }))
    const next = mergeNativeProgress(createState(), {
      context: { profileId: 'main', meta: film, videoId: 'm' },
      updatedAt: 900, position: 11, duration: 100, watchedChanges: changes,
    })
    expect(next.progress).toHaveLength(500)
    expect(next.progress[0].videoId).toBe('m')
    expect(next.progress[1].videoId).toBe('v500')
    expect(next.progress.at(-1)?.videoId).toBe('v2')
  })

  it('merges progress from different devices if an old item fell out of one full list', () => {
    const base = snapshotState({ ...createState(), progress: [first] })
    const remote = snapshotState({ ...base, progress: full })
    const local = { ...base, progress: [{ ...first, updatedAt: 1001 }] }
    const result = mergeAccount(base, local, remote)
    expect(result.progress).toHaveLength(500)
    expect(result.progress[0].videoId).toBe('m')
  })

  it('keeps the original deletion even without a shared baseline', () => {
    const state = { ...createState(), progress: [first] }
    const local = removeProgress(state, first, 20)
    const result = mergeAccount(null, local, snapshotState(state))
    expect(result.progress).toEqual([])
    expect(result.deletedProgress).toEqual(local.deletedProgress)
  })

  it('uses the entire latest playback record when two devices update it offline', () => {
    const base = { ...createState(), progress: [first] }
    const local = { ...base, progress: [{ ...first, watched: false, updatedAt: 4 }] }
    const remote = { ...base, progress: [{ ...first, position: 96, watched: true, updatedAt: 3 }] }
    expect(mergeAccount(syncSnapshot(base), local, snapshotState(remote)).progress)
      .toEqual(local.progress)
  })

  it('keeps a replay newer than a deletion despite missing data in the other history', () => {
    const base = { ...createState(), progress: [first] }
    const local = { ...base, progress: [{ ...first, updatedAt: 4 }] }
    const remote = removeProgress(base, first, 3)
    expect(mergeAccount(syncSnapshot(base), local, snapshotState(remote)).progress)
      .toEqual(local.progress)
  })

  it('handles a second request immediately after a completed task', async () => {
    let count = 0
    const queue = createSyncQueue(async () => { count++ })
    const initial = queue.request()
    await Promise.resolve()
    await queue.request()
    await initial
    expect(count).toBe(2)
  })
})

describe('saturated playback history', () => {
  it('filters deleted progress before limiting live entries', () => {
    const state = { ...createState(), progress: full,
      deletedProgress: [{ type: film.type, videoId: 'm', updatedAt: 901 }],
    }
    const next = mergeNativeProgress(state, {
      context: { profileId: 'main', meta: film, videoId: 'm' },
      updatedAt: 900, position: 42, duration: 100,
    })
    expect(next.progress).toHaveLength(500)
    expect(next.progress.at(-1)).toEqual(full.at(-1))
  })

  it('retains the most recent watched changes of an old unordered journal', () => {
    const changes = Array.from({ length: 501 }, (_, i) => ({
      videoId: 'v' + i, watched: true, updatedAt: i === 0 ? 800 : i,
    }))
    const next = mergeNativeProgress(createState(), {
      context: { profileId: 'main', meta: film, videoId: 'm' },
      updatedAt: 900, position: 0, duration: 0, watchedChanges: changes,
    })
    expect(next.progress).toHaveLength(500)
    expect(next.progress[0].videoId).toBe('v0')
    expect(next.progress.at(-1)?.videoId).toBe('v2')
  })

  it('keeps the nearest 499 inferred episodes even if a long list is out of order', () => {
    const videos = Array.from({ length: 2400 }, (_, i) => ({
      id: 's' + i, season: 1 + Math.floor(i / 40), episode: 1 + i % 40, title: 'Episode ' + i,
    }))
    for (const entries of [videos, [...videos].reverse()]) {
      const result = recordProgress([], { ...film, type: 'series', videos: entries }, 's2399', 301, 600, 1000)
      expect(result).toHaveLength(500)
      expect(result[0].videoId).toBe('s2399')
      const selected = new Set(result.slice(1).map(item => item.videoId))
      expect(selected.has('s2398')).toBe(true)
      expect(selected.has('s1900')).toBe(true)
      expect(selected.has('s1899')).toBe(false)
    }
  })

  it('keeps inferred progress in preference to older history items', () => {
    const videos = Array.from({ length: 60 }, (_, i) => ({
      id: 's' + i, season: 1, episode: i + 1, title: 'Episode ' + i,
    }))
    const result = recordProgress(full, { ...film, type: 'series', videos }, 's59', 51, 100, 1000)
    expect(result).toHaveLength(500)
    expect(result.filter(p => p.watched === true)).toHaveLength(59)
    expect(result.at(-1)?.updatedAt).toBe(61)
  })
})
