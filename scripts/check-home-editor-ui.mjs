import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'

const browser = await chromium.launch()
try {
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: width < 600, ...(width<600 ? { userAgent: "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36" } : {}) })
    const errors = []
    page.setDefaultTimeout(7500)
    page.on('pageerror', (e) => errors.push(e.message))
    await prepareDiscoveryFixtures(page)
    await page.route('https://qa.example/logo.png', (route) =>
      route.fulfill({ path: 'apps/client/public/brand/primio.png', contentType: 'image/png' }),
    )
    await page.addInitScript((width) => {
      const bridge = window.__TAURI_INTERNALS__,
        original = bridge.invoke
      bridge.invoke = async (cmd, args = {}) => {
        const response = await original(cmd, args)
        if (cmd === 'secure_read' && args.key === 'state' && width !== 390 && response) {
          const state = JSON.parse(response)
          for (const profile of [state, ...state.profiles]) { profile.settings.uiLanguage = 'fr'; profile.settings.swipeNavigation=true }
          return JSON.stringify(state)
        }
        if (cmd !== 'fetch_json') return response
        const url = new URL(args.url)
        if (url.pathname.endsWith('manifest.json')) {
          if (url.hostname === 'qb.example')
            return {
              ...response,
              id: 'other',
              name: 'Zeta',
              catalogs: [{ type: 'anime', id: 'invalid', name: 'Ineligible' }],
            }
          return {
            ...response,
            logo: 'https://qa.example/logo.png',
            catalogs: [
              ...response.catalogs,
              ...Array.from({ length: 36 }, (_, i) => ({
                type: 'series',
                id: 'row-' + i,
                name: 'Section ' + (i + 1),
              })),
            ],
          }
        }
        if (url.pathname.includes('/catalog/anime/invalid.'))
          return {
            metas: [
              {
                type: 'anime',
                id: 'other',
                name: 'Excluded',
                country: 'US',
                genres: ['Animation'],
              },
            ],
          }
        if (url.pathname.includes('/catalog/anime/')) {
          return { metas: response.metas.map(({ country, genres, ...m }) => m) }
        }
        if (url.pathname.includes('/meta/anime/')) {
          await new Promise((resolve) => setTimeout(resolve, 300))
          return {
            ...response,
            meta: { ...response.meta, name: 'Enriched · ' + response.meta.name },
          }
        }
        return response
      }
    }, width)
    await page.goto(process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:1420')
    const hero = page.locator('.hero h1')
    await expect(hero).toContainText('QA')
    const dock = page.locator('.home-dock')
    const access = page.locator(width<600?'.mobile-access':'.dock-handle')
    const edit = page.locator('.home-dock .home-customize'),
      editor = page.locator('dialog.home-editor:not(.home-picker)'),
      rows = editor.locator('.section-item')
    const picker = page.locator('dialog.home-picker')
    const check = async (stage) => {
      if (process.env.PRIMIO_QA_OUT)
        await page.screenshot({
          path: process.env.PRIMIO_QA_OUT + '/' + stage + '-' + width + '.png',
        })
      expect(
        await page.evaluate(() =>
          [...document.querySelectorAll('dialog[open],.home-order')].every(
            (d) => d.scrollWidth <= d.clientWidth + 1,
          ),
        ),
      ).toBeTruthy()
    }
    const capture = async stage=>{
      if (process.env.PRIMIO_QA_OUT) await page.screenshot({path:process.env.PRIMIO_QA_OUT+'/'+stage+'-'+width+'.png'})
    }
    await capture('home')
    const bounds=await hero.boundingBox()
    if(width===390) {
      const session=await page.context().newCDPSession(page)
      const swipe=async (from,to)=>{
        for(let i=0;i<=6;i++)await session.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{x:from+(to-from)*i/6,y:155}]})
        await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
      }
      await swipe(55,300)
      await expect(dock).toBeVisible()
      await expect(dock).toHaveCSS('width','390px')
      await page.waitForTimeout(300)
      await swipe(300,55)
      await expect(dock).toHaveCount(0)
    }
    await access.click()
    await expect(dock).toBeVisible()
    await page.waitForTimeout(350)
    await capture('dock')
    if(width===1440) {
      expect(await hero.boundingBox()).toEqual(bounds)
      const logo=await page.locator('.brand-link').boundingBox()
      expect(Math.abs(logo.x+logo.width/2-width/2)).toBeLessThan(1)
    }
    await dock.locator('.dock-close').click()
    await page.locator('.nav-search').click()
    const field=page.locator('.quick-input input')
    await expect(field).toBeFocused()
    const anchor=async()=>{
      const box=await page.locator('.quick-input').boundingBox()
      expect(Math.abs(box.y+box.height/2-844/3)).toBeLessThan(1)
      expect(Math.abs(box.x+box.width/2-width/2)).toBeLessThan(1)
    }
    await anchor()
    await capture('search')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+f')
    await expect(field).toBeFocused()
    await field.fill('QA')
    await expect(page.locator('#quick-results button').first()).toBeVisible()
    await anchor()
    await page.keyboard.press('Control+f')
    await expect(field).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(field).toHaveAttribute('aria-activedescendant','quick-1')
    await capture('results')
    await page.keyboard.press('Escape')
    await expect(field).toHaveCount(0)
    await access.click()
    await edit.click()
    await expect(rows).toHaveCount(6)
    await editor.locator('.home-add').click()
    await expect(picker.locator('h3')).toHaveText(['QA Catalog', 'Zeta'])
    await expect(picker.locator('.addon-icon img')).toHaveCount(1)
    await expect
      .poll(() => picker.locator('.addon-icon img').evaluate((img) => img.naturalWidth))
      .toBeGreaterThan(0)
    await check('catalogs')
    await picker.locator('input').fill('zzzzz')
    await expect(picker.locator('.home-add-row')).toHaveCount(0)
    await picker.locator('input').fill('section 36')
    await picker.locator('.home-add-row').click()
    await expect(rows).toHaveCount(7)
    const num = editor.locator('input[type=number]')
    await num.fill('1')
    await num.press('Enter')
    await expect(rows.first()).toContainText('Section 36')
    await editor.locator('.section-fields button').nth(1).click()
    await expect(rows.nth(1)).toContainText('Section 36')
    await editor.locator('.home-remove').click()
    await expect(rows).toHaveCount(6)
    async function addBanner(name) {
      await editor.locator('.home-add').click()
      await picker.locator('input').fill(name)
      await picker.locator('.home-add-row').first().click()
      await editor.locator('input[type=checkbox]').last().check()
    }
    await addBanner('ineligible')
    await editor.locator('.primary').click()
    await expect(
      page.locator('.shelf').filter({ hasText: 'Ineligible' }).locator('.poster').first(),
    ).toBeVisible()
    await expect(hero).toContainText('QA')
    await edit.click()
    await rows.last().click()
    await editor.locator('.home-remove').click()
    await addBanner('anime')
    const order = editor.locator('input[type=number]')
    await order.fill('1')
    await order.press('Tab')
    await expect(rows.first()).toContainText('anime')
    await check('ordered')
    await editor.locator('.primary').click()
    await expect(hero).toContainText('Enriched')
    await expect(page.locator('.shelf:visible h2').first()).toContainText('anime')
    await edit.click()
    await rows.first().click()
    await expect(editor.locator('input[type=number]')).toHaveValue('1')
    await editor.locator('input[type=checkbox]').first().uncheck()
    await expect(editor.locator('[data-banner-only=true]')).toHaveCount(1)
    await editor.locator('.primary').click()
    await expect(hero).toContainText('Enriched')
    await edit.click()
    await rows.last().click()
    await editor.locator('.home-remove').click()
    await editor.locator('.primary').click()
    await expect(hero).toContainText('QA')
    await expect(hero).not.toContainText('Enriched')
    expect(errors).toEqual([])
    console.log(
      'PASS custom banner, metadata, fallback, section picker, order and banner-only',
      width,
    )
    await page.close()
  }
} finally {
  await browser.close()
}
