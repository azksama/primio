import { afterEach, expect, it, vi } from 'vitest'
import { catalogSlot, flushPages, setCatalogScope } from './catalog-cache'
import * as platform from './platform'
import { cachedMetadata, catalog, clearMetadataCache, metadata } from './addons'
import type { Addon } from './types'
import { expandSeasons } from './anime-seasons'

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: vi.fn() }))
const addon: Addon = {
  url: 'https://catalog.example/manifest.json',
  enabled: true,
  manifest: {
    id: 'api',
    name: 'API',
    version: '1',
    types: ['movie'],
    resources: ['meta', 'catalog'],
    catalogs: [{ type: 'movie', id: 'popular' }],
  },
}
const film = { type: 'movie', id: 'm', name: 'Film' }
const reply = (data: unknown) => ({ ok: true, text: async () => JSON.stringify(data) })

afterEach(() => {
  setCatalogScope()
  clearMetadataCache()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('avoids repeated season searches for 15 s, but retries errors and respects local additions and refresh', async () => {
  vi.useFakeTimers()
  const at = Date.now()
  const addons = [
    {
      ...addon,
      manifest: {
        ...addon.manifest,
        types: ['anime'],
        catalogs: [{ type: 'anime', id: 'list', extra: [{ name: 'search' }] }],
      },
    },
  ]
  const show = {
    type: 'anime',
    id: 'show1',
    name: 'Show',
    description: 'A',
    genres: ['Drama'],
    videos: [{ id: '1', season: 1, episode: 1, title: '1' }],
  }
  const sequel = {
    ...show,
    id: 'show2',
    name: 'Show Season 2',
    videos: [{ ...show.videos[0], id: '2' }],
  }
  let searches = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('/meta/')) return reply({ meta: show })
      if (++searches === 1) throw Error('Offline')
      return reply({ metas: [show] })
    }),
  )
  const open = async (refresh = false, known: (typeof show)[] = []) =>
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
  const fetch = vi
    .fn()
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

it('ignores future cache timestamps after a clock rollback', async () => {
  vi.useFakeTimers()
  const fetch = vi.fn()
    .mockResolvedValueOnce(reply({ meta: { ...film, description: 'First' } }))
    .mockResolvedValueOnce(reply({ meta: { ...film, description: 'New' } }))
  vi.stubGlobal('fetch', fetch)
  await metadata([addon], film)
  vi.setSystemTime(Date.now() - 3_600_000)
  expect(cachedMetadata([addon], film)).toBeUndefined()
  expect((await metadata([addon], film)).description).toBe('New')
})

it('shares only simultaneous identical catalogue requests and detaches old reads on clear', async () => {
  let finish!: () => void
  const fetch = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(reply({ metas: [film] }))
        }),
    )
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
  const fetch = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(reply({ metas: [older] }))
        }),
    )
    .mockResolvedValue(reply({ metas: [film] }))
  vi.stubGlobal('fetch', fetch)
  const pending = catalog(addon, 'movie', 'popular')
  clearMetadataCache({ keepCatalogSubscribers: true })
  finish()
  expect(await pending).toEqual([older])
  expect(await catalog(addon, 'movie', 'popular')).toEqual([film])
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('releases a detached catalogue when its last reader leaves without cancelling the new page', async () => {
  const signals: AbortSignal[] = []
  let release!: () => void
  const paused = new Promise<void>((resolve) => { release = resolve })
  const fetch = vi.fn(async (_url: string, { signal }) => {
    signals.push(signal)
    await paused
    return reply({ metas: [film] })
  })
  vi.stubGlobal('fetch', fetch)
  const reader = new AbortController()
  const load = (signal?: AbortSignal) =>
    catalog(addon, 'movie', 'popular', undefined, true, signal)
  const old = load(reader.signal)
  clearMetadataCache({ keepCatalogSubscribers: true })
  const current = load()
  reader.abort()
  const joined = load()
  release()
  await expect(old).rejects.toMatchObject({ name: 'AbortError' })
  expect(await Promise.all([current, joined])).toEqual([[film], [film]])
  expect(signals.map((s) => s.aborted)).toEqual([true, false])
})

it('aborts a catalogue on profile change even after a manual detail purge', async () => {
  let transport!: AbortSignal
  let release!: () => void
  const pause = new Promise<void>((resolve) => { release = resolve })
  vi.stubGlobal('fetch', async (_url: string, { signal }: { signal: AbortSignal }) => {
    transport = signal
    await pause
    return reply({ metas: [film] })
  })
  const old = catalog(addon, 'movie', 'popular')
  clearMetadataCache({ keepCatalogSubscribers: true })
  clearMetadataCache()
  release()
  expect(await old).toEqual([])
  expect(transport.aborted).toBe(true)
})

it('does not repopulate the metadata cache from a pending title mapping after a clear', async () => {
  let finish!: () => void
  const fetch = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () =>
            resolve(reply({ data: [{ relationships: { item: { data: { id: '1' } } } }] }))
        }),
    )
    .mockResolvedValue(reply({ meta: { ...film, id: 'kitsu:1', description: 'Old' } }))
  vi.stubGlobal('fetch', fetch)
  const old = metadata([addon], { ...film, id: 'mal:1' })
  clearMetadataCache()
  finish()
  await old
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(cachedMetadata([addon], { ...film, id: 'kitsu:1' })).toBeUndefined()
})

it('keeps the mapped Kitsu read and its updates alive when the first MAL reader leaves', async () => {
  const first = new AbortController()
  const dropped = vi.fn()
  const visible = vi.fn()
  let started!: () => void
  const waiting = new Promise<void>((resolve) => { started = resolve })
  let finish!: () => void
  const release = new Promise<void>((resolve) => { finish = resolve })
  let transport!: AbortSignal
  const mapped = { ...film, id: 'kitsu:42', description: 'Mapped' }
  const fetch = vi.fn(async (url: string, { signal }) => {
    if (url.includes('/mappings?'))
      return reply({ data: [{ relationships: { item: { data: { id: '42' } } } }] })
    transport = signal
    started()
    await release
    return reply({ meta: mapped })
  })
  vi.stubGlobal('fetch', fetch)
  const seed = { ...film, id: 'mal:7' }
  const background = metadata([], seed, {
    signal: first.signal, lane: 'prefetch', onUpdate: dropped,
  })
  const detail = metadata([], seed, { onUpdate: visible })
  const settled = Promise.allSettled([background, detail])
  await waiting
  first.abort()
  const interrupted = transport.aborted
  finish()
  expect(await settled).toMatchObject([
    { status: 'rejected', reason: { name: 'AbortError' } },
    { status: 'fulfilled', value: mapped },
  ])
  expect(interrupted).toBe(false)
  expect(visible).toHaveBeenCalledWith(expect.objectContaining(mapped))
  expect(dropped).not.toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('returns unavailable instead of an old Kitsu result on profile change', async () => {
  let started!: () => void
  const waiting = new Promise<void>((resolve) => { started = resolve })
  let finish!: () => void
  const pause = new Promise<void>((resolve) => { finish = resolve })
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('/mappings?'))
      return reply({ data: [{ relationships: { item: { data: { id: '42' } } } }] })
    started()
    await pause
    return reply({ meta: { description: 'Old' } })
  })
  const old = metadata([], { ...film, id: 'mal:7' })
  await waiting
  clearMetadataCache()
  finish()
  await expect(old).resolves.toMatchObject({ id: 'kitsu:42', metadataStatus: 'unavailable' })
  expect(cachedMetadata([], { ...film, id: 'kitsu:42' })).toBeUndefined()
})

it('cancels the shared transport only after both origin and detail readers leave', async () => {
  const first = new AbortController()
  const second = new AbortController()
  const transports: AbortSignal[] = []
  vi.stubGlobal('fetch', (_url: string, { signal }: RequestInit) =>
    new Promise((_, reject) => {
      transports.push(signal!)
      signal!.addEventListener('abort', () => reject(signal!.reason))
    }),
  )
  const result = Promise.allSettled([
    metadata([addon], film, { signal: first.signal, verifyOrigin: true }),
    metadata([addon], film, { signal: second.signal }),
  ])
  first.abort()
  const aborted = transports.map((transport) => transport.aborted)
  second.abort()
  expect(await result).toMatchObject([
    { status: 'rejected', reason: { name: 'AbortError' } },
    { status: 'rejected', reason: { name: 'AbortError' } },
  ])
  expect(aborted).toEqual([false])
  expect(transports[0].aborted).toBe(true)
})

it('does not drop a valid entry when an old request fails after a cache clear', async () => {
  let finish!: () => void
  const fetch = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(reply({}))
        }),
    )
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
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(reply({ meta: { ...film, description: 'Updated' } }))
    .mockRejectedValueOnce(Error('Offline'))
  vi.stubGlobal('fetch', fetch)
  await metadata([addon], film)
  await metadata([addon], film, { refresh: true })
  expect(cachedMetadata([addon], film)?.description).toBe('Updated')
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('shares a search while cancelling each consumer independently', async () => {
  let end!: (v: unknown) => void
  let transport!: AbortSignal
  const fetch = vi.fn(
    (_url, { signal }) =>
      new Promise((resolve) => {
        transport = signal
        end = resolve
      }),
  )
  vi.stubGlobal('fetch', fetch)
  const a = new AbortController(),
    b = new AbortController()
  const run = (c: AbortController) =>
    catalog(addon, 'movie', 'popular', { search: 'art' }, true, c.signal)
  const first = run(a),
    second = run(b)
  expect(fetch).toHaveBeenCalledTimes(1)
  a.abort()
  await expect(first).rejects.toMatchObject({ name: 'AbortError' })
  expect(transport.aborted).toBe(false)
  end(reply({ metas: [film] }))
  expect(await second).toEqual([film])
  const third = run(b)
  b.abort()
  await expect(third).rejects.toMatchObject({ name: 'AbortError' })
  expect(transport.aborted).toBe(true)
  end(reply({ metas: [] }))
  await expect(run(b)).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('preserves offsets, expires pages and never persists queries or uses another profile', async () => {
  vi.useFakeTimers()
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(reply({ metas: [{}, film] }))
    .mockResolvedValueOnce(reply({ metas: [{ ...film, name: 'Sensitive query' }] }))
    .mockRejectedValue(Error('Offline'))
  vi.stubGlobal('fetch', fetch)
  const provider = { ...addon, url: 'https://catalog.example/private-config/manifest.json' }
  const run = (extra: Record<string, string> = { skip: '100' }) =>
    catalog(provider, 'movie', 'popular', extra)
  setCatalogScope('profile-a-fr')
  expect(await run()).toEqual([film])
  await run({ search: 'Sensitive query' })
  await flushPages()
  const data = await platform.readSecure('catalogPages')
  expect(data).toContain('Film')
  expect(data).not.toMatch(/private-config|Sensitive query|profile-a-fr/)
  setCatalogScope('profile-b-fr')
  await expect(run()).rejects.toThrow('Offline')
  setCatalogScope('profile-a-fr')
  const fallback = await run()
  expect(fallback).toEqual([film])
  expect(fallback.stale).toBe(true)
  expect(fallback.receivedCount).toBe(2)
  await expect(run({ search: 'Sensitive query' })).rejects.toThrow('Offline')
  vi.setSystemTime(Date.now() + 7 * 86400000)
  await expect(run()).rejects.toThrow()
})

it('shares a pending storage read across offline pages and retries after a storage failure', async () => {
  setCatalogScope('offline-profile')
  const pages = Array.from({ length: 24 }, (_, i) => catalogSlot('row' + i, false)!)
  pages.forEach((slot, i) => slot.save([{ ...film, id: String(i) }]))
  await flushPages()
  const disk = vi.spyOn(platform, 'readSecure').mockRejectedValueOnce(Error('Busy'))
  const failed = await Promise.allSettled(pages.map((slot) => slot.read()))
  expect(failed.every((r) => r.status === 'rejected')).toBe(true)
  const restored = await Promise.all(pages.map((slot) => slot.read()))
  expect(restored.map((page) => page?.[0].id)).toEqual(pages.map((_, i) => String(i)))
  expect(disk).toHaveBeenCalledTimes(2)
})

it('renders animation previews without blocking on detail lookups, and reuses pages only on request', async () => {
  vi.useFakeTimers()
  const animation = { ...film, genres: ['Animation'] }
  const fetch = vi.fn().mockResolvedValue(reply({ metas: [animation] }))
  vi.stubGlobal('fetch', fetch)
  const open = () => catalog(addon, 'movie', 'popular', undefined, true)
  expect(await open()).toEqual([animation])
  expect(await open()).toEqual([animation])
  expect(fetch).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(60_000)
  await open()
  clearMetadataCache()
  await open()
  expect(fetch).toHaveBeenCalledTimes(3)
  for (let i=0; i<2; i++) await catalog(addon, 'movie', 'popular', { search: 'Film' }, true)
  expect(fetch).toHaveBeenCalledTimes(5)
})

it('keeps the active title when a shared calendar reader is closed', async () => {
  let complete!: (v: unknown) => void
  let transport!: AbortSignal
  const fetch = vi.fn(
    (_url, { signal }) =>
      new Promise((resolve) => {
        transport = signal
        complete = resolve
      }),
  )
  vi.stubGlobal('fetch', fetch)
  const calendar = new AbortController()
  const update = vi.fn()
  const scheduled = metadata([addon], film, {
    lane: 'calendar',
    signal: calendar.signal,
    onUpdate: update,
  })
  const title = metadata([addon], film)
  expect(fetch).toHaveBeenCalledTimes(1)
  calendar.abort()
  await expect(scheduled).rejects.toMatchObject({ name: 'AbortError' })
  expect(transport.aborted).toBe(false)
  complete(reply({ meta: { ...film, description: 'Title' } }))
  expect((await title).description).toBe('Title')
  expect(update).not.toHaveBeenCalled()
})

it('stops the last detail refresh without discarding the previous result or poisoning the next request', async () => {
  let abandoned!: AbortSignal
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(reply({ meta: { ...film, description: 'First' } }))
    .mockImplementationOnce(
      (_url, { signal }) =>
        new Promise((_, reject) => {
          abandoned = signal
          signal.addEventListener('abort', () => reject(signal.reason))
        }),
    )
    .mockResolvedValueOnce(reply({ meta: { ...film, description: 'New' } }))
  vi.stubGlobal('fetch', fetch)
  const controller = new AbortController()
  await metadata([addon], film)
  const detail = metadata([addon], film, { refresh: true, signal: controller.signal })
  controller.abort()
  await expect(detail).rejects.toMatchObject({ name: 'AbortError' })
  expect(abandoned.aborted).toBe(true)
  expect(cachedMetadata([addon], film)?.description).toBe('First')
  expect((await metadata([addon], film, { refresh: true })).description).toBe('New')
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('keeps background season searches speculative until an interactive reader joins', async () => {
  const started: string[] = []
  let release!: () => void
  const blocked = new Promise<void>(resolve => { release = resolve })
  vi.stubGlobal('fetch', async (url: string) => {
    const term = url.split('search=')[1].split('.json')[0]
    started.push(term)
    if (term === 'one') await blocked
    return reply({ metas: [film] })
  })
  const background = (search: string) =>
    catalog(addon, 'anime', 'list', { search }, true, undefined, 'prefetch')
  const one = background('one')
  const two = background('two')
  const three = background('three')
  try {
    expect(started).toEqual(['one'])
    await catalog(addon, 'anime', 'list', { search: 'three' })
    expect(started).toEqual(['one', 'three'])
  } finally {
    release()
    await Promise.all([one, two, three])
  }
  expect(started).toEqual(['one', 'three', 'two'])
})

it('carries the foreground priority into later metadata batches on a busy host', async () => {
  vi.useFakeTimers()
  const providers = Array.from({ length: 5 }, (_, i) => ({
    ...addon, url: 'https://catalog.example/' + i + '/manifest.json',
  }))
  let release!: () => void
  const pause = new Promise<void>((resolve) => { release = resolve })
  const started: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('/catalog/')) {
      await pause
      return reply({ metas: [] })
    }
    started.push(new URL(url).pathname.split('/')[1])
    return reply({ meta: film })
  })
  const slow = catalog(addon, 'movie', 'popular', undefined, true, undefined, 'prefetch')
  const prefetch = metadata(providers, film, { lane: 'prefetch' })
  expect(started).toEqual([])
  const visible = metadata(providers, film)
  await vi.advanceTimersByTimeAsync(0)
  const beforeRelease = started.slice()
  release()
  await Promise.all([slow, prefetch, visible])
  expect(beforeRelease).toEqual(['0', '1', '2', '3', '4'])
  expect(started).toEqual(beforeRelease)
})
