import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'
import { goTo } from './fixtures/navigation.mjs'

const browser = await chromium.launch()
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      viewport: mobile ? { width: 360, height: 800 } : { width: 1440, height: 900 },
      ...(mobile ? { hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/145.0 Mobile Safari/537.36' } : {}),
    })
    page.setDefaultTimeout(7500)
    await prepareDiscoveryFixtures(page)
    await page.addInitScript(() => {
      const invoke = window.__TAURI_INTERNALS__.invoke
      window.calls = {}
      window.failedReads = 1
      window.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
        if (command === 'fetch_json' && args.url.endsWith('manifest.json')) {
          const host = new URL(args.url).hostname
          window.calls[host] = (window.calls[host] ?? 0) + 1
          if (host === 'disabled.example' || (host === 'qb.example' && window.failedReads-- > 0)) throw Error('Fixture')
        }
        const value = await invoke(command, args)
        if (command === 'secure_read' && args.key === 'state') {
          const state = JSON.parse(value)
          state.addons[1].url = 'https://qb.example/configured/manifest.json'
          state.addons.push({ url: 'https://disabled.example/manifest.json', enabled: false })
          return JSON.stringify(state)
        }
        return value
      }
      window.notices = []
      new MutationObserver(() => {
        const notice = document.querySelector('.provider-notice')
        if (notice) window.notices.push(notice.textContent)
      }).observe(document, { childList: true, subtree: true })
    })
    await page.goto(process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:1437')
    await goTo(page, 'Explore')
    await expect.poll(() => page.evaluate(() => window.calls['qb.example'])).toBe(2)
    await expect(page.locator('.poster-grid .poster').first()).toBeVisible()
    expect(await page.evaluate(() => window.notices)).toEqual([])
    expect(await page.evaluate(() => window.calls['disabled.example'] ?? 0)).toBe(0)
    await page.addInitScript(() => { window.failedReads = 100 })
    await page.reload()
    const alert = page.locator('.provider-notice')
    await expect(alert).toContainText('qb.example')
    await expect(alert).not.toContainText(/configured|disabled|https:/)
    expect(await page.evaluate(() => window.calls['qb.example'])).toBe(2)
    expect(await page.evaluate(() => window.calls['disabled.example'] ?? 0)).toBe(0)
    expect(await alert.evaluate(node => node.scrollWidth <= node.clientWidth && node.getBoundingClientRect().right <= innerWidth)).toBe(true)
    if (process.env.PRIMIO_ALERT_CAPTURE) await page.screenshot({path: process.env.PRIMIO_ALERT_CAPTURE + (mobile ? '-mobile.png' : '-desktop.png')})
    await page.evaluate(() => { window.failedReads = 0 })
    await alert.locator('button').first().click()
    await expect.poll(() => page.evaluate(() => window.calls['qb.example'])).toBe(3)
    await expect(alert).toHaveCount(0)
    await page.reload()
    await expect(alert).toBeVisible()
    await page.context().setOffline(true)
    await expect(alert).toHaveCount(0)
    await expect(page.locator('.app-notices .offline')).toBeVisible()
    await page.evaluate(() => { window.failedReads = 0 })
    await page.context().setOffline(false)
    await expect.poll(() => page.evaluate(() => window.calls['qb.example'])).toBe(3)
    await expect(page.locator('.app-notices > *')).toHaveCount(0)
    await page.reload()
    await expect(alert).toBeVisible()
    await page.evaluate(() => { window.failedReads = 0 })
    await goTo(page, 'Settings')
    await page.getByRole('button', { name: /^Addons/ }).click()
    await expect(page.locator('.addon-card').nth(1)).toContainText('QB Catalog')
    await expect(alert).toHaveCount(0)
    expect(await page.evaluate(() => window.calls['disabled.example'] ?? 0)).toBe(0)
    await page.close()
    console.log('PASS disabled, transient, confirmed, retry, reconnect', { mobile })
  }
} finally { await browser.close() }
