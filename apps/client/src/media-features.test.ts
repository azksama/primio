import { describe, it, expect, vi } from 'vitest'
import { createState } from './preferences'
import { collectionKey } from './library-key'
import { parsePlaylist, currentGuide, xmlTime } from './live-guide'
import { backup, restore, decodeBackup } from './portable'
import {
  mergeSimkl,
  simklChanges,
  simklPayload,
  exchange,
  pullSimkl,
  acceptChanges,
  getConnection,
  disconnect,
  sendSimkl,
} from './simkl'
import { tvRows } from './tv-resume'
import { viewingFraction } from './progress'
import { invoke } from '@tauri-apps/api/core'
import type { Progress } from './types'
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: vi.fn() }))
const movie = { id: 'tt1234567', name: 'Film', type: 'movie' }
const show = { id: 'tt2345678', name: 'Show', type: 'series' }
const film = { title: movie.name, ids: { imdb: movie.id } }
const series = { title: show.name, ids: { imdb: show.id } }
const local: Progress = { ...movie, videoId: movie.id, position: 30, duration: 200, updatedAt: 10 }

describe('guide local', () => {
  it('ignores embedded directives, private addresses and duplicate entries', () => {
    const text =
      '#EXTM3U\n#EXTINF:-1 tvg-id="a" group-title="Sports",TV\n#EXTVLCOPT:http-referrer=bad\nhttps://example.org/a.m3u8\n'
    const rows = parsePlaylist(
      text + text + '#EXTINF:20,Local\nhttp://127.0.0.1/feed\n#EXTINF:0,Bad\nfile:///tmp/x\n',
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ name: 'TV', group: 'Sports', guide: 'a' })
    expect(() => parsePlaylist('#EXTM3U\n#EXTINF:-1,IP\nhttp://169.254.169.254/live')).toThrow()
  })
  it('normalizes XMLTV offsets and advances at the exact end of a programme', () => {
    expect(xmlTime('20261231230000 -0500')).toBe(Date.UTC(2027, 0, 1, 4))
    expect(xmlTime('202701010530 +0130')).toBe(Date.UTC(2027, 0, 1, 4))
    const slots = [
      { channel: 'a', name: 'A', start: 100, end: 200 },
      { channel: 'a', name: 'B', start: 200, end: 300 },
    ]
    expect(currentGuide(slots, 199).get('a')).toEqual({ current: slots[0], next: slots[1] })
    expect(currentGuide(slots, 200).get('a')).toEqual({ current: slots[1] })
  })
  it('publishes per-profile keys without source addresses or private posters', () => {
    const data = { ...local, poster: 'https://example.org/photo?private=true' }
    const [a] = tvRows('a', [data]),
      [b] = tvRows('b', [data])
    expect(a.key).toMatch(/^[a-f0-9]{64}$/)
    expect(a.key).not.toEqual(b.key)
    expect(a.position).toBe(30000)
    expect(JSON.stringify(a)).not.toContain('private')
    expect(JSON.stringify(a)).not.toContain(movie.id)
  })
})
describe('sauvegarde portable', () => {
  it('keeps preferences, folders, public manifests and layout without credentials or history', () => {
    const state = createState()
    state.settings.audioRegion = 'ca'
    state.settings.homeRows = [{ id: 'foo', hidden: true, banner: false }]
    state.library = [{ ...movie, poster: 'https://example.org/private' }]
    state.progress = [local]
    state.collections = [{ id: 'films', name: 'Films', items: [collectionKey(movie)] }]
    state.addons = [
      { url: 'https://example.org/manifest.json', enabled: true },
      { url: 'https://example.org/private/manifest.json', enabled: true },
    ]
    Object.assign(state.settings, {
      token: 'private',
      sourcePreferences: [{ provider: 'private' }],
    })
    const raw = JSON.stringify(backup(state))
    expect(raw).not.toMatch(/private|progress|token|sourcePreferences/)
    const copy = decodeBackup(raw)
    const target = createState()
    target.library = [show]
    const result = restore(target, copy, ['preferences', 'home', 'collections'])
    expect(result.settings.audioRegion).toBe('ca')
    expect(result.library).toHaveLength(2)
    expect(result.collections).toEqual(state.collections)
    expect(result.settings.homeRows?.[0].hidden).toBe(true)
    expect(result.addons).toEqual(target.addons)
    expect(copy.addons).toHaveLength(1)
    expect(restore(result, copy, ['collections']).library).toHaveLength(2)
  })
  it('rejects unrecognized formats and strips unsupported options', () => {
    expect(() => decodeBackup('{}')).toThrow()
    const copy = backup(createState())
    const result = decodeBackup(
      JSON.stringify({
        ...copy,
        preferences: { seekForward: -4, audioRegion: 'de', token: 'secret' },
      }),
    )
    expect(result.preferences).toEqual({})
  })
})
describe('SIMKL', () => {
  it('imports movies, shows, anime, and percentage-only playback without recreating removed history', () => {
    const changes = simklChanges(
      {
        movies: [{ movie: film, status: 'completed', last_watched_at: '2026-03-01' }],
        shows: [
          {
            show: series,
            status: 'watching',
            seasons: [{ number: 2, episodes: [{ number: 3, watched_at: '2026-04-04' }] }],
          },
        ],
        anime: [{ show: { title: 'Test', ids: { mal: 441 } }, status: 'plantowatch' }],
      },
      [
        {
          show: series,
          episode: { number: 4, season: 2 },
          progress: 42.2,
          paused_at: '2026-04-05',
        },
      ],
    )
    expect(changes.progress).toHaveLength(3)
    expect(changes.library.map((m) => m.id)).toEqual([show.id, 'mal:441'])
    const result = mergeSimkl(
      { ...createState(), deletedProgress: [{ type: 'movie', videoId: movie.id, updatedAt: 8 }] },
      changes,
    )
    expect(result.progress.map((p) => p.videoId)).toEqual([show.id + ':2:4', show.id + ':2:3'])
    expect(viewingFraction(result.progress[0])).toBeCloseTo(0.422)
    expect(mergeSimkl(result, changes)).toBe(result)
  })
  it('preserves newer history and rejects unmappable episodes', () => {
    const s = { ...createState(), progress: [local] }
    expect(
      mergeSimkl(s, { library: [], progress: [{ ...local, watched: true, updatedAt: 3 }] }),
    ).toBe(s)
    expect(simklPayload(show, '??')).toBeUndefined()
    expect(simklPayload(show, show.id + ':2:1')).toEqual({
      shows: [{ ids: series.ids, seasons: [{ number: 2, episodes: [{ number: 1 }] }] }],
    })
    expect(simklPayload(movie)).toEqual({ movies: [{ ids: film.ids, to: 'plantowatch' }] })
  })
  it('isolates device links, skips unchanged libraries and requests only deltas after consent', async () => {
    const calls: string[] = []
    const api = vi.mocked(invoke)
    let cursor = '2026-01-01T10:00:00Z'
    api.mockImplementation(async (_cmd, payload) => {
      const args = payload as { operation: string; data?: { from?: string } }
      calls.push(args.operation)
      return (
        {
          token: { access_token: 'test', expires_in: 3600 },
          activities: { all: cursor },
          library: { movies: [] },
          resume: [],
          history: {},
        } as Record<string, unknown>
      )[args.operation] as never
    })
    await exchange('first', 'app', 'pending', () => true)
    expect(await getConnection('other')).toBeUndefined()
    const changes = await pullSimkl('first', 'app')
    await acceptChanges('first', 'app', changes.cursor)
    await pullSimkl('first', 'app')
    expect(calls).toEqual(['token', 'activities', 'library', 'resume', 'activities'])
    cursor = '2026-01-03T10:00:00Z'
    await pullSimkl('first', 'app')
    expect(api).toHaveBeenCalledWith(
      'simkl_request',
      expect.objectContaining({ operation: 'library', data: { from: changes.cursor } }),
    )
    await sendSimkl('first', 'app', movie, movie.id)
    expect(calls.at(-1)).toBe('history')
    await disconnect('first')
    expect(await getConnection('first')).toBeUndefined()
  })
})
