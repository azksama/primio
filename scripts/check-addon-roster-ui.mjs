import { strict as assert } from 'node:assert'
import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { goTo } from './fixtures/navigation.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'

const origin = new URL(process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:1420')
assert.equal(origin.hostname, '127.0.0.1')
const browser = await chromium.launch()
const failures = []
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: 900 }, hasTouch: width < 500,
      ...(width < 500 ? { userAgent: 'Mozilla/5.0 (Linux; Android 16) Chrome/153.0 Mobile' } : {}),
    })
    page.setDefaultTimeout(4000)
    const errors = []
    page.on('pageerror', event => errors.push(event.message))
    await page.route('**/*', route =>
      new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort())
    await prepareDiscoveryFixtures(page)
    await page.addInitScript(() => {
      const bridge = window.__TAURI_INTERNALS__
      const invoke = bridge.invoke
      const sample = window.sample = { calls: 0, disabled: 0, pending: 0, peak: 0, version: 1 }
      bridge.invoke = async (command, args = {}) => {
        if (command === 'fetch_json' && args.url.endsWith('/manifest.json')) {
          const index = Number(new URL(args.url).pathname.split('/')[1])
          if (index >= 51 && index < 100) sample.disabled++
          sample.calls++
          sample.peak = Math.max(sample.peak, ++sample.pending)
          await new Promise(resolve => setTimeout(resolve, 12))
          sample.pending--
          return { id: 'local.' + index, name: 'Provider ' + index, version: sample.version + '.0.0',
            types: ['movie'], resources: [], catalogs: [] }
        }
        const value = await invoke(command, args)
        if (command !== 'secure_read' || args.key !== 'state') return value
        const state = JSON.parse(value)
        state.addons = Array.from({ length: 100 }, (_, index) => ({
          url: 'https://local.example/' + index + '/manifest.json', enabled: index < 51,
        }))
        return JSON.stringify(state)
      }
    })
    const summary = {}
    try {
      await page.goto(origin.href)
      await page.waitForFunction(() => sample.calls >= 51 && sample.pending === 0)
      summary.startup = await page.evaluate(() => ({ ...sample }))
      await page.evaluate(() => { sample.version = 2; sample.peak = 0 })
      await goTo(page, 'Settings')
      await page.getByRole('button', { name: /^Addons / }).click()
      const cards = page.locator('.addon-card')
      const check = page.locator('.management-action button.secondary')
      await expect(cards).toHaveCount(100)
      for (let round = 1; round <= 2; round++) {
        if (round === 2) await check.click()
        await page.waitForFunction(min => sample.calls >= min && sample.pending === 0, 51 + round * 50)
        await expect(check).toBeEnabled()
        const stats = await page.evaluate(() => ({
          ...sample,
          online: document.querySelectorAll('.addon-health.online').length,
          translated: [...document.querySelectorAll('.addon-health.online span:first-child')]
            .filter(span => span.textContent === 'Available').length,
          invalid: [...document.querySelectorAll('.addon-card')]
            .filter(card => /manifest could not be loaded/i.test(card.textContent)).length,
          fresh: [...document.querySelectorAll('.addon-card .grow > small')]
            .filter(label => label.textContent === '2.0.0').length,
        }))
        summary[round] = stats
        if (stats.calls !== (round + 1) * 51 || stats.disabled || stats.online !== 51 ||
            stats.translated !== 51 || stats.invalid !== 0 || stats.fresh !== 51 || stats.peak > 3)
          failures.push({ width, round, stats })
      }
      // The sync validator accepts at most 100 including disabled addons.
      const add = async index => {
        await page.locator('.management-action button.primary').click()
        await page.locator('dialog form input').fill('https://local.example/' + index + '/manifest.json')
        await page.locator('dialog form button.primary').click()
        await page.locator('dialog .addon-preview-head').waitFor()
        await page.locator('dialog button.primary').click()
      }
      await add(100)
      summary.countAfterInstall = await cards.count()
      await expect(page.locator('dialog')).toContainText('limit of 100 addons', { timeout: 1000 })
      await expect(cards).toHaveCount(100)
      await page.keyboard.press('Escape')
      await add(51)
      await expect(page.locator('dialog')).toHaveCount(0)
      await expect(cards).toHaveCount(100)
      await expect(cards.last().locator('h3')).toHaveText('Provider 51')
      await expect(cards.last().getByRole('switch')).toHaveAttribute('aria-checked', 'true')
      assert.deepEqual(errors, [])
    } catch (error) {
      failures.push({ width, reason: error.message.slice(0, 360) })
    } finally {
      console.log(JSON.stringify({ width, ...summary }))
      await page.close()
    }
  }
  assert.deepEqual(failures, [])
} finally { await browser.close() }
