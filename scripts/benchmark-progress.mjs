// Vite loads the actual client code without starting a server or a video.
import { strict as assert } from 'node:assert'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve('apps/client')
const require = createRequire(resolve(root, 'package.json'))
const { createServer } = await import(pathToFileURL(require.resolve('vite')))
const server = await createServer({
  root,
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, watch: null },
})

try {
  const { recordProgress } = await server.ssrLoadModule('/src/progress.ts')
  const history = Array.from({ length: 500 }, (_, i) => ({
    type: 'movie', name: 'Film ' + i, videoId: 'film' + i, id: 'film' + i,
    position: 60, duration: 300, updatedAt: 500 - i,
  }))
  for (const [size, occupied, n] of [[100, 0, 40], [500, 500, 15], [2400, 0, 7]]) {
    const videos = Array.from({ length: size }, (_, i) => ({
      id: 'episode' + i, title: 'Title ' + i, season: 1 + Math.floor(i / 40), episode: 1 + i % 40,
    }))
    const meta = { type: 'series', id: 'show', name: 'Series', videos }
    const items = history.slice(0, occupied)
    const run = () => recordProgress(items, meta, videos.at(-1).id, 301, 600, 1000)
    run()
    const times = []
    const cpu = process.cpuUsage()
    let result
    for (let i = 0; i < n; i++) {
      const start = performance.now()
      result = run()
      times.push(performance.now() - start)
    }
    const { user, system } = process.cpuUsage(cpu)
    times.sort((a, b) => a - b)
    const ms = (p) => +times[Math.ceil(p * n) - 1].toFixed(3)
    const inferred = result.filter(p => p.watched === true).length
    console.log(JSON.stringify({
      size, occupied, n, p50: ms(0.5), p95: ms(0.95), max: ms(1),
      cpuMsPerCall: +((user + system) / 1000 / n).toFixed(3),
      inferred, total: result.length, current: result[0]?.videoId,
    }))
    assert.equal(result.length, Math.min(500, occupied + size))
    assert.equal(result[0].videoId, videos.at(-1).id)
    assert.equal(items.length, occupied)
    if (process.argv.includes('--check')) assert.equal(inferred, Math.min(499, size - 1))
  }
} finally {
  await server.close()
}
