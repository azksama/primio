import { afterEach, expect, it, vi } from 'vitest'
import { cachedMetadata, catalog, clearMetadataCache, metadata } from './addons'
import type { Addon } from './types'
import { expandSeasons } from './anime-seasons'

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: vi.fn() }))
const addon: Addon = {
  url: 'https://catalog.example/manifest.json',
  enabled: true,
  manifest: {
    id: 'api', name: 'API', version: '1', types: ['movie'], resources: ['meta', 'catalog'],
    catalogs: [{ type: 'movie', id: 'popular' }],
  },
}
const film = { type: 'movie', id: 'm', name: 'Film' }
const reply = (data: unknown) => ({ ok: true, text: async () => JSON.stringify(data) })

afterEach(() => {
  clearMetadataCache()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('avoids repeated season searches for 15 s, but retries errors and respects local additions and refresh', async () => {
  vi.useFakeTimers()
  const at = Date.now()
  const addons = [{ ...addon, manifest: { ...addon.manifest, types: ['anime'],
    catalogs: [{ type: 'anime', id: 'list', extra: [{ name: 'search' }] }] } }]
  const show = { type: 'anime', id: 'show1', name: 'Show', description: 'A', genres: ['Drama'],
    videos: [{ id: '1', season: 1, episode: 1, title: '1' }] }
  const sequel = { ...show, id: 'show2', name: 'Show Season 2', videos: [{ ...show.videos[0], id: '2' }] }
  let searches = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/meta/')) return reply({ meta: show })
    if (++searches === 1) throw Error('Offline')
    return reply({ metas: [show] })
  }))
  const open = async (refresh = false, known: typeof show[] = []) =>
    expandSeasons(addons, show, await metadata(addons, show, { refresh }), known, () => true)
  await open()
  await open()
  expect(searches).toBe(2)
  vi.setSystemTime(at + 14999)
  await open()
  expect(searches).toBe(2)
  expect((await open(false, [sequel]))?.videos).toHaveLength(2)
  vi.setSystemTime(at + 15000)
  await open()
  expect(searches).toBe(3)
  await open(true)
  expect(searches).toBe(4)
  clearMetadataCache()
  await open()
  expect(searches).toBe(5)
})

it('expires successful and incomplete entries without extending their life on a cache hit', async () => {
  vi.useFakeTimers()
  const at = Date.now()
  const fetch = vi.fn()
    .mockResolvedValueOnce(reply({ meta: film }))
    .mockResolvedValueOnce(reply({ meta: { ...film, description: 'Added', genres: ['Drama'] } }))
    .mockResolvedValueOnce(reply({ meta: { ...film, description: 'Changed', genres: ['Drama'] } }))
  vi.stubGlobal('fetch', fetch)
  expect((await metadata([addon], film)).metadataStatus).toBe('partial')
  vi.setSystemTime(at + 14999)
  await metadata([addon], film)
  expect(fetch).toHaveBeenCalledTimes(1)
  vi.setSystemTime(at + 15000)
  expect((await metadata([addon], film)).description).toBe('Added')
  vi.setSystemTime(at + 314999)
  await metadata([addon], film)
  expect(fetch).toHaveBeenCalledTimes(2)
  vi.setSystemTime(at + 315000)
  expect((await metadata([addon], film)).description).toBe('Changed')
})

it('shares only simultaneous identical catalogue requests and detaches old reads on clear', async () => {
  let finish!: () => void
  const fetch = vi.fn()
    .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(reply({ metas: [film] })) }))
    .mockResolvedValue(reply({ metas: [film] }))
  vi.stubGlobal('fetch', fetch)
  const load = () => catalog(addon, 'movie', 'popular')
  const first = load()
  const second = load()
  expect(fetch).toHaveBeenCalledTimes(1)
  clearMetadataCache()
  expect(await load()).toEqual([film])
  finish()
  expect(await first).toEqual([])
  expect(await second).toEqual([])
  await load()
  await catalog(addon, 'movie', 'popular', { skip: '100' })
  expect(fetch).toHaveBeenCalledTimes(4)
})

it('finishes the active catalogue after a detail purge without caching its old classifications', async () => {
  let finish!: () => void
  const older = { ...film, genres: ['Animation'], country: 'Japan' }
  const fetch = vi.fn()
    .mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve(reply({ metas: [older] }))
    }))
    .mockResolvedValue(reply({ metas: [film] }))
  vi.stubGlobal('fetch', fetch)
  const pending = catalog(addon, 'movie', 'popular')
  clearMetadataCache({ keepCatalogSubscribers: true })
  finish()
  expect(await pending).toEqual([older])
  expect(await catalog(addon, 'movie', 'popular')).toEqual([film])
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('does not repopulate the metadata cache from a pending title mapping after a clear', async () => {
  let finish!: () => void
  const fetch = vi.fn()
    .mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve(reply({ data: [{ relationships: { item: { data: { id: '1' } } } }] }))
    }))
    .mockResolvedValue(reply({ meta: { ...film, id: 'kitsu:1', description: 'Old' } }))
  vi.stubGlobal('fetch', fetch)
  const old = metadata([addon], { ...film, id: 'mal:1' })
  clearMetadataCache()
  finish()
  await old
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(cachedMetadata([addon], { ...film, id: 'kitsu:1' })).toBeUndefined()
})

it('does not drop a valid entry when an old request fails after a cache clear', async () => {
  let finish!: () => void
  const fetch = vi.fn()
    .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(reply({})) }))
    .mockResolvedValue(reply({ meta: { ...film, description: 'Updated' } }))
  vi.stubGlobal('fetch', fetch)
  const pending = metadata([addon], film)
  clearMetadataCache()
  await metadata([addon], film)
  expect(cachedMetadata([addon], film)?.description).toBe('Updated')
  finish()
  await pending
  expect(cachedMetadata([addon], film)?.description).toBe('Updated')
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('keeps the previous detail available after an unsuccessful refresh', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(reply({ meta: { ...film, description: 'Updated' } }))
    .mockRejectedValueOnce(Error('Offline'))
  vi.stubGlobal('fetch', fetch)
  await metadata([addon], film)
  await metadata([addon], film, { refresh: true })
  expect(cachedMetadata([addon], film)?.description).toBe('Updated')
  expect(fetch).toHaveBeenCalledTimes(2)
})
