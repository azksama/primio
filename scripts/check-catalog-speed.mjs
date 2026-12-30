import assert from 'node:assert/strict'
import { withLocalClient } from './fixtures/benchmark.mjs'

// Keep network timings and payloads identical when replaying an older build.
const baseline = process.argv.includes('--baseline')
await withLocalClient(async ({ url, newPage, version }) => {
  const samples = []
  for (let i = 0; i < 3; i++) {
    const { page, errors } = await newPage(
      {
        viewport: { width: 1024, height: 768 },
        hasTouch: true,
        userAgent: 'Mozilla/5.0 (Android 16)',
      },
      { language: 'fr', opening: { tablet: true, reduced: true } },
    )
    page.setDefaultTimeout(12000)
    await page.addInitScript(() => {
      const bridge = window.__TAURI_INTERNALS__
      const invoke = bridge.invoke
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
      window.calls = { catalogs: 0, lookups: 0 }
      bridge.invoke = async (command, args = {}) => {
        if (command === 'secure_read' && args.key === 'state') {
          const s = JSON.parse(await invoke(command, args))
          s.addons = s.addons.slice(0, 1)
          for (const p of [s, ...s.profiles]) {
            p.library = []
            p.progress = []
            p.settings.homeRows = [{ id: 'lumio', hidden: false, banner: false }]
          }
          return JSON.stringify(s)
        }
        if (command !== 'fetch_json') return invoke(command, args)
        const path = new URL(args.url).pathname
        if (path.endsWith('manifest.json')) {
          const data = await invoke(command, args)
          return {
            ...data,
            id: 'tv.lumio',
            name: 'Lumio',
            catalogs: [
              { type: 'movie', id: 'first', name: 'Rapide' },
              { type: 'movie', id: 'fast', name: 'Sélection', showInHome: false },
              { type: 'series', id: 'slow', name: 'Sélection', showInHome: false },
            ],
          }
        }
        if (path.includes('/catalog/')) {
          window.calls.catalogs++
          const type = path.split('/')[2]
          await wait(type === 'series' ? 1000 : 90)
          return {
            metas: Array.from({ length: 10 }, (_, n) => ({
              type,
              id: type + n,
              name: type + ' ' + n,
              releaseInfo: '2021',
              poster: '/avatars/02.jpg',
              genres: ['Animation'],
            })),
          }
        }
        if (path.includes('/meta/')) {
          window.calls.lookups++
          await wait(85)
          return { meta: { country: 'Japan', description: 'Synopsis', genres: ['Animation'] } }
        }
        return invoke(command, args)
      }
    })
    await page.goto(url)
    const shelf = page.locator('section.lumio')
    // Record the frame where a card is laid out. Locator polling backs off
    // on a page transition and can add hundreds of ms to a short read.
    const firstFrame = async (selector, fromClick = false) => {
      const shown = await page.waitForFunction(
        ({ selector, fromClick }) => {
          if ([...document.querySelectorAll(selector)].some((el) => el.getClientRects().length))
            return performance.now() - (fromClick ? window.t0 : 0)
        },
        { selector, fromClick },
      )
      return Math.round(await shown.jsonValue())
    }
    const home = await firstFrame('main:not([hidden]) .poster')
    const tile = shelf.getByRole('button', { name: 'Sélection', exact: true })
    const collection = page.locator(baseline ? 'dialog.lumio-dialog' : 'main.lumio-page:visible')
    async function category() {
      await tile.scrollIntoViewIfNeeded()
      await tile.evaluate((el) => {
        window.t0 = performance.now()
        el.click()
      })
      const elapsed = await firstFrame(
        baseline ? 'dialog.lumio-dialog .poster' : 'main.lumio-page:not([hidden]) .poster',
        true,
      )
      await collection.locator('.poster-grid[aria-busy=false]').waitFor()
      assert.equal(await collection.locator('.poster').count(), 20)
      await page.keyboard.press('Escape')
      await collection.waitFor({ state: 'hidden' })
      return Math.round(elapsed)
    }
    const cold = await category()
    const warm = await category()
    const requests = await page.evaluate(() => window.calls)
    samples.push({ home: Math.round(home), cold, warm, ...requests })
    assert.deepEqual(errors, [])
    await page.close()
  }
  const median = (key) => samples.map((s) => s[key]).sort((a, b) => a - b)[1]
  console.log(
    JSON.stringify({
      version,
      samples,
      medianMs: {
        home: median('home'),
        category: median('cold'),
        reopen: median('warm'),
      },
    }),
  )
  if (!baseline) {
    assert.ok(median('cold') < 600, 'The first catalog should render before the slow one')
    assert.ok(median('warm') < 500, 'Reopening should reuse recent pages')
  }
})
