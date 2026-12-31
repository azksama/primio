import assert from 'node:assert/strict'
import { expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { withLocalClient } from './fixtures/benchmark.mjs'

// This is a D-pad UI fixture, not a check of the Android launcher or the device decoder.
await withLocalClient(async ({ url, newPage }) => {
  if (process.env.PRIMIO_ANDROID_QA_BUNDLE === '1') {
    for (const width of [960,1920]) {
      const {page,errors}=await newPage({viewport:{width,height:width*9/16}}, {tv:true,language:'fr'})
      page.setDefaultTimeout(5200)
      await page.goto(url)
      await page.locator('.tv-rail [aria-label="Réglages"]').press('Enter')
      await page.locator('.settings-link[aria-label^="Options Apparence"]').first().press('Enter')
      const toggle=page.getByRole('switch',{name:/épisodes suivants sur l’accueil Android TV/})
      await expect(toggle).toHaveAttribute('aria-checked','false')
      await toggle.press('Enter')
      await expect(toggle).toHaveAttribute('aria-checked','true')
      await expect(toggle).toBeInViewport()
      if (process.env.PRIMIO_MEDIA_QA) await page.screenshot({path:process.env.PRIMIO_MEDIA_QA+'/television-'+width+'.png'})
      await toggle.press('Enter')
      await expect(toggle).toHaveAttribute('aria-checked','false')
      assert.deepEqual(errors,[])
      await page.close()
      console.log('TV resume toggle OK',width)
    }
    // The Android build flag takes precedence over a tablet's desktop user agent.
    for (const [width, height, portrait, landscape] of [[360,800,3,3],[599,960,3,3],[600,960,4,5],[800,1280,4,5],[1024,1366,4,5]]) {
      const {page,errors}=await newPage({viewport:{width,height},hasTouch:true})
      page.setDefaultTimeout(5000)
      await page.goto(url)
      await page.locator('html.native-android .hero .primary').waitFor()
      assert.equal(await page.locator('.desktop-window-controls,.desktop-shell,.tv-rail').count(),0)
      await page.locator('nav button:visible').filter({hasText:'Explore'}).first().tap()
      await page.locator('[data-page=explore] .poster:visible').first().waitFor()
      const grid = page.locator('.poster-grid:visible').first()
      for (const [w,h,expected] of [[width,height,portrait],[height,width,landscape],[width,height,portrait]]) {
        await page.setViewportSize({width:w,height:h})
        const cols = await grid.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)
        assert.equal(cols,expected,`Android ${w} × ${h}`)
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth),false)
      }
      assert.deepEqual(errors,[])
      await page.close()
      console.log('Android WebView bundle with desktop UA OK',width)
    }
  }
  for (const width of [960, 1920]) {
    const welcome = await newPage({
      viewport: { width, height: width * 9 / 16 },
      userAgent: 'Mozilla/5.0 (Linux; Android 16; Android TV)',
    }, { tv: true, welcome: true, language: 'fr' })
    welcome.page.setDefaultTimeout(5000)
    await welcome.page.goto(url)
    await welcome.page.locator('.welcome .primary:focus').waitFor()
    const controls = await welcome.page.locator('.welcome button:visible').evaluateAll(nodes =>
      nodes.map(el => el.getBoundingClientRect().toJSON()))
    assert.ok(controls.length >= 4)
    for (const rect of controls) {
      assert.ok(rect.top >= 0 && rect.bottom <= width * 9 / 16, 'TV welcome clipped')
    }
    for (let i=0; i<3; i++) await welcome.page.keyboard.press('ArrowDown')
    await welcome.page.locator('.onboarding-footer .text-button:focus').waitFor()
    assert.deepEqual(welcome.errors, [])
    await welcome.page.close()
    const { page, errors } = await newPage(
      {
        viewport: { width, height: (width * 9) / 16 },
        userAgent:process.env.PRIMIO_ANDROID_QA_BUNDLE==='1'?undefined:
          'Mozilla/5.0 (Linux; Android 12; Android TV Build/RTT) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
      },
      { tv: true },
    )
    page.setDefaultTimeout(4500)
    // Let the rail render for several frames before the calendar becomes focusable.
    await page.route('**/assets/release-views-*.js', async route => {
      await new Promise(resolve => setTimeout(resolve, 180))
      await route.fallback()
    })
    const key = async (k) => page.keyboard.press(k)
    const focused = async (css) =>
      page
        .locator(css + ':focus')
        .first()
        .waitFor()
    await page.goto(url)
    await page.locator('.tv-rail').waitFor()
    assert.equal(await page.locator('.cinema-nav,.desktop-window-controls:visible').count(), 0)
    await focused('.hero .primary')
    assert.equal(await page.evaluate(() => window.scrollY), 0)
    await key('ArrowRight')
    await focused('.hero-details')
    await key('Enter')
    await focused('.detail-play')
    const buttons = await page
      .locator('.detail-actions button:visible')
      .evaluateAll((nodes) => nodes.map((el) => el.getBoundingClientRect().toJSON()))
    for (let i = 1; i < buttons.length; i++)
      assert.ok(buttons[i - 1].right <= buttons[i].left, 'Overlapping actions')
    await key('Escape')
    await focused('.hero-details')
    await key('ArrowLeft')
    await key('ArrowLeft')
    await focused('.tv-rail [data-tv-home]')
    await key('ArrowDown')
    await key('Enter')
    await page.locator('[data-page="explore"] .poster:visible').first().waitFor()
    assert.equal(
      await page
        .locator('.poster-grid:visible')
        .first()
        .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
      6,
    )
    await page.locator('.tv-rail button').nth(2).focus()
    await key('Enter')
    await page.locator('.hero .primary:visible').waitFor()
    for (let i = 0; i < 5 && !(await page.locator('.recommendation-filters:visible').count()); i++) {
      await key('ArrowDown')
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
    }
    const filters = page.locator('.recommendation-filters').first()
    await filters.scrollIntoViewIfNeeded()
    const firstPoster = page.locator('.for-you .poster').first()
    await firstPoster.focus()
    await key('ArrowUp')
    await focused('.recommendation-more')
    await key('Enter')
    await focused('.recommendation-menu button')
    await key('Escape')
    await focused('.recommendation-more')
    await key('Enter')
    await focused('.recommendation-menu button')
    await key('ArrowDown')
    await key('Enter')
    await focused('.paused-pick button')
    await key('Enter')
    await focused('.recommendation-more')
    await filters.focus()
    const previous = await filters.getAttribute('aria-label')
    await key('ArrowUp')
    assert.equal(await filters.getAttribute('aria-label'), previous)
    assert.equal(await filters.evaluate(el => document.activeElement === el), false)
    await filters.focus()
    await key('Enter')
    await focused('.recommendation-menu [aria-pressed=true]')
    for (let i = 0; i < 6 && !(await page.locator('.duration-choice:focus').count()); i++)
      await key('ArrowDown')
    await focused('.duration-choice')
    await key('Enter')
    await focused('.recommendation-menu [aria-pressed=true]')
    await key('ArrowDown')
    await key('Enter')
    await focused('.recommendation-filters')
    assert.match(await filters.getAttribute('aria-label'), /25 min/)
    await key('Enter')
    await focused('.recommendation-menu [aria-pressed=true]')
    await key('Escape')
    await focused('.recommendation-filters')
    await page.locator('.tv-rail button').nth(1).focus()
    await key('Enter')
    await focused('.quick-input input')
    await page.keyboard.type('QA')
    await page.locator('#quick-results button').first().waitFor()
    await key('ArrowDown')
    assert.equal(
      await page.evaluate(() => !!document.activeElement?.closest('.quick-search')),
      true,
    )
    await key('Escape')
    await page.locator('.quick-search').waitFor({ state: 'detached' })
    for (const n of [4, 5, 7, 8, 9]) {
      await page.locator('.tv-rail button').nth(n).focus()
      await key('Enter')
      await page.waitForFunction(
        () =>
          document.activeElement !== document.body && !document.activeElement?.closest('.tv-rail'),
      )
      assert.equal(await page.evaluate(() => document.body.scrollWidth), width)
    }
    await focused('.profile-card')
    assert.deepEqual(errors, [])
    console.log('TV D-pad OK', width)
    await page.close()
  }
})
