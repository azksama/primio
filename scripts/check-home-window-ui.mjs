import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 2000, height: 1050 } })
  page.setDefaultTimeout(5500)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await prepareDiscoveryFixtures(page)
  await page.addInitScript(() => {
    const bridge = window.__TAURI_INTERNALS__
    const invoke = bridge.invoke
    let full = false
    bridge.invoke = async (command, args = {}) => {
      if (command === 'plugin:window|is_fullscreen') return full
      if (command === 'plugin:window|set_fullscreen') { full = args.value; return }
      const result = await invoke(command, args)
      if (command === 'fetch_json' && args.url.includes('/catalog/movie/') && result?.metas?.length) {
        const sample = result.metas[0]
        const movies = Array.from({ length: 18 }, (_, i) => ({
          ...sample, id: 'm' + i, name: 'Film ' + i,
          background: 'https://images.metahub.space/background/medium/tt' + (1000 + i) + '/img',
          poster: '/avatars/03.jpg', releaseInfo: '2025', imdbRating: '9.1',
        }))
        return { ...result, metas: movies }
      }
      return result
    }
  })
  const background = 'https://images.metahub.space/background/'
  await page.route(background + '**', route => {
    const large = route.request().url().includes('/large/')
    return large ? route.fulfill({ status: 404 }) : route.fulfill({
      contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180"><rect width="300" height="180" fill="#404040"/></svg>',
    })
  })
  await page.clock.install()
  const capture = async name => {
    if (process.env.PRIMIO_QA_OUT) await page.screenshot({path: process.env.PRIMIO_QA_OUT + '/' + name + '.png'})
  }
  const upgraded = page.waitForRequest(background + 'large/**')
  await page.goto(process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:1420')
  await upgraded
  const hero = page.locator('.hero h1')
  await expect(hero).toContainText('Film ')
  await expect(page.locator('.hero .banner-art img[data-small-art]')).toHaveCSS('object-fit', 'scale-down')
  const fullscreen = page.locator('.window-fullscreen')
  await fullscreen.click()
  await expect(fullscreen).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('F11')
  await expect(fullscreen).toHaveAttribute('aria-pressed', 'false')
  expect(await hero.evaluate(el => el.dispatchEvent(new MouseEvent('contextmenu', {bubbles:true,cancelable:true,button:2})))).toBe(false)
  const selected = await hero.innerText()
  const count = await page.locator('.hero-dot').count()
  expect(count).toBeGreaterThan(1)
  for (let i=0; i<count; i++) {
    await page.clock.fastForward(15100)
    await expect(page.locator('.hero-dot[aria-pressed="true"]')).toHaveCount(1)
  }
  await expect(hero).toContainText('Film ')
  await expect.poll(() => hero.innerText()).not.toBe(selected)
  await page.locator('.hero-details').click()
  await page.locator('.detail-art img').first().waitFor()
  await page.locator('.detail-skeleton').waitFor({state:'hidden'})
  const scroll = page.locator('.page-slide')
  await scroll.evaluate(el => el.scrollTop=96)
  const top = await scroll.evaluate(el => el.scrollTop)
  expect(top).toBeGreaterThan(0)
  const geometry = () => page.evaluate(() => ['.detail-art img','.detail-sections nav'].map(selector => {
    const {x,y,height} = document.querySelector(selector).getBoundingClientRect()
    return {x,y,height}
  }))
  const baseline = await geometry()
  for (const section of ['about','reviews','similar','main']) {
    await page.locator('.detail-sections .section-'+section).click()
    expect(await geometry()).toEqual(baseline)
    expect(await scroll.evaluate(el => el.scrollTop)).toBe(top)
  }
  const row = page.locator('.related-titles')
  const pager = page.locator('.related-pager')
  await row.scrollIntoViewIfNeeded()
  await expect(pager).toBeVisible()
  await expect(pager.locator('button').first()).toBeDisabled()
  await row.hover()
  const before = await scroll.evaluate(el=>el.scrollTop)
  await page.mouse.wheel(0, 330)
  await expect.poll(() => row.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0)
  expect(await scroll.evaluate(el=>el.scrollTop)).toBe(before)
  await pager.locator('button').last().click()
  await expect(pager.locator('button').last()).toBeDisabled()
  await capture('related-pager')
  await pager.locator('button').first().click()
  await expect.poll(() => row.evaluate(el=>el.scrollLeft)).toBe(0)
  expect(errors).toEqual([])
  console.log('PASS banner upgrade, fallback and cycle, fullscreen bridge, right click, stationary detail tabs and related scrolling')
} finally {
  await browser.close()
}
