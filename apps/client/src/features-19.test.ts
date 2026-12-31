import { describe, expect, it, vi } from 'vitest'
import { createQueue } from './addon-queue'
import { identifyFillers, unambiguous } from './fillers'
import { episodeQueue, watchVideoId, playbackMeta } from './episodes'
import { trackWarnings } from './travel'
import { audioTarget } from './private-listening'
import { upgradeSources, providerId, opaqueId } from './source-identity'
import { previouslyUsedSource } from './source-preferences'
import { changeScopes, loadLocal } from './local-scope'
import {
  episodeKey,
  classifiedAge,
  commonLimits,
  readRules,
  fitsTime,
  restricted,
  endTime,
  commonEpisode,
  type Rules,
} from './family'
import { recover } from './library-bin'
import { liveBin } from './library-archive'
import { parseDeepLink } from './deeplinks'
import { commitCollection } from './browser-collection'
import { rankForProfile } from './taste'
import { collectionKey } from './library-key'
import { lookup, searchIndex } from './search-index'
import { healthKey, measurable, reliability, rankHealth } from './source-health'
import { spatialScore } from './tv'
import type { Meta, UserState, Stream, Profile, Settings } from './types'
const movie: Meta = {
  name: 'VisionQuest',
  type: 'movie',
  id: 'v',
  genres: ['Adventure'],
  runtime: '105 min',
  cast: ['Ana Gómez'],
  characters: ['Victor Shade'],
  director: ['John Smith'],
  universe: 'Marvel',
}
const series: Meta = {
  type: 'series',
  id: 's',
  name: 'Series',
  videos: [
    { id: 'ep1', title: 'Ep 1', season: 1, episode: 1 },
    { id: 'ep2', title: 'Ep 2', season: 1, episode: 2 },
    { id: 'ep3', title: 'Ep 3', season: 1, episode: 3 },
  ],
}
const state = {
  activeProfileId: 'owner',
  library: [],
  collections: [],
  profiles: [],
  settings: {},
  progress: [],
} as unknown as UserState
const now = Date.now()
describe('Scoped browser imports', () => {
  it('accepts a bounded title and no additional action', () => {
    expect(parseDeepLink('primio://collect?type=movie&year=2020&name=La+vie&id=tt1234567')).toEqual(
      { kind: 'collect', id: 'tt1234567', name: 'La vie', type: 'movie', year: '2020' },
    )
    for (const input of [
      'name=a&type=film',
      'name=%00&type=series',
      'name=x&type=movie&url=abc',
      'name=a&type=movie&name=b',
      'name=a&type=movie&id=mal:12',
      'name=a&type=anime&id=tt123456',
      'name=a&type=anime&year=3',
      'name=a&type=movie#watch',
      'type=movie&name=' + 'a'.repeat(151),
    ]) {
      expect(() => parseDeepLink('primio://collect?' + input)).toThrow()
    }
  })
  it('requires the current account profile and inserts exactly one member', () => {
    const created = commitCollection(state, 'owner', movie, 'one', '  Friends ')
    const repeated = commitCollection(created, 'owner', movie, 'one')
    expect(repeated.collections).toEqual([
      { id: 'one', name: 'Friends', items: [collectionKey(movie)] },
    ])
    expect(repeated.library).toHaveLength(1)
    expect(commitCollection(state, 'other', movie, 'one', 'Friends')).toBe(state)
    expect(commitCollection(state, 'owner', movie, 'missing')).toBe(state)
  })
  it('keeps restored and browser entries inside the profile sync limits', () => {
    const full = {
      ...state,
      collections: Array.from({ length: 50 }, (_, i) => ({ id: String(i), name: 'A', items: [] })),
    }
    expect(commitCollection(full, 'owner', movie, 'other', 'Movies')).toBe(full)
    expect(
      recover(
        full,
        { kind: 'collection', uid: 'a', at: now, value: { id: 'b', name: 'B', items: [] } },
        now,
      ),
    ).toBe(full)
    expect(commitCollection(state, 'owner', movie, 'new', 'x'.repeat(61))).toBe(state)
    expect(commitCollection(state, 'owner', { ...movie, id: 's'.repeat(257) }, '')).toBe(state)
    const limit = {
      ...state,
      library: Array.from({ length: 2000 }, (_, i) => ({ ...movie, id: String(i) })),
    }
    expect(commitCollection(limit, 'owner', movie, '')).toBe(limit)
  })
})
describe('Provider queue', () => {
  it('reserves an interactive slot, cancels queued reads and prefers playback', async () => {
    const q = createQueue(2, 2)
    const calls: string[] = []
    let resume!: () => void
    const slow = q.schedule(
      'h',
      'catalog',
      () =>
        new Promise<void>((r) => {
          resume = r
        }),
    )
    const run = (s: string) => async () => {
      calls.push(s)
    }
    const cancel = new AbortController()
    const old = q.schedule('h', 'catalog', run('cancel'), cancel.signal)
    const bg = q.schedule('h', 'catalog', run('low'))
    const urgent = q.schedule('h', 'playback', run('play'))
    cancel.abort()
    await expect(old).rejects.toMatchObject({ name: 'AbortError' })
    await urgent
    expect(calls).toEqual(['play'])
    resume()
    await Promise.all([slow, bg])
    expect(calls).toEqual(['play', 'low'])
  })
  it('keeps three slots per provider for the active multi-category search', async () => {
    const queue = createQueue(),
      blocked: (() => void)[] = []
    const reads = [0, 1, 2].map(() =>
      queue.schedule(
        'slow',
        'prefetch',
        () => new Promise<void>((resolve) => blocked.push(resolve)),
      ),
    )
    const active = await Promise.all(
      ['movie', 'series', 'anime'].map((kind) =>
        queue.schedule('slow', 'search', async () => kind),
      ),
    )
    expect(active).toEqual(['movie', 'series', 'anime'])
    expect(blocked).toHaveLength(1)
    for (const read of reads) {
      blocked.shift()?.()
      await read
    }
  })
  it('promotes only the shared read requested by the user', async () => {
    const queue = createQueue()
    let release!: () => void
    const blocked = queue.schedule('host', 'prefetch', () => new Promise<void>(r => { release = r }))
    const control = new AbortController()
    const calls: string[] = []
    const selected = queue.schedule('host', 'prefetch', async () => calls.push('selected'), control.signal)
    const other = queue.schedule('host', 'prefetch', async () => calls.push('other'))
    queue.promote(control.signal, 'detail')
    await selected
    expect(calls).toEqual(['selected'])
    release()
    await Promise.all([other, blocked])
    expect(calls).toEqual(['selected', 'other'])
  })
  it('does not isolate unrelated providers and permits one recovery probe', async () => {
    let at = 1000
    const q = createQueue(4, 3, () => at)
    const attempt = vi.fn(async () => {
      throw Error('offline')
    })
    for (let i = 0; i < 3; i++)
      await expect(q.schedule('a', 'detail', attempt)).rejects.toThrow('offline')
    await expect(q.schedule('a', 'catalog', attempt)).rejects.toThrow('cooling')
    expect(attempt).toHaveBeenCalledTimes(3)
    await expect(q.schedule('b', 'catalog', async () => 42)).resolves.toBe(42)
    at += 16000
    await expect(q.schedule('a', 'detail', async () => 1)).resolves.toBe(1)
    await expect(q.schedule('a', 'catalog', async () => 2)).resolves.toBe(2)
  })
})
describe('Profile and family', () => {
  const limit = {
    age: 12,
    unrated: false,
    start: '20:00',
    end: '02:00',
    quota: 1,
  } as Rules['limit']
  const evening = new Date(2026, 1, 1, 22, 10)
  it('covers overnight schedules and keeps a quota during uninterrupted long episodes', () => {
    expect(fitsTime('20:00', '02:00', evening)).toBe(true)
    expect(endTime(limit, evening)).toBe(+new Date(2026, 1, 2, 2))
    expect(fitsTime('20:00', '02:00', new Date(2026, 1, 2, 2))).toBe(false)
    expect(classifiedAge('TV-14')).toBe(14)
    expect(classifiedAge('-12')).toBe(12)
    expect(restricted({ limit }, movie, movie.id, +evening)).toContain('Classification')
    const rated = { ...series, ageRating: 'TV-G' }
    const rule = { limit, episodes: [{ id: episodeKey(rated, 'ep1'), at: +evening - 1000 }] }
    expect(restricted(rule, rated, 'ep1', +evening)).toBe('')
    expect(restricted(rule, rated, 'ep2', +evening)).toContain('Limite')
    expect(restricted(rule, { ...rated, id: 'another-series' }, 'ep1', +evening)).toContain(
      'Limite',
    )
    expect(restricted(rule, rated, 'ep2', +evening + 31 * 60000)).toBe('')
  })
  it('resumes at the earliest unfinished episode of either partner', () => {
    const row = {
      ...series,
      videoId: 'ep1',
      duration: 100,
      position: 100,
      updatedAt: now,
      watched: true,
    }
    const other = {
      progress: [row, { ...row, videoId: 'ep2', updatedAt: now + 1 }],
    } as unknown as Profile
    expect(commonEpisode(series, { ...state, progress: [row] }, other)).toBe('ep2')
  })
  it('expires deleted titles after 30 days and never overwrites a newer copy', () => {
    const item = { kind: 'title' as const, at: now, uid: 'a', value: movie, groups: [] }
    expect(liveBin([item], now + 30 * 86400000)).toEqual([])
    const next = recover(state, item, now)
    expect(recover(next, item, now)).toBe(next)
    expect(next.library).toEqual([movie])
    expect(recover(state, item, now + 31 * 86400000)).toBe(state)
  })
})
describe('Discovery', () => {
  it('matches typos, accents, cast, direction, character and universe', () => {
    const index = searchIndex([movie])
    expect(lookup(index, 'VisoinQuest', 'Titres')[0]?.m).toEqual(movie)
    expect(lookup(index, 'Ana Gomez', 'Acteurs')[0]?.m).toEqual(movie)
    expect(lookup(index, 'Victor Shade', 'Personnages')[0]?.m).toEqual(movie)
    expect(lookup(index, 'John', 'Réalisation')[0]?.m).toEqual(movie)
    expect(lookup(index, 'Marvel', 'Univers')[0]?.m).toEqual(movie)
    expect(lookup(index, 'John', 'Acteurs')).toEqual([])
  })
  it('uses time limits and distinguishes a later choice from a permanent negative opinion', () => {
    const settings = {} as Settings
    const items = [movie]
    expect(rankForProfile(items, [], 'similar', [], settings)[0].match).toBeUndefined()
    expect(rankForProfile(items, [], 'similar', [], settings, { minutes: 35 })).toEqual([])
    const signals = [{ key: collectionKey(movie), at: now, skippedUntil: now + 1000 }]
    expect(rankForProfile(items, [], 'similar', [], settings, { signals, now })).toEqual([])
    expect(
      rankForProfile(items, [], 'similar', [], settings, { signals, now: now + 1500 }),
    ).toHaveLength(1)
    expect(
      rankForProfile(
        items,
        [],
        'similar',
        [],
        { opinions: [{ ...movie, like: false }] },
        { now: now + 1500 },
      ),
    ).toEqual([])
  })
})
describe('Reliability and remote controls', () => {
  it('does not store paths, score unknown streams or probe signed links', () => {
    const a: Stream = {
      url: 'https://cdn.example/episode.mp4',
      addonKey: 'https://provider.example/userconfig/manifest.json',
      name: '1080p',
    }
    const b = { ...a, url: 'https://other.example/episode.mp4?token=private' }
    const key = healthKey(a)
    expect(key).not.toContain('userconfig')
    expect(healthKey(b)).not.toContain('private')
    expect(measurable(a)).toBe(true)
    expect(measurable(b)).toBe(false)
    expect(measurable({ ...a, behaviorHints: { proxyHeaders: { request: {} } } })).toBe(false)
    const score = reliability(
      [
        { key, at: now, outcome: 'error' },
        { key, at: now - 1, outcome: 'error' },
      ],
      now,
    )
    expect(score(key).failed).toBe(true)
    expect(score(healthKey(b)).percent).toBeUndefined()
    expect(rankHealth([a, b], (item) => score(healthKey(item)))).toEqual([b, a])
  })
  it('stays in the same row of cards for horizontal navigation', () => {
    const r = (x: number, y: number, width = 90, height = 140) =>
      ({ x, y, width, height }) as DOMRect
    expect(spatialScore(r(3, 10), r(100, 10), 'ArrowRight')).toBeLessThan(
      spatialScore(r(3, 10), r(20, 170), 'ArrowRight'),
    )
    expect(spatialScore(r(100, 10), r(3, 10), 'ArrowRight')).toBe(Infinity)
  })
})

describe('Continuity and family safeguards', () => {
  it('handles holes, future releases, shuffled episode lists and completed series', () => {
    const row = {
      ...series,
      videoId: 'ep1',
      duration: 100,
      position: 100,
      updatedAt: now,
      watched: true,
    }
    const both = { ...state, progress: [row, { ...row, videoId: 'ep3', updatedAt: now + 1 }] }
    const other = { progress: both.progress } as unknown as Profile
    const show = {
      ...series,
      videos: [
        { ...series.videos![0], episode: 0, id: 'future', released: '2099-01-01' },
        ...series.videos!.slice().reverse(),
      ],
    }
    expect(commonEpisode(show, both, other)).toBe('ep2')
    const all = [...both.progress, { ...row, videoId: 'ep2' }]
    expect(commonEpisode(show, { ...both, progress: all }, { ...other, progress: all })).toBe('ep1')
  })
  it('enforces both profiles, earliest time and invalid rule rejection', () => {
    const pin = { salt: 'a'.repeat(32), hash: 'b'.repeat(64) }
    const a = readRules({
      limit: { pin, start: '07:00', end: '20:00', age: 16, quota: 3, unrated: false },
    })
    const b = readRules({
      limit: { pin, start: '08:00', end: '19:30', age: 10, quota: 1, unrated: false },
    })
    const at = +new Date(2026, 1, 1, 19)
    expect(commonLimits([a, b], { ...series, ageRating: 'TV-G' }, 'ep1', at)).toEqual({
      controlled: true,
      stopAt: +new Date(2026, 1, 1, 19, 30),
    })
    expect(() => commonLimits([a, b], { ...series, ageRating: 'TV-14' }, 'ep1', at)).toThrow()
    expect(() => readRules({ limit: { ...a.limit!, end: '44:88' } })).toThrow()
    expect(() => readRules({ limit: { ...a.limit!, pin: { ...pin, salt: '' } } })).toThrow()
    expect(playbackMeta({ ...series, certification: 'TV-G' }, 'ep1').ageRating).toBe('TV-G')
  })
  it('commits two profiles as one unit and preserves both when an update fails', async () => {
    await changeScopes('familyRules', ['one', 'two'], () => [{ total: 1 }, { total: 2 }])
    await expect(
      changeScopes('familyRules', ['one', 'two'], () => {
        throw Error('rejected')
      }),
    ).rejects.toThrow()
    expect(await loadLocal('familyRules', 'one')).toEqual({ total: 1 })
    expect(await loadLocal('familyRules', 'two')).toEqual({ total: 2 })
  })
  it('skips only opted-in fillers and respects overrides and season boundaries', () => {
    const meta = { ...series, videos: series.videos!.map((v, i) => ({ ...v, filler: i === 0 })) }
    const skip = identifyFillers(meta, {
      id: 's',
      ids: ['ep3'],
      manual: [
        ['ep1', false],
        ['ep2', true],
      ],
    })
    expect([...skip]).toEqual(['ep2'])
    const queue = episodeQueue(meta, 'ep1', now, false, [], skip)
    expect(queue.nextVideoId).toBe('ep3')
    expect(queue.episodes).toHaveLength(3)
    expect(watchVideoId(meta, [], now, identifyFillers(meta))).toBe('ep2')
    expect(unambiguous(meta)).toBe(true)
    expect(
      unambiguous({ ...meta, videos: [...meta.videos, { ...meta.videos[1], season: 2 }] }),
    ).toBe(false)
    expect(unambiguous({ ...meta, videos: [...meta.videos, meta.videos[0]] })).toBe(false)
  })
  it('checks audio and subtitles for the correct series when preparing a trip', () => {
    const it = { meta: { meta: series } } as import('./downloads').OfflineItem
    const s = {
      audioLanguage: 'eng',
      subtitleLanguage: 'fr',
      subtitles: true,
      trackPreferences: [
        { contentId: 's', contentType: 'movie', audio: { language: 'zh' } },
        { contentId: 's', contentType: 'series', audio: { language: 'ja' } },
      ],
    } as unknown as Settings
    expect(trackWarnings(it, { duration: 10, audio: ['jpn'], subtitles: ['fre'] }, s)).toHaveLength(
      0,
    )
    expect(trackWarnings(it, { duration: 10, audio: ['eng'], subtitles: [] }, s)).toHaveLength(2)
  })
  it('does not extrapolate a paused private audio clock and bounds latency', () => {
    const c = {
      ok: true,
      ack: true,
      source: 'id',
      language: 'fra',
      paused: false,
      position: 15,
      speed: 1.5,
    }
    expect(audioTarget(c, 200, 50)).toBeCloseTo(15.2)
    expect(audioTarget({ ...c, paused: true }, 2000, -100)).toBeCloseTo(14.9)
    expect(audioTarget(c, 5000, 0)).toBeCloseTo(15.6)
    expect(audioTarget({ ...c, position: 0 }, 0, -500)).toBe(0)
  })
  it('migrates sensitive source identifiers once while preserving a match across signed URLs', async () => {
    const provider = 'https://cdn.example/secret-config/manifest.json'
    const s = {
      sourceFilters: { provider },
      sourcePreferences: [
        {
          provider,
          bingeGroup: 'secret-token',
          contentId: 'series:s',
          videoId: 'ep1',
          fingerprint: JSON.stringify(['file', 'secret-file.mkv', 'HD']),
        },
      ],
    } as unknown as Settings
    const result = upgradeSources(s)
    expect(JSON.stringify(result)).not.toContain('secret')
    expect(result.sourceFilters?.provider).toBe(providerId(provider))
    expect(result.sourcePreferences?.[0].bingeGroup).toBe(opaqueId('secret-token'))
    expect(upgradeSources(result)).toBe(result)
    const stream = {
      name: 'HD',
      url: 'https://cdn.example/t.mkv?new=1',
      addonKey: provider,
      behaviorHints: { filename: 'secret-file.mkv' },
    }
    expect(await previouslyUsedSource([stream], result, series, 'ep1')).toBe(stream)
  })
})
