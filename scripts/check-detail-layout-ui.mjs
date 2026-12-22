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
    const detail = page.locator('main.feature-detail')
    await expect(detail.locator('.copy-title')).toBeVisible()
    await expect(detail.locator('.detail-more')).toBeVisible()
    const movie = await detail.getAttribute('data-format')==='movie'
    await expect(page.locator('.detail-download')).toHaveCount(mobile && movie ? 1 : 0)
    await expect(page.locator('.nav-back')).toHaveCount(mobile ? 0 : 1)
    expect(await page.locator('.detail-download').isVisible()).toBe(mobile && movie)
    await page.evaluate(() => document.fonts.ready)
    const box = async selector => detail.locator(selector).boundingBox()
    const [play, save, group, title] = await Promise.all(
      ['.detail-play', '.detail-save', '.detail-group', '.copy-title'].map(box))
    expect(play.y).toBeGreaterThan(title.y+title.height)
    expect(play.x + play.width).toBeLessThan(group.x)
    expect(group.x + group.width).toBeLessThan(save.x)
    expect(play.y + play.height/2).toBeCloseTo(save.y+save.height/2,0)
    if(mobile){
      const back=await box('.back-button')
      expect(back.x).toBeLessThan(45)
      expect((await box('.detail-more')).x).toBeGreaterThan(width-80)
    }
    const capture=async name=>{
      expect(await detail.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
      if(process.env.PRIMIO_QA_OUT)await page.screenshot({path:process.env.PRIMIO_QA_OUT+'/'+name+'-'+width+'.png'})
    }
    await capture('fiche')
    await detail.locator('.section-about').click()
    await expect(detail.locator('.feature-synopsis')).toBeVisible()
    const description=detail.locator('.feature-synopsis .description-toggle')
    await expect(description).toBeVisible()
    await description.click()
    await capture('about')
    await description.click()
    await detail.locator('.section-reviews').click()
    await expect(detail.locator('.reviews-pane')).toBeVisible()
    await detail.locator('.section-similar').click()
    await expect(detail.locator('.section-similar')).toHaveAttribute('aria-pressed','true')
    await detail.locator('.section-main').click()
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
