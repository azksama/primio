import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'

const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await prepareDiscoveryFixtures(page)
  await page.addInitScript(() => {
    const start = 1_800_000_000_000
    Date.now = () => start + Number(sessionStorage.offset || 0)
    const bridge = window.__TAURI_INTERNALS__
    const invoke = bridge.invoke
    const seed = {
      id: 'check-episode',
      type: 'series',
      name: 'Cache fixture',
      poster: '/avatars/01.jpg',
    }
    bridge.invoke = async (command, args = {}) => {
      if (args.key?.startsWith('detailCache_')) {
        // Only this test's synthetic records survive a WebView reload.
        if (command === 'secure_read') return sessionStorage.getItem(args.key)
        if (command === 'secure_write') {
          sessionStorage.setItem(args.key, args.value)
          sessionStorage.saved = String(Number(sessionStorage.saved || 0) + 1)
          return
        }
      }
      if (command === 'fetch_json') {
        const url = new URL(args.url)
        if (url.pathname.includes('/catalog/series/') && url.pathname.includes('search='))
          return { metas: [seed] }
        if (url.pathname.endsWith('/meta/series/check-episode.json')) {
          sessionStorage.calls = String(Number(sessionStorage.calls || 0) + 1)
          if (sessionStorage.offline) throw Error('provider offline')
          // Neither provider has genres. They supply complementary fields.
          return {
            meta:
              url.host === 'qa.example'
                ? { ...seed, description: 'Synopsis ' + sessionStorage.offset }
                : { ...seed, videos: [{ id: 'ep', title: 'The pilot', season: 1, episode: 1 }] },
          }
        }
      }
      return invoke(command, args)
    }
  })
  await page.goto(process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:1420')
  const ttl = 72 * 60 * 60 * 1000
  for (const [offset, offline, calls, saved, shown] of [
    [0, false, 2, 1, 0],
    [ttl - 1, false, 2, 1, 0],
    [ttl, true, 4, 1, 0],
    [ttl + 1, false, 6, 2, ttl + 1],
    [ttl + 2, false, 6, 2, ttl + 1],
  ]) {
    await page.evaluate(
      ({ offset, offline }) => {
        sessionStorage.offset = String(offset)
        sessionStorage.offline = offline ? '1' : ''
      },
      { offset, offline },
    )
    await page.reload()
    await expect(page.locator('.hero h1')).toContainText('QA')
    await page.keyboard.press('Control+k')
    await page.locator('.quick-search input').fill('Cache fixture')
    await page.locator('.quick-search button').filter({ hasText: 'Cache fixture' }).click()
    await expect(page.locator('.detail-copy .synopsis')).toContainText('Synopsis ' + shown)
    await expect(page.locator('.episode-entry').first()).toContainText('The pilot')
    await expect.poll(() => page.evaluate(() => Number(sessionStorage.calls))).toBe(calls)
    await expect.poll(() => page.evaluate(() => Number(sessionStorage.saved))).toBe(saved)
    await expect(page.locator('.metadata-status')).toHaveCount(0)
    if (offset === ttl + 2) {
      await page.locator('.detail-more').click()
      await page.locator('.detail-action').filter({ hasText:/Refresh details|Actualiser les informations/ }).click()
      await expect.poll(() => page.evaluate(() => Number(sessionStorage.calls))).toBe(calls + 2)
      await expect(page.locator('.detail-copy .synopsis')).toContainText('Synopsis ' + offset)
      await expect.poll(() => page.evaluate(() => Number(sessionStorage.saved))).toBe(saved + 1)
    }
    await page.locator('.detail-toolbar .back-button:visible, .nav-back:visible').click()
  }
  expect(errors).toEqual([])
  console.log(
    'PASS complementary providers, no optional-field warning, reload, exact TTL, failure and retry',
  )
} finally {
  await browser.close()
}
