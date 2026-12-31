import { afterEach, expect, it, vi } from 'vitest'
import { clearMetadataCache, metadata, mergeMetadata } from './addons'
import type { Addon, Meta } from './types'
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: vi.fn() }))
const meta = {
  id: 'tt1',
  type: 'series',
  name: 'Catalog title',
  poster: 'https://example.org/poster.jpg',
}
const addon = (name: string): Addon => ({
  url: `https://${name}.example/manifest.json`,
  enabled: true,
  manifest: { id: name, name, version: '1', types: ['series'], resources: ['meta'] },
})
afterEach(() => {
  vi.unstubAllGlobals()
  clearMetadataCache()
})
it('isolates progressive updates and stops after the first complete batch', async () => {
  const fetch = vi.fn(async () =>
    Response.json({
      meta: {
        ...meta,
        description: 'Full',
        genres: ['Drama'],
        cast: ['Actor'],
        director: ['Director'],
        videos: [{ id: 'v', title: 'Original' }],
      },
    }),
  )
  vi.stubGlobal('fetch', fetch)
  const onUpdate = vi.fn((entry: Meta) => {
    entry.name = 'Edited'
  })
  const result = await metadata(['one', 'two', 'three', 'four', 'five'].map(addon), meta, {
    onUpdate,
  })
  expect(fetch).toHaveBeenCalledTimes(4)
  expect(onUpdate).toHaveBeenCalledTimes(4)
  expect(result.name).toBe(meta.name)
  expect(result.videos?.[0].title).toBe('Original')
})
it('fills an incomplete high-priority response from the next addon without erasing artwork', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify({
            meta: url.includes('first')
              ? { ...meta, name: 'Preferred title', poster: '', description: 'Synopsis' }
              : {
                  ...meta,
                  name: 'Secondary title',
                  genres: ['Drama'],
                  cast: ['Actor'],
                  director: ['Director'],
                  videos: [{ id: 'e1', title: 'Episode' }],
                },
          }),
        ),
    ),
  )
  const result = await metadata([addon('first'), addon('second')], meta)
  expect(result.name).toBe('Preferred title')
  expect(result.poster).toBe(meta.poster)
  expect(result.cast).toEqual(['Actor'])
  expect(result.videos).toHaveLength(1)
  expect(result.metadataStatus).toBe('loaded')
})
it('coalesces concurrent lookups and reuses a successful response', async () => {
  const fetch = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          meta: {
            ...meta,
            description: 'Synopsis',
            genres: ['Drama'],
            videos: [{ id: 'e1', title: 'Episode' }],
          },
        }),
      ),
  )
  vi.stubGlobal('fetch', fetch)
  await Promise.all([metadata([addon('first')], meta), metadata([addon('first')], meta)])
  await metadata([addon('first')], meta)
  expect(fetch).toHaveBeenCalledTimes(1)
})
it.each([1, 4, 12])(
  'shares in-flight responses from %i addons while keeping origin evidence separate',
  async (count) => {
    const providers = Array.from({ length: count }, (_, i) => addon('provider-' + i))
    const fetch = vi.fn(async (url: string) =>
      Response.json({ meta: { ...meta, description: new URL(url).hostname } }),
    )
    vi.stubGlobal('fetch', fetch)
    const library = { ...meta, country: 'Japan', genres: ['Animation'] }
    const verify = () => metadata(providers, library, { verifyOrigin: true, lane: 'prefetch' })
    const [evidence, detail] = await Promise.all([verify(), metadata(providers, library)])
    expect(detail).toMatchObject({ description: 'provider-0.example', country: 'Japan' })
    expect(evidence.description).toBe('provider-0.example')
    expect(evidence.country).toBeUndefined()
    expect(evidence.genres).toEqual([])
    expect((await verify()).country).toBeUndefined()
    expect((await metadata(providers, library)).country).toBe('Japan')
    expect(fetch).toHaveBeenCalledTimes(count)
  },
)
it('keeps independent stopping criteria when a library title already supplies credits', async () => {
  const providers = ['one', 'two', 'three', 'four', 'five'].map(addon)
  const fetch = vi.fn(async (url: string) =>
    Response.json({
      meta: {
        ...meta,
        description: 'Title',
        genres: ['Drama'],
        videos: [{ id: 'v', title: 'Episode' }],
        ...(url.includes('five.') ? { country: 'US' } : {}),
      },
    }),
  )
  vi.stubGlobal('fetch', fetch)
  const [detail, evidence] = await Promise.all([
    metadata(providers, { ...meta, cast: ['Actor'], director: ['Director'] }),
    metadata(providers, meta, { verifyOrigin: true }),
  ])
  expect(detail.country).toBeUndefined()
  expect(evidence.country).toBe('US')
  expect(fetch).toHaveBeenCalledTimes(5)
})
it('replays a partial prefetch on demand and keeps it separate from the final result', async () => {
  const providers = ['first', 'second'].map(addon)
  let release!: () => void
  const pause = new Promise<void>((resolve) => { release = resolve })
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('second.')) await pause
    return Response.json({ meta: { ...meta, description: new URL(url).hostname } })
  })
  const background = metadata(providers, meta, { lane: 'prefetch' })
  const updates: string[] = []
  // Let the first response settle while the second one is still blocked.
  await new Promise((resolve) => setTimeout(resolve, 0))
  const foreground = metadata(providers, meta, {
    onUpdate(item) {
      updates.push(item.description!)
      item.description = 'Edited'
    },
  })
  const initial = updates.slice()
  release()
  const [first, second] = await Promise.all([background, foreground])
  expect(initial).toEqual(['first.example'])
  expect(updates).toHaveLength(2)
  expect(first.description).toBe('first.example')
  expect(second.description).toBe('first.example')
})
it('does not cache a network failure and retries explicitly', async () => {
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValue(
      new Response(JSON.stringify({ meta: { ...meta, description: 'Recovered' } })),
    )
  vi.stubGlobal('fetch', fetch)
  expect((await metadata([addon('first')], meta)).metadataStatus).toBe('unavailable')
  expect((await metadata([addon('first')], meta, { refresh: true })).description).toBe('Recovered')
  expect(fetch).toHaveBeenCalledTimes(2)
})
it('fills episodes by id and keeps higher-priority non-empty descriptions', () => {
  const result = mergeMetadata(
    { ...meta, description: 'Original', videos: [{ id: 'e1', title: '', episode: 1 }] },
    {
      ...meta,
      description: 'Other',
      videos: [
        { id: 'e1', title: 'Episode', thumbnail: 'image' },
        { id: 'e2', title: 'Second', episode: 2 },
      ],
    },
  )
  expect(result.description).toBe('Original')
  expect(result.videos?.[0].title).toBe('Episode')
  expect(result.videos).toHaveLength(2)
})
it('ignores malformed scalar fields and completes them from a healthy addon', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify({
            meta: url.includes('first')
              ? { ...meta, description: { text: 'invalid' }, genres: 'Drama', cast: [null, 2] }
              : {
                  ...meta,
                  description: 'Healthy synopsis',
                  genres: ['Drama'],
                  videos: [{ id: 'e1', title: 'Episode' }],
                },
          }),
        ),
    ),
  )
  const result = await metadata([addon('first'), addon('second')], meta)
  expect(result.description).toBe('Healthy synopsis')
  expect(result.genres).toEqual(['Drama'])
  expect(result.cast).toEqual([])
  expect(result.metadataStatus).toBe('loaded')
})
it('retries against a changed addon configuration rather than reusing the old cache', async () => {
  const fetch = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          meta: {
            ...meta,
            description: 'Synopsis',
            genres: ['Drama'],
            videos: [{ id: 'e1', title: 'Episode' }],
          },
        }),
      ),
  )
  vi.stubGlobal('fetch', fetch)
  await metadata([addon('first')], meta)
  await metadata([addon('second')], meta)
  expect(fetch).toHaveBeenCalledTimes(2)
})
