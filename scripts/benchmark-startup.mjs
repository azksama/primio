import { strict as assert } from 'node:assert'
import { withLocalClient } from './fixtures/benchmark.mjs'

// Fresh browser context then reload. Playwright interception disables the HTTP
// cache in both cases. This measures the bundled UI, not native shell startup.
await withLocalClient(async ({ url, newPage, version }) => {
  for (const width of [390, 1440]) {
    const samples = []
    for (let run = 0; run < 10; run++) {
      const { page, errors } = await newPage({
        viewport: { width, height: 844 },
        hasTouch: width < 500,
        ...(width < 500 ? { userAgent: 'Mozilla/5.0 (Linux; Android 16) Chrome/153.0 Mobile' } : {}),
      })
      await page.addInitScript(() => {
        const invoke = window.__TAURI_INTERNALS__.invoke
        const seen = new Set(), active = new Set()
        window.catalogCalls = { count: 0, concurrent: 0, unique: 0 }
        window.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
          if (command !== 'fetch_json' || !args.url.includes('/catalog/')) return invoke(command, args)
          window.catalogCalls.count++
          if (active.has(args.url)) window.catalogCalls.concurrent++
          active.add(args.url)
          seen.add(args.url)
          window.catalogCalls.unique = seen.size
          try {
            await new Promise(resolve => setTimeout(resolve, 50))
            return await invoke(command, args)
          } finally {
            active.delete(args.url)
          }
        }
        const observer = new MutationObserver(() => {
          if (!document.querySelector('.continue-card')) return
          observer.disconnect()
          requestAnimationFrame(() => { window.cardMs = performance.now() })
        })
        observer.observe(document, { subtree: true, childList: true })
      })
      for (const reload of [false, true]) {
        if (reload) await page.reload()
        else await page.goto(url)
        await page.waitForFunction(() => window.cardMs, undefined, { timeout: 5000 })
        await page.waitForTimeout(300)
        samples.push(await page.evaluate(reload => {
          const js = performance.getEntriesByType('resource').filter(
            entry => new URL(entry.name).pathname.endsWith('.js'),
          )
          return {
            reload,
            cardMs: Math.round(window.cardMs), ...window.catalogCalls,
            scripts: js.length,
            bytes: js.reduce((sum, entry) => sum + entry.decodedBodySize, 0),
          }
        }, reload))
      }
      assert.deepEqual(errors, [])
      await page.close()
    }
    for (const reload of [false, true]) {
      const rows = samples.filter(row => row.reload === reload)
      const values = key => rows.map(row => row[key]).sort((a, b) => a - b)
      const median = key => (values(key)[4] + values(key)[5]) / 2
      console.log(JSON.stringify({
        version, width, reload, n: rows.length, cardMs: values('cardMs'),
        p50: median('cardMs'), max: values('cardMs').at(-1),
        scripts: median('scripts'), bytes: median('bytes'),
        calls: median('count'), concurrent: median('concurrent'), unique: median('unique'),
      }))
    }
  }
})
