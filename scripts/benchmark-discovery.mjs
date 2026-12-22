import { strict as assert } from 'node:assert'
import { withLocalClient } from './fixtures/benchmark.mjs'

// A slow secondary catalog, 24 anime previews with no country, four details at a time.
// The clock starts on navigation. No account, external requests or stored credentials.
const check = process.argv.includes('--check')
await withLocalClient(async ({ url, newPage, version }) => {
  for (const width of [390, 1440]) {
    const samples = []
    for (let n = 0; n < 3; n++) {
      const { page, errors } = await newPage({
        viewport: { width, height: 844 },
        userAgent: width < 500 ? 'Mozilla/5.0 (Android 14) Mobile' : undefined,
      })
      await page.addInitScript(() => {
        const invoke = window.__TAURI_INTERNALS__.invoke
        const title = (id, type, country) => ({
          id,
          type,
          country,
          name: type + ' ' + id,
          genres: type === 'anime' ? ['Animation', 'Drama'] : ['Drama'],
          poster: '/avatars/01.jpg',
          background: '/brand/orbit.webp',
          releaseInfo: '2025',
          imdbRating: '8.1',
        })
        window.stats = { details: 0, pages: 0 }
        window.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
          if (command === 'secure_read' && args.key === 'state') {
            const state = JSON.parse(await invoke(command, args))
            for (const item of [state, ...state.profiles]) {
              item.progress = []
              item.settings.homeRows = [{ id: 'anime', hidden: false, banner: false }]
            }
            return JSON.stringify(state)
          }
          if (command !== 'fetch_json') return invoke(command, args)
          const u = new URL(args.url)
          if (u.pathname.endsWith('manifest.json')) {
            const data = structuredClone(await invoke(command, args))
            if (u.hostname === 'qa.example')
              data.catalogs.forEach((c) => c.extra.push({ name: 'skip' }))
            return data
          }
          const [, kind, type, id] = u.pathname.split('/')
          if (kind === 'catalog') {
            const offset = Number(u.pathname.match(/skip=(\d+)/)?.[1] || 0)
            if (offset) window.stats.pages++
            if (type !== 'movie') await new Promise((done) => setTimeout(done, 150))
            return {
              metas: Array.from({ length: type === 'movie' ? 100 : 24 }, (_, i) =>
                title(type + (offset + i), type),
              ),
            }
          }
          if (kind === 'meta' && type === 'anime' && !id.startsWith('qa')) {
            window.stats.details++
            await new Promise((done) => setTimeout(done, 120))
            return { meta: title(id.split('.')[0], type, 'JP') }
          }
          return invoke(command, args)
        }
      })
      page.setDefaultTimeout(7500)
      await page.goto(url)
      await page.waitForTimeout(300)
      // Scroll away and return. This also covers coalesced visibility changes on startup.
      for (const top of [1e6, 0]) {
        await page.evaluate((y) => {
          ;(document.querySelector('.desktop .page-slide') ?? document.scrollingElement).scrollTop =
            y
        }, top)
        await page.waitForTimeout(70)
      }
      const shelf = page
        .locator('.shelf')
        .filter({ has: page.locator('h2', { hasText: 'Anime' }) })
        .first()
      await shelf.locator('.poster').first().waitFor({ state: 'attached' })
      const first = Math.round(await page.evaluate(() => performance.now()))
      await shelf.locator('.poster').nth(11).waitFor({ state: 'attached' })
      const full = Math.round(await page.evaluate(() => performance.now()))
      const details = await page.evaluate(() => window.stats.details)
      samples.push({ first, full, details })
      if (check && !n) {
        assert.equal(await page.locator('.hero-dot').count(), 6)
        await page.locator('.bottom-nav button').nth(1).click()
        await page.locator('.browse-tools .type-chips button').nth(1).click()
        const feed = page.locator('main:visible .poster-grid').last()
        await feed.locator('.poster').first().waitFor()
        await page.waitForTimeout(380)
        const firstTitle = await feed.locator('.poster').first().getAttribute('aria-label')
        await page.locator('.bottom-nav button').first().click()
        await page.locator('.bottom-nav button').nth(1).click()
        assert.equal(await feed.locator('.poster').first().getAttribute('aria-label'), firstTitle)
        await page.waitForTimeout(300)
        await page.evaluate(() => {
          const el = document.querySelector('.desktop .page-slide') ?? document.scrollingElement
          el.scrollTop = el.scrollHeight
        })
        await page.waitForFunction(() => window.stats.pages > 0)
        await page.waitForTimeout(800)
        assert.equal(await page.evaluate(() => window.stats.pages), 1)
        const firstAdded = feed.locator('[aria-label="movie movie100"]')
        const top = await firstAdded.evaluate((el) => el.getBoundingClientRect().top)
        assert.ok(top >= 0 && top < 220, 'First new row at ' + top)
      }
      assert.deepEqual(errors, [])
      await page.close()
    }
    const median = (key) => samples.map((r) => r[key]).sort((a, b) => a - b)[1]
    console.log(
      JSON.stringify({ version, width, samples, first: median('first'), full: median('full') }),
    )
    if (check) assert.ok(median('details') <= 32)
  }
})
