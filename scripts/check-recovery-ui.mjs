import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'
import { goTo, detailsMenu } from './fixtures/navigation.mjs'

const browser = await chromium.launch()
const origin = process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:1437'
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, ...(width === 390 ? {
      hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/145.0 Mobile Safari/537.36',
    } : {}) })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await prepareDiscoveryFixtures(page)
    await page.route('**/qa-logo.svg', route => route.fulfill({ contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><text x="20" y="130" font-size="90" fill="#ffce58">Primio</text></svg>' }))
    await page.addInitScript(() => {
      const native = window.__TAURI_INTERNALS__
      const callbacks = [], listeners = {}
      native.transformCallback = fn => callbacks.push(fn) - 1
      const invoke = native.invoke
      window.plays = []
      native.invoke = async (command, args = {}) => {
        if (command === 'plugin:event|listen') {
          listeners[args.event] = callbacks[args.handler]
          return args.handler
        }
        if (command === 'play_media') { window.plays.push(args); return }
        const value = await invoke(command, args)
        if (command === 'fetch_json') {
          for (const meta of value?.metas ?? (value?.meta ? [value.meta] : [])) {
            if (meta.id === 'qa2') meta.name = 'A Playthrough of a Certain Dude’s VRMMO Life'
            if (meta.id === 'qa5') meta.country = 'US'
            if (meta.id === 'qa8') meta.genres = ['Adventure', 'Anime']
            if (meta.id === 'qa11') { delete meta.country; meta.original_language = 'ja' }
            if (meta.id === 'qa14') meta.country = 'KR'
          }
        }
        return value
      }
      window.progress = (i, position, duration, closed, sourceError) => listeners['player-progress']({
        payload: { context: { ...JSON.parse(window.plays[i].progressContext), sourceError },
          position, duration, closed, sourceFailed: sourceError, updatedAt: Date.now() },
      })
    })
    await page.goto(origin)
    await goTo(page, 'My list')
    if (width > 800) {
      const buttons = page.locator('.window-actions button')
      await expect(buttons).toHaveCount(4)
      await expect(buttons.first()).toHaveAccessibleName('Full screen')
      await expect(buttons.first()).toHaveAttribute('aria-keyshortcuts', 'F11')
      expect(await buttons.evaluateAll(list => list.every(el => {
        const bar = el.closest('header').getBoundingClientRect()
        const rect = el.getBoundingClientRect()
        return rect.top >= bar.top && rect.bottom <= bar.bottom && rect.right <= bar.right
      }))).toBe(true)
    }
    const first = name => page.locator('main:visible').getByRole('button', { name, exact: true }).first()
    await first('QA Anime 2').click()
    await detailsMenu(page)
    const modal = page.locator('dialog.detail-options')
    await expect(modal.locator('.detail-logo')).toBeVisible()
    await expect.poll(() => modal.locator('.detail-logo').evaluate(img => img.naturalWidth)).toBeGreaterThan(0)
    expect(await modal.evaluate(el => {
      const title = el.querySelector('h2').getBoundingClientRect()
      const logo = el.querySelector('.detail-logo').getBoundingClientRect()
      return title.bottom <= logo.y && logo.bottom <= el.querySelector('.detail-action').getBoundingClientRect().top &&
        el.scrollWidth <= el.clientWidth + 1
    })).toBe(true)
    if (process.env.PRIMIO_QA_OUT) await page.screenshot({path: process.env.PRIMIO_QA_OUT + '/menu-' + width + '.png'})
    await page.keyboard.press('Escape')
    const season = page.locator('.episodes .season-select')
    await expect(season).toBeVisible()
    await expect(season).toBeDisabled()
    expect((await season.boundingBox()).height).toBeGreaterThanOrEqual(44)
    await page.locator('.section-similar').click()
    const related = page.locator('.related-titles .poster')
    await expect(related).toHaveCount(1)
    await expect(related).toContainText('QA Anime 17')
    await page.locator('.detail-toolbar button:visible, .nav-back:visible').first().click()
    await first('QA Movie 0').click()
    await expect(related.first()).toBeVisible()
    const rail = page.locator('.related-titles')
    await rail.evaluate(node => node.scrollIntoView({block:'center'}))
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const layout = await rail.evaluate(node => {
      const body = node.closest('.detail-body')
      const style = getComputedStyle(body), rect = node.getBoundingClientRect()
      return { space: body.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
        width: rect.width, below: rect.top >= body.querySelector('.film-facts').getBoundingClientRect().bottom }
    })
    expect(Math.abs(layout.space - layout.width)).toBeLessThan(2)
    expect(layout.below).toBe(true)
    if (process.env.PRIMIO_QA_OUT) await page.screenshot({path: process.env.PRIMIO_QA_OUT + '/film-' + width + '.png'})
    await page.locator('.detail-play:visible, .mobile-play:visible').first().click()
    await page.locator('.source-play').first().click()
    await page.locator('.source-confirm .primary').click()
    const count = () => page.evaluate(() => window.plays.length)
    await expect.poll(count).toBe(1)
    await page.evaluate(() => {
      window.progress(0, 320, 600, false, false)
      window.progress(0, 193, 600, true, true)
      window.progress(0, 193, 600, true, true)
    })
    await expect.poll(count).toBe(2)
    await page.evaluate(() => {
      window.progress(0, 513, 600, true, true)
      window.progress(1, 0, 0, true, true)
    })
    await expect.poll(count).toBe(3)
    const attempts = await page.evaluate(() => window.plays.map(x => [x.url, x.position]))
    expect(new Set(attempts.map(([url]) => url)).size).toBe(3)
    expect(attempts.slice(1).map(([, pos]) => pos)).toEqual([193, 193])
    await page.evaluate(() => window.progress(2, 0, 0, true, true))
    await expect(page.locator('.sources')).toBeVisible()
    expect(await count()).toBe(3)
    expect(errors).toEqual([])
    console.log('PASS', width, 'layout, anime filter, source alternatives, seek, stale events, manual fallback')
    await page.close()
  }
} finally { await browser.close() }
