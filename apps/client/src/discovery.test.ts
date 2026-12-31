import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearMetadataCache } from './addons'
import {
  affinity,
  durationMinutes,
  discoveryPool,
  discoveryTargets,
  enrichDiscovery,
  fuzzyScore,
  matchesDiscovery,
  parseDiscoveryQuery,
} from './discovery'
import { createPin, hashPin } from './profile-pin'
import type { Addon } from './types'
afterEach(() => {
  clearMetadataCache()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const movie = {
  id: 'm',
  type: 'movie',
  name: 'Test',
  releaseInfo: '1995',
  runtime: '1h 45min',
  imdbRating: '8.2',
  country: 'Japan',
  genres: ['Sci-Fi'],
  cast: ['Actor'],
  director: ['Director'],
}
describe('discovery', () => {
  const provider: Addon = {
    url: 'https://search.invalid/manifest.json',
    enabled: true,
    manifest: {
      id: 'search', name: 'Search', version: '1', types: ['movie'], resources: ['catalog'],
      catalogs: ['preferred', 'first', 'second', 'third'].map((id) => ({
        type: 'movie', id, extra: [{ name: 'search' }],
      })),
    },
  }
  it('paints the first hit immediately, batches bursts, and preserves final manifest order', async () => {
    vi.useFakeTimers()
    let finish!: () => void
    const pause = new Promise<void>((resolve) => { finish = resolve })
    const fetch = vi.fn(async (url: string) => {
      const id = new URL(url).pathname.split('/')[3]
      if (id === 'preferred') await pause
      return Response.json({ metas: [{ ...movie, id }] })
    })
    vi.stubGlobal('fetch', fetch)
    const previews: string[][] = []
    const search = discoveryPool([provider], 'term', [], 'movie', 'all', true, (items) =>
      previews.push(items.map((item) => item.id)),
    )
    await vi.advanceTimersByTimeAsync(0)
    const first = previews.slice()
    await vi.advanceTimersByTimeAsync(100)
    const partial = previews.slice()
    finish()
    const results = await search
    await vi.advanceTimersByTimeAsync(200)
    expect(first).toEqual([['first']])
    expect(partial).toEqual([['first'], ['first', 'second', 'third']])
    expect(previews).toEqual(partial)
    expect(results.map((m) => m.id)).toEqual(['preferred', 'first', 'second', 'third'])
    expect(fetch).toHaveBeenCalledTimes(4)
  })
  it('distinguishes cancellation from a provider outage and never publishes an aborted result', async () => {
    const request = new AbortController()
    const preview = vi.fn(() => request.abort())
    const complete = vi.fn()
    vi.stubGlobal('fetch', async () => Response.json({ metas: [movie] }))
    await expect(discoveryPool(
      [provider], 'term', [], 'movie', 'all', true, preview, complete, request.signal,
    )).rejects.toMatchObject({ name: 'AbortError' })
    expect(preview).toHaveBeenCalledTimes(1)
    expect(complete).not.toHaveBeenCalled()
    vi.stubGlobal('fetch', async () => { throw Error('Offline') })
    await expect(discoveryPool([provider], 'retry', [], 'movie', 'all', true))
      .rejects.toThrow('Catalog providers unavailable')
  })
  it('keeps the original items when enrichment stops early and drops cancelled previews', async () => {
    const pool = Array.from({ length: 10 }, (_, i) => ({ ...movie, id: String(i) }))
    const update = vi.fn()
    expect(await enrichDiscovery([], pool, 8, () => false)).toEqual(pool)
    const result = await enrichDiscovery([], pool, 8, () => true, false, AbortSignal.abort(), update)
    expect(result).toEqual(pool)
    expect(update).not.toHaveBeenCalled()
  })
  it('searches all categories when the visible category is all, including addon-only anime', async () => {
    const types = ['movie', 'series', 'anime']
    const addon: Addon = {
      url: 'https://discovery.invalid/manifest.json', enabled: true,
      manifest: { id: 'discovery', name: 'Discovery', version: '1', types, resources: ['catalog'],
        catalogs: types.map(type => ({ type, id: type, extra: [{ name: 'search' }] })) },
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const type = new URL(url).pathname.split('/')[2]
      return new Response(JSON.stringify({ metas: [{ id: type + '-result', type, name: 'Result ' + type }] }))
    }))
    const result = await discoveryPool([addon], 'result', [], 'all')
    expect(result.map(meta => meta.type)).toEqual(types)
    expect(result.find(meta => meta.type === 'anime')).toMatchObject({ id: 'anime-result', category: 'anime' })
  })
  it('queries each installed provider, maps genre aliases and keeps explicit selections isolated', async () => {
    const source = (id: string, count: number, genre?: string): Addon => ({
      url: 'https://' + id + '.invalid/manifest.json', enabled: true,
      manifest: { id, name: id, version: '1', types: ['movie'], resources: ['catalog'],
        catalogs: Array.from({length: count}, (_,i) => ({
          type:'movie', id: 'list'+i,
          extra:[{name:'search'}, ...genre ? [{name:'genre', options:[genre], isRequired:true}] : []],
        })) },
    })
    const addons = [source('cinemeta',3,'Comedy'), source('second',1,'Comédie'),source('local',1),
      {...source('disabled',1),enabled:false},source('drama',1,'Drama')]
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(decodeURIComponent(url))
      const id = new URL(url).hostname
      return new Response(JSON.stringify({ metas: [{ type:'movie', name:'Film', id, genres:['Comedy'] }] }))
    }))
    const results = await discoveryPool(addons,'film',[],'movie','all',true,undefined,undefined,undefined,'search','Comedy')
    expect(results.map(m=>m.id)).toEqual(['cinemeta.invalid','second.invalid','local.invalid'])
    expect(calls.some(u=>u.includes('second.invalid') && u.includes('genre=Comédie'))).toBe(true)
    expect(calls.find(u=>u.includes('local.invalid'))).not.toContain('genre=')
    expect(calls).toHaveLength(5)
    expect(discoveryTargets(addons,['movie'],'all','','Comedy',true).map(t=>t.addon.manifest.id))
      .toEqual(['cinemeta','cinemeta','second','local'])
    expect(discoveryTargets(addons,['movie'],addons[1].url+'|movie|list0','','Comedy',true))
      .toMatchObject([{genre:'Comédie',addon:addons[1]}])
    expect(discoveryTargets(addons,['movie'],'all','','',true)).toMatchObject([{addon:addons[2]}])
  })
  it('can filter additional genres on cards without sending unsupported or missing required arguments', () => {
    const source = (isRequired: boolean): Addon => ({
      url: 'https://genres.invalid/manifest.json', enabled:true,
      manifest:{id:'genres',name:'Genres',version:'1',types:['movie'],resources:['catalog'],catalogs:[
        {type:'movie',id:'list',extra:[{name:'genre',options:['Adventure'],isRequired}]},
      ]},
    })
    expect(discoveryTargets([source(false)],['movie'],'all','','Science Fiction',true))
      .toMatchObject([{localGenre:'Science Fiction'}])
    expect(discoveryTargets([source(false)],['movie'],'all','','Adventure',true))
      .toMatchObject([{genre:'Adventure'}])
    expect(discoveryTargets([source(true)],['movie'],'all','','Science Fiction',true)).toEqual([])
  })
  it('combines natural Japanese 90s SF criteria', () => {
    const parsed = parseDiscoveryQuery('films de SF japonais des années 90')
    expect(parsed.filters).toEqual({
      type: 'movie',
      genre: 'Science Fiction',
      country: 'JP',
      from: 1990,
      to: 1999,
    })
    expect(parsed.query).toBe('')
    expect(matchesDiscovery(movie, parsed.filters)).toBe(true)
  })
  it('strictly excludes missing constrained metadata', () => {
    expect(matchesDiscovery({ ...movie, runtime: undefined }, { minutes: 120 })).toBe(false)
    expect(matchesDiscovery({ ...movie, imdbRating: undefined }, { rating: 7.5 })).toBe(false)
    expect(matchesDiscovery({ ...movie, country: undefined }, { country: 'JP' })).toBe(false)
  })
  it('under 2 hours excludes a 120 minute film', () => {
    const p = parseDiscoveryQuery('thriller de moins de 2 heures')
    expect(p.filters).toEqual({ genre: 'Thriller', minutes: 119 })
    expect(p.query).toBe('')
    expect(matchesDiscovery({ ...movie, genres: ['Thriller'], runtime: '120' }, p.filters)).toBe(
      false,
    )
  })
  it('extracts similarity target and category', () =>
    expect(parseDiscoveryQuery('anime similaire à Cyberpunk Edgerunners')).toEqual({
      query: 'cyberpunk edgerunners',
      similar: 'cyberpunk edgerunners',
      filters: { type: 'anime' },
    }))
  it('ranks prefixes before spelling corrections', () => {
    expect(fuzzyScore('One Punch Man', 'One')).toBeGreaterThan(fuzzyScore('One Punch Man', 'Panch'))
    expect(fuzzyScore('Interstellar', 'Interstelar')).toBeGreaterThan(0)
    expect(fuzzyScore('Dune', 'Dog')).toBe(0)
  })
  it('parses hour and minute runtime without inventing a missing value', () => {
    expect(durationMinutes('1h 45min')).toBe(105)
    expect(durationMinutes('95 min')).toBe(95)
    expect(durationMinutes('unknown')).toBeUndefined()
  })
  it('uses multiple seeds and actor/director affinity', () => {
    const seed = { ...movie, id: 's' }
    expect(affinity(movie, [seed, seed]).score).toBe(affinity(movie, [seed]).score * 2)
    expect(affinity(movie, [seed]).reasons).toContain('Même réalisateur')
    expect(affinity({ ...movie, genres: ['Comedy'] }, [], 'funnier').score).toBeGreaterThan(
      affinity(movie, [], 'funnier').score,
    )
  })
})
describe('profile PIN', () => {
  it('stores salted hashes and rejects a wrong code', async () => {
    const a = await createPin('123456')
    const b = await createPin('123456')
    expect(a.salt).not.toBe(b.salt)
    expect(a.hash).not.toContain('123456')
    expect(await hashPin('123456', a.salt)).toBe(a.hash)
    expect(await hashPin('654321', a.salt)).not.toBe(a.hash)
  })
  it('requires 4 to 8 digits', async () => {
    await expect(createPin('abc1')).rejects.toThrow()
    await expect(createPin('123')).rejects.toThrow()
  })
})
