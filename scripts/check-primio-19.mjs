import { strict as assert } from 'node:assert'
import { withLocalClient } from './fixtures/benchmark.mjs'

// A synthetic bridge exercises the WebView while the native player owns playback.
// The separate mpv test checks the actual window events and player controls.
const desktop = { viewport: { width: 1366, height: 768 } }
const phone = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  userAgent:
    'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36',
}
const stored = (page, key) =>
  page.evaluate(
    async (key) =>
      JSON.parse((await window.__TAURI_INTERNALS__.invoke('secure_read', { key })) || 'null'),
    key,
  )
const waitStored = async (page, key, test) => {
  for (let n = 0; n < 100; n++) {
    const data = await stored(page, key)
    if (data && test(data)) return data
    await page.waitForTimeout(50)
  }
  throw Error('Expected state missing for ' + key)
}
async function bridge(page) {
  await page.addInitScript(() => {
    const native = window.__TAURI_INTERNALS__
    const invoke = native.invoke
    const callbacks = new Map(),
      listeners = new Map()
    let lastId = 1
    native.transformCallback = (cb) => {
      callbacks.set(++lastId, cb)
      return lastId
    }
    native.unregisterCallback = (id) => callbacks.delete(id)
    window.triggerPlayer = (event, payload) =>
      callbacks.get(listeners.get(event))?.({ event, payload })
    window.played = []
    native.invoke = async (command, args = {}) => {
      if (command === 'plugin:event|listen') {
        listeners.set(args.event, args.handler)
        return args.handler
      }
      if (command === 'play_media') {
        window.played.push(JSON.parse(args.progressContext))
        return
      }
      if (command === 'secure_write') {
        if (args.key === 'libraryBin' && window.rejectTrash) throw Error('Storage unavailable')
        sessionStorage.setItem('test:' + args.key, args.value)
      }
      if (command === 'secure_read' && sessionStorage.getItem('test:' + args.key) !== null)
        return sessionStorage.getItem('test:' + args.key)
      if (
        command === 'fetch_json' &&
        args.url.includes('/catalog/') &&
        sessionStorage.getItem('delayCatalog')
      ) {
        window.delayed = true
        await new Promise((resolve) => setTimeout(resolve, 3000))
        window.finished = true
      }
      if (command === 'probe_stream')
        return { status: args.url.includes('/one.') ? 'failed' : 'ready', ms: 140 }
      return invoke(command, args)
    }
  })
}
await withLocalClient(async ({ url, newPage }) => {
  const open = async (options) => {
    const { page, errors } = await newPage(options)
    page.setDefaultTimeout(5000)
    await bridge(page)
    await page.goto(url)
    await page.locator('.hero .primary').waitFor()
    return { page, errors }
  }
  const done = async (page, errors) => {
    await page.close()
    assert.deepEqual(errors, [])
  }
  {
    const { page, errors } = await open(desktop)
    const scroll = page.locator('.page-slide')
    await page.locator('.continue-card').first().waitFor()
    await scroll.evaluate((el) => (el.scrollTop = 128))
    await page.waitForFunction(() => document.documentElement.classList.contains('scrolled'))
    await scroll.evaluate((el) => (el.scrollTop = 0))
    await page.waitForFunction(() => !document.documentElement.classList.contains('scrolled'))
    const keys = (key) => page.keyboard.press(key)
    const input = page.locator('.quick-input input')
    for (let i = 0; i < 4; i++) {
      await keys('Control+f')
      await input.fill(i % 2 ? 'QA Mov ie' : 'QA Moive')
      await page.locator('#quick-results button').first().waitFor()
      assert.equal(
        await page
          .locator('#quick-results button')
          .first()
          .innerText()
          .then((s) => s.includes('QA Movie')),
        true,
      )
      const bounds = await page.locator('#quick-results').boundingBox()
      assert.ok(bounds.y + bounds.height <= 768)
      await keys('Escape')
      await input.waitFor({ state: 'detached' })
      assert.equal(await page.locator('.dock-handle').count(), 1)
    }
    await page.locator('.dock-handle').click()
    await page.locator('.home-dock .home-customize').click()
    const rows = page.locator('.home-order .section-item')
    const before = await rows.first().getAttribute('data-shelf')
    await rows.first().dragTo(rows.nth(1))
    assert.equal(await rows.nth(1).getAttribute('data-shelf'), before)
    await rows.nth(1).focus()
    await keys('Alt+ArrowDown')
    assert.equal(await rows.nth(2).getAttribute('data-shelf'), before)
    await page.locator('.home-save .primary').click()
    await waitStored(page, 'state', (s) => s.settings.homeRows?.[2].id === before)
    if (await page.locator('dialog.home-dock').count()) await keys('Escape')
    await page.locator('.hero .primary').click()
    await page.locator('.source-play').nth(1).click()
    await page.locator('.source-confirm .primary').click()
    await page.waitForFunction(() => window.played.length === 1)
    await page.locator('.source-confirm').waitFor({ state: 'detached' })
    await page.evaluate(() => window.triggerPlayer('player-search'))
    await input.waitFor()
    await keys('Escape')
    await page.locator('.nav-search:visible').click()
    await input.waitFor()
    await keys('Escape')
    await keys('Control+f')
    await input.fill('Actor One')
    await page.locator('.search-fields button').nth(2).click()
    await page.locator('#quick-results button').first().click()
    await page.locator('main.detail').waitFor()
    await keys('Control+f')
    await page.locator('.saved-query>div').first().waitFor()
    await page.locator('.saved-query header button').click()
    await page.locator('.saved-query').waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => window.played.length), 1)
    await done(page, errors)
    console.log('Search from PiP, duplicate controls, typo, actor, history, reorder OK')
  }
  {
    const { page, errors } = await open(desktop)
    await waitStored(page, 'homeSnapshot', (s) => s[0].value.catalogue.length > 0)
    await page.evaluate(() => sessionStorage.setItem('delayCatalog', '1'))
    await page.reload()
    await page.waitForFunction(() => window.delayed)
    await page.keyboard.press('Control+f')
    await page.locator('.quick-input input').fill('QA Movie 15')
    await page.locator('#quick-results button').filter({ hasText: 'QA Movie 15' }).first().waitFor()
    assert.equal(await page.evaluate(() => !!window.finished), false)
    await done(page, errors)
    console.log('Snapshot available before provider refresh OK')
  }
  {
    const { page, errors } = await open(desktop)
    await page.locator('.nav-profile:visible').click()
    await page.locator('.profile-menu button.row').first().click()
    await page
      .locator('.profile-card')
      .filter({ hasText: /Guest|Invité/ })
      .click()
    await page.locator('.guest-cinema .search-box input').fill('Movie 6')
    const poster = page.locator('.guest-cinema button').filter({ hasText: 'QA Movie 6' }).first()
    await poster.click()
    await page.locator('.guest-cinema .secondary').last().click()
    await page.locator('.guest-cinema .guest-head button').first().click()
    while (await page.locator('.guest-cinema').count()) {
      await page.locator('.guest-cinema .guest-head button').first().click()
    }
    const result = await stored(page, 'state')
    assert.equal(result.profiles.length, 2)
    assert.equal(result.library.length, 10)
    assert.equal(result.activeProfileId, 'main')
    assert.ok(!JSON.stringify(result).includes('primio-guest-'))
    await done(page, errors)
    console.log('Guest isolation OK')
  }
  async function series(page) {
    await page.keyboard.press('Control+f')
    await page.locator('.quick-input input').fill('QA Series 1')
    await page.locator('#quick-results').getByText('QA Series 1', { exact: true }).first().click()
    await page.locator('.detail-play:visible').waitFor()
  }
  {
    const { page, errors } = await open(desktop)
    const profile = page.locator('.nav-profile:visible')
    const menu = page.locator('.profile-menu button.row')
    await profile.click()
    await menu.last().click()
    await page.locator('.settings-link').filter({ hasText: 'Account and profiles' }).click()
    await page.getByText('Parental controls', { exact: false }).first().click()
    const form = page.locator('dialog.extension-sheet')
    const pin = String(Math.floor(100000 + Math.random() * 800000))
    for (const field of await form.locator('input[type=time]').all()) await field.fill('12:00')
    for (const field of await form.locator('input[type=password]').all()) await field.fill(pin)
    await form.locator('.primary').click()
    const rules = await waitStored(page, 'familyRules', (s) => s[0]?.value?.limit?.quota === 2)
    assert.equal(rules[0].value.limit.start, '12:00')
    assert.ok(!JSON.stringify(rules).includes('"' + pin + '"'))
    await page.locator('.hero .primary').waitFor()
    await page.reload()
    await page.locator('.hero .primary').waitFor()
    await profile.click()
    await menu.first().click()
    const cards = page.locator('.profile-card')
    await cards.nth(1).waitFor()
    assert.equal(await cards.count(), 2)
    await cards.nth(1).click()
    const request = page.locator('.pin-dialog')
    await request.locator('input').fill(
      pin
        .split('')
        .map((v) => (Number(v) + 1) % 10)
        .join(''),
    )
    await request.locator('button.primary').click()
    await request.locator('[role=alert]').waitFor()
    await page.keyboard.press('Escape')
    await cards.first().click()
    await series(page)
    await page.locator('.detail-trailer:visible').first().click()
    await page
      .getByText(/This rating isn.t allowed/)
      .first()
      .waitFor()
    await page.locator('.detail-play:visible').click()
    await page
      .getByText(/This rating isn.t allowed/)
      .first()
      .waitFor()
    await page.waitForTimeout(300)
    assert.equal(await page.locator('.source-play').count(), 0)
    assert.equal(await page.evaluate(() => window.played.length), 0)
    await page.keyboard.press('Escape')
    await profile.click()
    await menu.first().click()
    await cards.nth(1).click()
    await request.locator('input').fill(pin)
    await request.locator('button.primary').click()
    await waitStored(page, 'state', (s) => s.activeProfileId === 'second')
    await done(page, errors)
    console.log(
      'Parental PIN, no guest or unclassified playback after reload, authorized switch OK',
    )
  }
  {
    const { page, errors } = await open(desktop)
    await series(page)
    const remove = page.locator('.detail-save:visible')
    await page.evaluate(() => (window.rejectTrash = true))
    await remove.click()
    await page
      .getByText(/Unable to move|Could not move|Unable to add this|Couldn.t move/)
      .first()
      .waitFor()
    assert.equal(await remove.getAttribute('aria-label'), 'Remove from my list')
    await page.evaluate(() => (window.rejectTrash = false))
    await remove.click()
    await waitStored(page, 'state', (s) => !s.library.some((m) => m.id === 'qa1'))
    await page.locator('nav button').filter({ hasText: 'My list' }).first().click()
    await page.locator('.bin-trigger').click()
    const deleted = page.locator('.archive-row').filter({ hasText: 'QA Series 1' })
    await deleted.locator('.secondary').click()
    await waitStored(page, 'state', (s) => s.library.some((m) => m.id === 'qa1'))
    await waitStored(page, 'libraryBin', (s) => !s[0]?.value?.length)
    await done(page, errors)
    console.log('Failed archive leaves library intact, removal and restore OK')
  }
  {
    const { page, errors } = await open(desktop)
    await series(page)
    await page.locator('.detail-more:visible').click()
    await page.getByRole('button', { name: 'Watch as a pair' }).click()
    await page.locator('.family-control').filter({ hasText: 'QA Two' }).click()
    const rules = await waitStored(page, 'familyRules', (s) => s.length === 2)
    assert.deepEqual(rules.map((row) => row.value.duos[0].partner).sort(), ['main', 'second'])
    await page.locator('.source-play').first().waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.source-play').first().waitFor({ state: 'detached' })
    await page.locator('.detail-play:visible').click()
    await page.getByRole('button', { name: 'Continue alone' }).waitFor()
    assert.equal(await page.evaluate(() => window.played.length), 0)
    await done(page, errors)
    console.log('Reciprocal pairing and warning before solo play OK')
  }
  {
    const { page, errors } = await open(phone)
    assert.equal(await page.locator('.desktop-window-controls:visible,.tv-rail:visible').count(), 0)
    await page.locator('.mobile-access:visible').tap()
    await page.locator('.home-dock .home-customize').tap()
    const rows = page.locator('.home-order .section-item')
    const name = await rows.first().getAttribute('data-shelf')
    const start = await rows.first().locator('.drag-shelf').boundingBox(),
      end = await rows.nth(1).boundingBox()
    const touch = await page.context().newCDPSession(page)
    for (const [type, box] of [
      ['touchStart', start],
      ['touchMove', end],
      ['touchEnd', null],
    ]) {
      await touch.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: box ? [{ x: start.x + 6, y: box.y + box.height / 2 }] : [],
      })
      if (box === end) await page.locator('.home-order [data-drag-over=true]').waitFor()
    }
    await touch.detach()
    await page.waitForFunction(
      (id) => document.querySelectorAll('.home-order [data-shelf]')[1]?.dataset.shelf === id,
      name,
    )
    await page.locator('.home-save .primary').tap()
    await waitStored(page, 'state', (s) => s.settings.homeRows?.[1].id === name)
    if (await page.locator('dialog.home-dock').count()) await page.locator('.dock-close').tap()
    await page.locator('nav button').filter({ hasText: 'Explore' }).first().tap()
    await page.locator('[data-page=explore] .poster:visible').first().waitFor()
    assert.equal(
      await page
        .locator('.poster-grid:visible')
        .first()
        .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
      3,
    )
    await done(page, errors)
    console.log('Mobile touch reorder, three columns and window controls OK')
  }
})
