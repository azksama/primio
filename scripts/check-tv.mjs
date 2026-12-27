import assert from 'node:assert/strict'
import { withLocalClient } from './fixtures/benchmark.mjs'

// This is a D-pad UI fixture, not a check of the Android launcher or the device decoder.
await withLocalClient(async ({ url, newPage }) => {
  if (process.env.PRIMIO_ANDROID_QA_BUNDLE === '1') {
    // The Android build flag takes precedence over a tablet's desktop user agent.
    for(const width of [360,960,1280]){
      const {page,errors}=await newPage({viewport:{width,height:800},hasTouch:true})
      page.setDefaultTimeout(5000)
      await page.goto(url)
      await page.locator('html.native-android .hero .primary').waitFor()
      assert.equal(await page.locator('.desktop-window-controls,.desktop-shell,.tv-rail').count(),0)
      await page.locator('nav button:visible').filter({hasText:'Explore'}).first().tap()
      await page.locator('[data-page=explore] .poster:visible').first().waitFor()
      const cols=await page.locator('.poster-grid:visible').first().evaluate(grid=>getComputedStyle(grid).gridTemplateColumns.split(' ').length)
      assert.equal(cols,3)
      assert.deepEqual(errors,[])
      await page.close()
      console.log('Android WebView bundle with desktop UA OK',width)
    }
  }
  for (const width of [960, 1920]) {
    const { page, errors } = await newPage(
      {
        viewport: { width, height: (width * 9) / 16 },
        userAgent:process.env.PRIMIO_ANDROID_QA_BUNDLE==='1'?undefined:
          'Mozilla/5.0 (Linux; Android 12; Android TV Build/RTT) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
      },
      { tv: true },
    )
    page.setDefaultTimeout(4500)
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
    for (let i = 0; i < 5 && !(await page.locator('.time-budget:visible').count()); i++) {
      await key('ArrowDown')
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
    }
    await page.locator('.recommendation-moods').first().scrollIntoViewIfNeeded({ timeout: 4000 })
    const budget = page.locator('.time-budget').first()
    await budget.focus()
    const previous = await budget.inputValue()
    await key('ArrowUp')
    assert.equal(await budget.inputValue(), previous, 'D-pad should not change an unopened menu')
    assert.equal(
      await budget.evaluate((el) => document.activeElement === el),
      false,
      'D-pad focus trapped in select',
    )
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
