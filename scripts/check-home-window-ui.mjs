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
  const windowRow = async () => {
    const [bar, controls, logo] = await Promise.all(['.bottom-nav', '.window-actions', '.brand-link'].map(s=>page.locator(s).boundingBox()))
    expect(controls.y + controls.height / 2).toBeCloseTo(bar.y + bar.height / 2, 0)
    expect(logo.x + logo.width / 2).toBeCloseTo(1000, 0)
  }
  await windowRow()
  const banner = page.locator('.hero')
  const bannerHeight = (await banner.boundingBox()).height
  const selected = await hero.innerText()
  const count = await page.locator('.hero-dot').count()
  expect(count).toBeGreaterThan(1)
  for (let i=0; i<count; i++) {
    await page.clock.fastForward(15100)
    await expect(page.locator('.hero-dot[aria-pressed="true"]')).toHaveCount(1)
    expect((await banner.boundingBox()).height).toBe(bannerHeight)
  }
  await expect(hero).toContainText('Film ')
  await expect.poll(() => hero.innerText()).not.toBe(selected)
  await page.locator('.hero-details').click()
  await page.locator('.detail-art img').first().waitFor()
  await page.locator('.detail-skeleton').waitFor({state:'hidden'})
  await windowRow()
  const rail = page.locator('.nav-back,.nav-tools .nav-search,.nav-tools .nav-party,.nav-tools .nav-download,.nav-tools .nav-profile')
  await expect(rail).toHaveCount(5)
  for (const button of await rail.all()) {
    await expect(button).toBeVisible()
    expect(await button.boundingBox()).toMatchObject({x:16,width:42,height:42})
    await expect(button).toHaveCSS('border-radius',await button.locator('img').count()?'50%':'16px')
    if (!await button.locator('img').count()) {
      expect(await button.locator('svg').boundingBox()).toMatchObject({width:20,height:20})
    }
  }
  const scroll = page.locator('.page-slide')
  const top = await scroll.evaluate(el => el.scrollTop)
  expect(top).toBe(0)
  const actions=page.locator('.detail-actions :is(.detail-save,.detail-more,.detail-group)')
  for(const action of await actions.all()){
    const box=await action.boundingBox()
    expect(box.height).toBe(54)
    await action.hover()
    expect(await action.boundingBox()).toEqual(box)
  }
  const geometry = () => page.evaluate(() => ['.detail-art img','.detail-sections nav'].map(selector => {
    const {x,y,height} = document.querySelector(selector).getBoundingClientRect()
    return {x,y,height}
  }))
  const baseline = await geometry()
  for (const section of ['about','reviews','similar','main']) {
    await page.locator('.detail-sections .section-'+section).click()
    if(section==='similar') expect(await scroll.evaluate(el=>el.scrollHeight-el.clientHeight)).toBe(0)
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
  const bounds = await row.boundingBox()
  const y = Math.max(bounds.y, 90) + 60
  await page.mouse.move(bounds.x + bounds.width * .7, y)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width * .3, y, {steps: 10})
  await page.mouse.up()
  await expect.poll(() => row.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0)
  await expect(page.locator('.detail-sections nav')).toBeVisible()
  expect(await scroll.evaluate(el=>el.scrollTop)).toBe(before)
  expect(errors).toEqual([])
  for (const android of [true,false]) {
    const compact=await browser.newPage({viewport:{width:390,height:860},hasTouch:android,
      userAgent:android?'Mozilla/5.0 (Linux; Android 16) Mobile':undefined})
    await prepareDiscoveryFixtures(compact)
    await compact.goto(process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:1420')
    await compact.locator('.bottom-nav button').nth(1).click()
    await compact.locator('.search-filter-toggle').click()
    await expect(compact.locator('.search-toolbar .random-draw')).toBeVisible()
    for (const width of (android?[320,390,768,1024,1440]:[320,390,768])) {
      await compact.setViewportSize({width,height:860})
      await expect(compact.locator('.window-actions button')).toHaveCount(android?0:4)
      if(android) {
        await expect(compact.locator('.desktop-shell,.window-bar')).toHaveCount(0)
        await expect(compact.locator('html')).toHaveClass(/native-android/)
      }
      if(width<800) {
        const profile=await compact.locator('.nav-profile').boundingBox()
        const bar=await compact.locator('.search-toolbar').boundingBox()
        expect(profile.y+profile.height).toBeLessThanOrEqual(bar.y)
        if(!android) {
          const actions=await compact.locator('.window-actions').boundingBox()
          expect(actions.y+actions.height).toBeLessThanOrEqual(profile.y)
        }
        const buttons=await compact.locator('.browse-tools :is(.explorer-filters,.explorer-sort) button.row,.browse-tools .sort-direction').all()
        expect(buttons).toHaveLength(4)
        for(const item of buttons) {
          const box=await item.boundingBox()
          expect(box.width).toBeCloseTo((bar.width-10)/2,0)
          expect(box.x+box.width).toBeLessThanOrEqual(width)
        }
        if(process.env.PRIMIO_QA_OUT && width===390)
          await compact.screenshot({path:process.env.PRIMIO_QA_OUT+'/'+(android?'android':'compact-windows')+'-390.png'})
      }
    }
    await compact.close()
  }
  console.log('PASS banner upgrade, fallback and cycle, fullscreen bridge, right click, stationary detail tabs and related scrolling')
} finally {
  await browser.close()
}
