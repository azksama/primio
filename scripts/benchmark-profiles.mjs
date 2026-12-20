import { strict as assert } from 'node:assert'
import { withLocalClient } from './fixtures/benchmark.mjs'

await withLocalClient(async ({ url, newPage }) => {
  const { page, errors } = await newPage()

  await page.addInitScript(() => {
    const invoke = window.__TAURI_INTERNALS__.invoke
    const sample = (window.sample = { ready: '', requests: 0 })
    const settings = { reduceMotion: true, uiLanguage: 'en', episodeNotifications: true }
    const profiles = Array.from({ length: 4 }, (_, i) => ({
      id: i ? 'p' + i : 'main',
      name: 'Profile' + i,
      color: '#000000',
      avatar: '0' + (i + 1),
      settings,
      progress: [],
      library: Array.from({ length: 800 }, (_, j) => ({
        type: 'anime',
        id: 'm' + (i * 800 + j),
        name: 'Series ' + (i * 800 + j),
        poster: '/avatars/01.jpg',
      })),
    }))
    const state = {
      settings,
      library: profiles[0].library,
      progress: [],
      profiles,
      activeProfileId: 'main',
      addons: [{ url: 'https://qa.example/manifest.json', enabled: true }],
    }
    // Test realm only. Observe the actual release map, without exposing a
    // debug API in the application or retaining its previous values.
    const set = Map.prototype.set
    Map.prototype.set = function (key, value) {
      const result = set.call(this, key, value)
      if (value?.time && value?.meta?.id?.startsWith('m')) sample.cache = this
      return result
    }
    window.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
      if (command === 'secure_read' && args.key === 'state') return JSON.stringify(state)
      if (command === 'fetch_json') {
        const match = new URL(args.url).pathname.match(/\/meta\/anime\/m(\d+)\.json$/)
        if (match) {
          sample.requests++
          const n = Number(match[1])
          const meta = profiles[Math.floor(n / 800)].library[n % 800]
          return {
            meta: {
              ...meta,
              genres: ['Drama'],
              description: 'Series',
              videos: Array.from({ length: 20 }, (_, k) => ({
                id: meta.id + ':' + k,
                title: 'Episode ' + k,
                season: 1,
                episode: k + 1,
                released: '2032-01-01T00:00:00Z',
              })),
            },
          }
        }
      }
      if (command === 'notification_config') {
        const { scope, episodes, entries } = JSON.parse(args.data)
        if (episodes && entries.length === 1000) sample.ready = scope
      }
      return invoke(command, args)
    }
  })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  await page.goto(url)
  for (let i = 0; i < 4; i++) {
    if (i) {
      await page
        .getByRole('navigation')
        .getByRole('button', { name: 'Settings', exact: true })
        .click()
      await page.getByRole('button', { name: 'Change profile' }).click()
      await page.locator('.profile-card').nth(i).click()
    }
    await page.waitForFunction(
      (scope) => window.sample.ready === scope,
      i ? 'local:p' + i : 'local:main',
    )
    await page.waitForTimeout(600)
    await cdp.send('HeapProfiler.collectGarbage')
    const heapKiB = Math.round(
      (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize')
        .value / 1024,
    )
    const totals = await page.evaluate(() => ({
      cached: window.sample.cache?.size,
      requests: window.sample.requests,
    }))
    console.log(JSON.stringify({ profile: i + 1, ...totals, heapKiB }))
    assert.equal(totals.requests, (i + 1) * 800)
    if (process.argv.includes('--check'))
      assert.equal(totals.cached, Math.min(2000, totals.requests))
  }
  assert.deepEqual(errors, [])
})
