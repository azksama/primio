import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'

const browser = await chromium.launch()
try {
  for (const width of [1440, 800, 390, 320]) {
    const mobile = width < 800
    const page = await browser.newPage({
      viewport: { width, height: 844 },
      hasTouch: mobile,
      ...(mobile ? { userAgent: 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Mobile' } : {}),
    })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await prepareDiscoveryFixtures(page)
    await page.addInitScript(() => {
      const bridge = window.__TAURI_INTERNALS__
      const invoke = bridge.invoke
      bridge.invoke = async (command, args = {}) => {
        const response = await invoke(command, args)
        if (command !== 'secure_read' || args.key !== 'state' || !response) return response
        const state = JSON.parse(response)
        for (const profile of [state, ...state.profiles]) profile.settings.uiLanguage = 'fr'
        return JSON.stringify(state)
      }
    })
    await page.goto(process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:1420')
    const scrollTop = () =>
      page.evaluate(
        () => document.querySelector('.desktop .page-slide')?.scrollTop ?? window.scrollY,
      )
    const poster = page.locator('main:visible .shelf .poster').last()
    await expect(poster).toBeVisible()
    await poster.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await expect.poll(scrollTop).toBeGreaterThan(200)
    await poster.click()
    const detail = page.locator('.detail-copy')
    await expect(detail.locator('.description-toggle')).toBeVisible()
    await expect(detail.locator('.detail-more')).toBeVisible()
    await expect(page.locator('.detail-download')).toHaveCount(mobile ? 1 : 0)
    await expect(page.locator('.nav-back')).toHaveCount(mobile ? 0 : 1)
    expect(await page.locator('.detail-download').isVisible()).toBe(mobile)
    await page.evaluate(() => document.fonts.ready)
    const box = async (selector) => detail.locator(selector).boundingBox()
    const [play, save, more, posterBox, title] = await Promise.all(
      ['.detail-play', '.detail-save', '.detail-more', '.detail-poster', '.copy-title'].map(box),
    )
    if (mobile) {
      expect(play.y).toBeGreaterThan(posterBox.y + posterBox.height)
      expect(play.x).toBeCloseTo(posterBox.x, 0)
      expect(play.x + play.width).toBeLessThan(save.x)
      expect(play.y + play.height / 2).toBeCloseTo(save.y + save.height / 2, 0)
    } else {
      expect(play.x).toBeGreaterThanOrEqual(title.x + title.width)
      expect(Math.abs(play.y - title.y)).toBeLessThan(2)
      expect(save.y).toBeGreaterThan(play.y + play.height)
      expect(save.x).toBeCloseTo(play.x, 0)
      expect(more.x + more.width).toBeCloseTo(play.x + play.width, 0)
    }
    expect(save.x + save.width).toBeLessThan(more.x)
    expect(more.x + more.width).toBeLessThan(width)
    expect(more.y + more.height / 2).toBeCloseTo(save.y + save.height / 2, 0)
    for (let i = 0; i < 2; i++) {
      const description = await box('.description')
      const controls = await box('.watch-controls')
      const gap = controls.y - (description.y + description.height)
      expect(gap).toBeGreaterThanOrEqual(0)
      expect(gap).toBeLessThan(24)
      expect(await detail.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      if (i === 0 && process.env.PRIMIO_QA_OUT)
        await page.screenshot({ path: process.env.PRIMIO_QA_OUT + '/fiche-' + width + '.png' })
      await detail.locator('.description-toggle').click()
    }
    if (mobile) await page.evaluate(() => window.dispatchEvent(new Event('primio:back')))
    else await page.locator('.detail-toolbar .back-button:visible, .nav-back:visible').click()
    await expect(page.locator('main:visible .hero')).toBeInViewport()
    await expect.poll(scrollTop).toBe(0)
    expect(errors).toEqual([])
    console.log('PASS detail actions, expanded synopsis and return to top', width)
    await page.close()
  }
} finally {
  await browser.close()
}
