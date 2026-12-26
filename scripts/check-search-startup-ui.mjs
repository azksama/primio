import { createRequire } from 'node:module'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'

const require = createRequire(new URL('../apps/client/package.json', import.meta.url))
const { chromium, expect } = require('@playwright/test')
const browser = await chromium.launch({ headless: true })
try {
  for (const slow of ['manifest', 'catalog']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await prepareDiscoveryFixtures(page)
    await page.addInitScript(slow => {
      const original = window.__TAURI_INTERNALS__.invoke
      let release
      const blocker = new Promise(resolve => { release = resolve })
      const restore = new Promise(resolve => { window.__finishRestore = resolve })
      window.__releaseSlow = release
      window.__searches = []
      window.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
        if (slow === 'manifest' && command === 'secure_read' && args.key === 'session') await restore
        if (command === 'fetch_json') {
          const url = new URL(args.url)
          if (slow === 'manifest' && url.hostname === 'qb.example' && url.pathname.endsWith('/manifest.json'))
            await blocker
          if (url.pathname.includes('/catalog/') && url.pathname.includes('search=')) {
            const query = decodeURIComponent(url.pathname.split('search=')[1].split('.json')[0])
            window.__searches.push(query)
            if (slow === 'catalog' && (url.hostname === 'qb.example' || !url.pathname.includes('/series/')))
              await blocker
            if (query === 'Old') await blocker
            if (query === 'Offline') throw Error('unavailable')
            return { metas: url.pathname.includes('/series/') ? [
              { id: 'special' + query, name: query + ' City', type: 'series', poster: '/avatars/01.jpg' },
            ] : [] }
          }
        }
        return original(command, args)
      }
    }, slow)
    await page.goto(process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:9477', { waitUntil: 'domcontentloaded' })
    const nav = page.locator('.nav-tools .nav-search')
    if (slow === 'manifest') {
      await page.locator('.boot-screen').waitFor({ timeout: 5000 })
      await page.keyboard.press('Control+f')
      await expect(page.locator('.quick-search')).toHaveCount(0)
      await page.evaluate(() => window.__finishRestore())
    } else await nav.click()
    const field = page.locator('.quick-search input')
    const results = page.locator('.quick-search [role=option]')
    await expect(field).toBeFocused()
    await field.fill('QA Series 1')
    await expect(results.first()).toContainText('QA Series 1', { timeout: 800 })
    await field.fill('Old')
    await expect.poll(() => page.evaluate(() => window.__searches.includes('Old')), { timeout: 2000 }).toBe(true)
    await field.fill('Emerald')
    await expect(results.first()).toContainText('Emerald City', { timeout: 1800 })
    await page.evaluate(() => window.__releaseSlow())
    await expect(field).toBeFocused()
    await expect(results).toHaveCount(1)
    await expect(results.first()).toContainText('Emerald City')
    await field.fill('Offline')
    await expect(page.locator('.quick-search [role=alert]')).toBeVisible()
    await field.fill('Emerald')
    await expect(results.first()).toContainText('Emerald City')
    await field.press('Enter')
    await expect(page.locator('dialog.quick-search')).toHaveCount(0)
    await expect(page.locator('.feature-detail')).toContainText('Emerald City')
    expect(errors).toEqual([])
    console.log('Cold search, slow ' + slow + ', keyboard, failure and recovery OK')
    await page.close()
  }
} finally {
  await browser.close()
}
