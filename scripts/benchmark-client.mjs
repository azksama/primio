import { resolve } from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'

const root = resolve('apps/client')
const require = createRequire(resolve(root, 'package.json'))
const { createServer } = await import(pathToFileURL(require.resolve('vite')))
const server = await createServer({
  root,
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, watch: null },
})
const load = (name) => server.ssrLoadModule('/src/' + name)
async function bench(label, fn, n = 100) {
  let signature
  for (let i = 0; i < 8; i++) signature = JSON.stringify(await fn())
  const times = []
  const cpu = process.cpuUsage()
  let result
  for (let i = 0; i < n; i++) {
    const start = performance.now()
    result = await fn()
    times.push(performance.now() - start)
  }
  const { user, system } = process.cpuUsage(cpu)
  assert.equal(JSON.stringify(result), signature)
  times.sort((a, b) => a - b)
  const ms = (p) => +times[Math.ceil(p * n) - 1].toFixed(3)
  console.log(
    JSON.stringify({
      label,
      n,
      p50: ms(0.5),
      p95: ms(0.95),
      p99: ms(0.99),
      cpuMsPerCall: +((user + system) / 1000 / n).toFixed(3),
      output: createHash('sha256').update(signature).digest('hex').slice(0, 16),
    }),
  )
}

try {
  const { sortCollection, collectionMembers } = await load('collection-rules.ts')
  const { sortCatalog } = await load('catalog-sort.ts')
  const { defaults } = await load('preferences.ts')
  const { collectionKey } = await load('library-key.ts')
  const { featuredSelection } = await load('featured.ts')
  const { metadata, clearMetadataCache } = await load('addons.ts')
  const library = Array.from({ length: 2000 }, (_, i) => ({
    type: i % 3 ? 'movie' : 'series',
    id: 'm' + i,
    name: 'Été ' + ((i * 197) % 2000),
    genres: [i % 5 ? 'Drama' : 'Comedy'],
    releaseInfo: String(1990 + (i % 30)),
  }))
  const progress = library.slice(0, 500).map((m, i) => ({
    ...m,
    videoId: m.id,
    watched: i % 4 === 1,
    position: 100,
    duration: 200,
    updatedAt: i,
  }))
  const collection = { items: library.map(collectionKey).reverse() }
  const metas = library
    .filter((m) => m.type === 'series')
    .map((m) => ({
      ...m,
      videos: [{ id: m.id, episode: 1 }],
    }))
  const titles = Array.from({ length: 400 }, (_, i) => ({
    ...library[i],
    id: i % 7 === 0 ? library[i].id : 'x' + i,
  }))
  const asc = (key) => ({ key, direction: 'asc' })
  for (const order of [['manual'], ['name'], ['status', 'year', 'name']]) {
    await bench('library ' + order.join('/'), () =>
      sortCollection(library, order.map(asc), library, metas, progress, defaults),
    )
  }
  await bench('members', () => collectionMembers(collection, library, metas, progress, defaults))
  await bench('catalog name', () => sortCatalog(library, asc('name')))
  await bench('featured', () => featuredSelection(titles, library))

  const original = globalThis.fetch
  try {
    const addons = Array.from({ length: 4 }, (_, i) => ({
      url: 'https://provider' + i + '.example/manifest.json',
      enabled: true,
      manifest: { version: '1', types: ['series'], resources: ['meta'] },
    }))
    const body = JSON.stringify({
      meta: {
        ...library[0],
        description: 'Series',
        cast: ['Actor'],
        director: ['Director'],
        videos: Array.from({ length: 200 }, (_, i) => ({
          id: 'v' + i,
          title: 'Episode ' + i,
          season: 1,
          episode: i + 1,
          released: '2025-01-01T12:00:00Z',
        })),
      },
    })
    globalThis.fetch = async () => ({ ok: true, text: async () => body })
    await bench('metadata 4 x 200', () => {
      clearMetadataCache()
      return metadata(addons, library[0])
    })
    await bench('metadata progressive', () => {
      clearMetadataCache()
      const updates = []
      return metadata(addons, library[0], { onUpdate: (m) => updates.push(m.videos.length) }).then(
        (m) => [m, updates],
      )
    })
  } finally {
    globalThis.fetch = original
  }
} finally {
  await server.close()
}
