import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'
import { goTo } from './fixtures/navigation.mjs'

const browser = await chromium.launch()
const origin = process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:1437'
const loop = 'ResizeObserver loop completed with undelivered notifications.'
const title = 'Les aventures extraordinaires de Camille et de ses amis au bout du monde'
const results = []
const frames = page => page.evaluate(async () => {
  await document.fonts.ready
  for (let i = 0; i < 4; i++) await new Promise(resolve => requestAnimationFrame(resolve))
})
try {
  for (const mobile of [false, true]) {
    const widths = mobile ? [390, 844, 360, 720, 390] : [1440, 900, 600, 1100, 1440]
    const viewport = width => ({ width, height: mobile && width > 600 ? 390 : 844 })
    const page = await browser.newPage({
      viewport: viewport(widths[0]), hasTouch: mobile,
      ...(mobile ? { userAgent: 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/145.0 Mobile Safari/537.36' } : {}),
    })
    page.setDefaultTimeout(7500)
    await prepareDiscoveryFixtures(page)
    await page.addInitScript(({ loop, title }) => {
      // Listen to the browser event itself, independently of the diagnostic log.
      window.resizeFailures = 0
      window.addEventListener('error', event => {
        if (event.message === loop) window.resizeFailures++
      })
      const invoke = window.__TAURI_INTERNALS__.invoke
      window.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
        if (command === 'copy_text') { window.copiedTitle = args.text; return }
        const value = await invoke(command, args)
        if (command === 'fetch_json') {
          if (value?.meta) value.meta.name = title
          if (value?.metas) for (const item of value.metas) item.name = title
        }
        return value
      }
    }, { loop, title })
    await page.goto(origin)
    await goTo(page, 'Explore')
    await page.locator('main:visible .poster-grid .poster').first().click()
    const heading = page.locator('.copy-title')
    await expect(heading).toHaveText(title)
    const sizes = []
    for (const width of widths) {
      await page.setViewportSize(viewport(width))
      await frames(page)
      const measurement = await heading.evaluate(node => ({
        size: parseFloat(getComputedStyle(node).fontSize),
        width: node.clientWidth,
        height: node.scrollHeight,
        overflow: node.scrollWidth - node.clientWidth,
      }))
      expect(measurement.size).toBeGreaterThanOrEqual(24)
      expect(measurement.overflow).toBeLessThanOrEqual(1)
      sizes.push(measurement.size)
    }
    if (await heading.getAttribute('aria-expanded') === 'false') {
      await heading.press('Space')
      await expect(heading).toHaveAttribute('aria-expanded', 'true')
      await heading.press('Space')
      await expect(heading).toHaveAttribute('aria-expanded', 'false')
    }
    await heading.press('Enter')
    await expect.poll(() => page.evaluate(() => window.copiedTitle)).toBe(title)
    await page.locator('.detail-toolbar .back-button:visible, .nav-back:visible').first().click()
    await expect(heading).toHaveCount(0)
    await frames(page)
    const errors = await page.evaluate(() => window.resizeFailures)
    results.push({ mobile, sizes, errors })
    await page.evaluate(detail => {
      const entries = [1, 2, 3].map(time => ({ id: String(time), time, kind: 'javascript', detail }))
      localStorage.setItem('primio-diagnostics-v1', JSON.stringify(entries))
    }, loop)
    await page.reload()
    await goTo(page, 'Settings')
    await page.getByRole('button', { name: /Diagnostics/ }).first().click()
    await expect(page.locator('.diagnostics-panel textarea')).toHaveValue(/ResizeObserver/)
    await expect(page.locator('.crash-actions')).toHaveCount(0)
    await page.evaluate(() => window.dispatchEvent(new ErrorEvent('error', { message: 'Fixture exception' })))
    await page.reload()
    await page.getByRole('button', { name: 'Review report' }).click()
    await expect(page.locator('.crash-preview')).toHaveValue(/Fixture exception/)
    await expect(page.locator('.crash-preview')).not.toHaveValue(/ResizeObserver/)
    await page.getByRole('button', { name: 'Do not send' }).click()
    await page.reload()
    await goTo(page, 'Explore')
    await expect(page.locator('.crash-actions')).toHaveCount(0)
    await page.close()
  }
  console.log(JSON.stringify(results))
  for (const { sizes, errors } of results) {
    expect(new Set(sizes).size).toBeGreaterThan(1)
    expect(sizes.at(-1)).toBe(sizes[0])
    expect(errors).toBe(0)
  }
} finally { await browser.close() }
