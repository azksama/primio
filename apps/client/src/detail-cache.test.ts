import { afterEach, expect, it, vi } from 'vitest'
import { detailSlot, DETAIL_TTL, clearDetailCache, detailCacheSize } from './detail-cache'
import { episodeOrigin, mergeSeasons } from './anime-seasons'
import { usableDetail } from './addons'
import { readSecure, writeSecure } from './platform'
import type { Addon, Meta } from './types'

const files = new Map<string, string>()
vi.mock('./platform', () => ({
  readSecure: vi.fn(async (key: string) => files.get(key) ?? null),
  writeSecure: vi.fn(async (key: string, value: string) => {
    files.set(key, value)
  }),
}))
const addon = (name: string): Addon => ({
  url: 'https://' + name + '.example/manifest.json',
  enabled: true,
  manifest: { id: name, name, version: '1', types: ['series'], resources: ['meta'] },
})
const a = addon('first'),
  b = addon('second')
const series: Meta = {
  id: 'tt1',
  type: 'series',
  name: 'Example',
  description: 'Synopsis',
  metadataStatus: 'partial',
  videos: [{ id: 'tt1:1:1', title: 'Pilot' }],
}

afterEach(() => {
  files.clear()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.useRealTimers()
})

it('allows useful pages without genres but keeps retry available for missing episodes', () => {
  expect(usableDetail(series)).toBe(true)
  expect(usableDetail({ ...series, type: 'anime', videos: [] })).toBe(false)
  expect(usableDetail({ ...series, type: 'movie', videos: [] })).toBe(true)
})

it('expires exactly after 72 hours without extending the deadline on a read or a failed refresh', async () => {
  vi.useFakeTimers()
  const at = Date.now()
  const slot = await detailSlot([a], series, 'profile')
  await slot.save({ ...series, shuffleEpisode: true })
  vi.setSystemTime(at + DETAIL_TTL - 1)
  expect(await slot.read()).toMatchObject({ fresh: true, detail: { description: 'Synopsis' } })
  expect((await slot.read())?.detail).not.toHaveProperty('shuffleEpisode')
  vi.setSystemTime(at + DETAIL_TTL)
  await slot.save({ ...series, metadataStatus: 'unavailable' })
  await slot.save({ ...series, videos: [] })
  expect(await slot.read()).toMatchObject({ fresh: false, detail: { description: 'Synopsis' } })
  await slot.save({ ...series, description: 'New' })
  expect(await slot.read()).toMatchObject({ fresh: true, detail: { description: 'New' } })
})

it('separates scopes, languages, addon priority and versions without storing manifest URLs', async () => {
  const page = await detailSlot([a, b], series, 'one/fr')
  await page.save(series)
  for (const scope of ['two/fr', 'one/en'])
    expect(await (await detailSlot([a, b], series, scope)).read()).toBeUndefined()
  expect(await (await detailSlot([b, a], series, 'one/fr')).read()).toBeUndefined()
  expect(
    await (
      await detailSlot([{ ...a, manifest: { ...a.manifest, version: '2' } }, b], series, 'one/fr')
    ).read(),
  ).toBeUndefined()
  expect([...files.values()].join('')).not.toMatch(/one\/fr|manifest.json/)
  expect([...files.keys()][0]).toMatch(/^detailCache_[a-f0-9]$/)
})

it('reconstructs grouped anime and episode source IDs after storage', async () => {
  const first: Meta = { ...series, type: 'anime', name: 'Story Season 1' }
  const second: Meta = {
    ...first,
    id: 'tt2',
    name: 'Story Season 2',
    videos: [{ id: 'v2', title: 'Return' }],
  }
  const slot = await detailSlot([a], first, 'profile')
  await slot.save(mergeSeasons([first, second])!)
  const detail = (await slot.read())!.detail
  expect(detail.seasonCount).toBe(2)
  expect(episodeOrigin(detail, 'v2').id).toBe('tt2')
})

it('recovers after malformed storage, a failed write or an oversized response', async () => {
  const slot = await detailSlot([a], series, 'one')
  vi.mocked(readSecure).mockResolvedValueOnce('broken')
  expect(await slot.read()).toBeUndefined()
  vi.mocked(writeSecure).mockRejectedValueOnce(Error('full'))
  await slot.save(series)
  await slot.save({ ...series, description: 'x'.repeat(2_000_000) })
  expect(await slot.read()).toBeUndefined()
  await slot.save(series)
  expect((await slot.read())?.fresh).toBe(true)
})

it('ignores a slow disk read after the user cleared the cache', async () => {
  const page = await detailSlot([a], series, 'one')
  await page.save(series)
  let resume!: () => void
  vi.mocked(readSecure).mockImplementationOnce(async key => {
    const saved = files.get(key) ?? null
    await new Promise<void>(resolve => { resume = resolve })
    return saved
  })
  const pending = page.read()
  await Promise.resolve()
  await clearDetailCache()
  resume()
  expect(await pending).toBeUndefined()
})

it('serializes overlapping saves in a shared file', async () => {
  const seeds = Array.from({ length: 24 }, (_, i) => ({ ...series, id: 'id' + i }))
  const slots = await Promise.all(seeds.map((m) => detailSlot([a], m, 'one')))
  await Promise.all(slots.map((slot, i) => slot.save(seeds[i])))
  for (const [i, slot] of slots.entries()) expect((await slot.read())?.detail.id).toBe('id' + i)
})

it('shares only pending file reads and isolates each caller from edits and subsequent writes', async () => {
  const slots = await Promise.all(Array.from({ length: 12 }, () => detailSlot([a], series, 'one')))
  await slots[0].save(series)
  vi.mocked(readSecure).mockClear()
  const results = await Promise.all(slots.map((slot) => slot.read()))
  expect(readSecure).toHaveBeenCalledTimes(1)
  results[0]!.detail.videos![0].title = 'Changed locally'
  expect(results[1]!.detail.videos![0].title).toBe('Pilot')
  await slots[1].save({ ...series, name: 'Updated' })
  expect((await slots[0].read())?.detail.name).toBe('Updated')
})

it('clears only detail pages, including pending saves, and rejects stale network responses', async () => {
  files.set('state', 'profiles')
  const slot = await detailSlot([a], series, 'one/fr')
  await slot.save(series)
  expect(await detailCacheSize()).toBeGreaterThan(0)
  const pending = slot.save({ ...series, name: 'Pending' })
  await clearDetailCache()
  await pending
  await slot.save(series)
  expect(await detailCacheSize()).toBe(0)
  expect(files.get('state')).toBe('profiles')
  const next = await detailSlot([a], series, 'one/fr')
  expect(await next.read()).toBeUndefined()
  await next.save(series)
  expect((await next.read())?.fresh).toBe(true)
})
