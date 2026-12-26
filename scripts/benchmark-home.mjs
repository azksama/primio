import { strict as assert } from 'node:assert'
import { withLocalClient } from './fixtures/benchmark.mjs'

await withLocalClient(async ({ url, newPage, version }) => {
  const runs = []
  const count = Number(process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? 5)
  assert.ok(Number.isInteger(count) && count > 0)
  for (let n = 0; n < count; n++) {
    const { page, errors } = await newPage({ viewport: { width: 1440, height: 900 } })
    await page.addInitScript(() => {
      const library = Array.from({ length: 1000 }, (_, i) => ({
        type: i < 120 ? 'series' : 'movie',
        id: 'b' + i,
        name: 'Title ' + ((i * 197) % 1000),
        poster: '/avatars/01.jpg',
      }))
      const progress = library.slice(120, 420).map((m, i) => ({
        ...m,
        videoId: m.id,
        position: 100,
        duration: 200,
        updatedAt: 1700000000000 - i,
      }))
      const sample = (window.sample = {
        renders: 0,
        requests: 0,
        ready: 0,
        hero: 0,
        long: 0,
        frames: [],
        ticks: 0,
      })
      // App calls setLocale once per render. Count DOM writes, not timer callbacks.
      const observer = new MutationObserver((list) => {
        for (const r of list) {
          if (r.attributeName === 'lang') sample.renders++
          else if (r.target.matches?.('.clock-time')) sample.ticks++
        }
      })
      observer.observe(document, { subtree: true, attributeFilter: ['lang', 'style'] })
      new PerformanceObserver((list) => (sample.long += list.getEntries().length)).observe({
        type: 'longtask',
        buffered: true,
      })
      const tick = (t) => {
        if (!sample.hero && document.querySelectorAll('.hero .hero-dot[aria-pressed]').length === 6)
          sample.hero = t
        sample.frames.push(t)
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
      const invoke = window.__TAURI_INTERNALS__.invoke
      window.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
        if (command === 'fetch_json') {
          const match = new URL(args.url).pathname.match(/\/meta\/series\/b(\d+)\.json$/)
          if (match) {
            sample.requests++
            await new Promise((resolve) => setTimeout(resolve, 8))
            const meta = library[Number(match[1])]
            return {
              meta: {
                ...meta,
                genres: ['Drama'],
                description: 'Series',
                cast: ['Actor'],
                director: ['Director'],
                videos: Array.from({ length: 50 }, (_, i) => ({
                  id: meta.id + ':' + i,
                  title: 'Episode ' + i,
                  season: 1,
                  episode: i + 1,
                  released: '2025-01-01T00:00:00Z',
                })),
              },
            }
          }
        }
        if (
          command === 'notification_config' &&
          JSON.parse(args.data).episodes &&
          sample.requests >= 120 &&
          !sample.ready
        )
          sample.ready = performance.now()
        const value = await invoke(command, args)
        if (command !== 'secure_read' || args.key !== 'state') return value
        const state = JSON.parse(value)
        state.addons.length = 1
        state.profiles = [{ ...state.profiles[0], library, progress }]
        return JSON.stringify({ ...state, library, progress })
      }
    })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Performance.enable')
    const metrics = async () =>
      Object.fromEntries(
        (await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]),
      )
    await page.goto(url)
    await page.waitForFunction(() => window.sample.ready && window.sample.hero)
    await page.waitForTimeout(300)
    await cdp.send('HeapProfiler.collectGarbage')
    const start = await metrics()
    const before = await page.evaluate(() => structuredClone(window.sample))
    await page.waitForTimeout(3000)
    const end = await metrics()
    const after = await page.evaluate(() => structuredClone(window.sample))
    const { frames, ready, hero, requests } = before
    const gaps = frames.slice(1).map((t, i) => t - frames[i])
    assert.deepEqual(errors, [])
    assert.ok(after.ticks - before.ticks >= 15, 'Clock must still be advancing')
    assert.equal(requests, 120)
    if (process.argv.includes('--check')) assert.ok(after.renders - before.renders < 3)
    const data = {
      heroMs: Math.round(hero),
      calendarMs: Math.round(ready),
      requests,
      initialRenders: before.renders,
      initialLongTasks: before.long,
      initialGapsOver33ms: gaps.filter((dt) => dt > 33.4).length,
      initialTaskMs: Math.round(start.TaskDuration * 1000),
      heapKiB: Math.round(start.JSHeapUsedSize / 1024),
      idleTaskMs: +((end.TaskDuration - start.TaskDuration) * 1000).toFixed(2),
      idleScriptMs: +((end.ScriptDuration - start.ScriptDuration) * 1000).toFixed(2),
      idleRenders: after.renders - before.renders,
      clockUpdates: after.ticks - before.ticks,
    }
    await page.getByRole('navigation').getByRole('button', { name: 'My list', exact: true }).click()
    await page.getByRole('navigation').getByRole('button', { name: 'Releases', exact: true }).click()
    await page.locator('.calendar-grid.month-grid').waitFor()
    const days = await page.evaluate(async () => {
      const buttons = document.querySelectorAll('.calendar-grid.month-grid button')
      const delays = []
      for (let i = 0; i < 21; i++) {
        const target = buttons[(i + 2) % 21]
        if (target.getAttribute('aria-pressed') === 'true') continue
        await new Promise((resolve) => requestAnimationFrame(resolve))
        const start = performance.now()
        target.click()
        await Promise.resolve()
        if (target.getAttribute('aria-pressed') !== 'true') throw Error('Day not selected')
        delays.push(performance.now() - start)
      }
      return delays.sort((a, b) => a - b)
    })
    data.dayCommitMs = +days[Math.floor(days.length / 2)].toFixed(2)
    assert.deepEqual(errors, [])
    runs.push(data)
    console.log(JSON.stringify(data))
    await page.close()
  }
  const median = (key) =>
    runs.map((row) => row[key]).sort((a, b) => a - b)[Math.floor(runs.length / 2)]
  console.log(
    version,
    'median',
    JSON.stringify(Object.fromEntries(Object.keys(runs[0]).map((k) => [k, median(k)]))),
  )
})
