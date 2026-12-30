import assert from 'node:assert/strict'
import { expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { withLocalClient } from './fixtures/benchmark.mjs'
import { goTo } from './fixtures/navigation.mjs'

await withLocalClient(async ({ url, newPage }) => {
  for (const [width, height, reduced] of [[390,844,false],[390,844,true],[820,1180,false],[1440,900,false],[844,390,true]]) {
    const mobile = width < 1000
    const { page, errors } = await newPage({
      viewport: { width, height }, hasTouch: mobile, userAgent: mobile ? 'Mozilla/5.0 (Android 16)' : 'Primio Windows',
    }, { opening: { tablet: Math.min(width, height) >= 600, reduced } })
    page.setDefaultTimeout(7500)
    await page.addInitScript(() => {
      const bridge = window.__TAURI_INTERNALS__
      const invoke = bridge.invoke
      window.actions = []
      const gate = new Promise(resolve => { window.completeSources = resolve })
      bridge.invoke = async (command, args = {}) => {
        if (['play_media','download_start'].includes(command)) window.actions.push(command)
        if (command === 'fetch_json' && args.url.includes('/stream/')) await gate
        if (command === 'fetch_json' && args.url.includes('/catalog/') && /zephyr/i.test(args.url)) {
          await new Promise(resolve => setTimeout(resolve, 1000))
          return { metas: [] }
        }
        return invoke(command, args)
      }
    })
    await page.goto(url)
    await goTo(page, 'My list')
    await page.locator('main:visible').getByRole('button', { name: 'QA Movie 0', exact: true }).first().click()
    await page.locator('.detail-play:visible, .mobile-play:visible').first().click()
    const dialog = page.locator('dialog.source-dialog')
    const filters = dialog.locator('.source-adjust')
    await expect(filters).toBeVisible()
    await dialog.evaluate(el => Promise.all(el.getAnimations().map(anim => anim.finished)))
    const center = async locator => {
      const { x, y, width, height } = await locator.boundingBox()
      return [x + width / 2, y + height / 2]
    }
    const original = await center(filters)
    await page.evaluate(() => window.completeSources())
    await expect(dialog.locator('.source-play')).toHaveCount(6)
    const resolved = await center(filters)
    assert.ok(Math.hypot(...original.map((v, i) => v - resolved[i])) <= 1, JSON.stringify({ width, original, resolved }))
    if (mobile) await page.touchscreen.tap(...original)
    else await page.mouse.click(...original)
    await expect(filters).toHaveAttribute('aria-expanded', 'true')
    assert.deepEqual(await page.evaluate(() => window.actions), [])
    await filters.click()
    const target = dialog.locator('.source-play').filter({ hasText: '720p' }).first()
    await page.keyboard.press('Tab')
    await target.scrollIntoViewIfNeeded()
    const point = await center(target)
    if (mobile) await page.touchscreen.tap(...point)
    else await page.mouse.click(...point)
    await expect(target).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.locator('.source-confirm .primary')).toContainText('720p')
    assert.deepEqual(await page.evaluate(() => window.actions), [])
    if (process.env.PRIMIO_QA_OUT) await page.screenshot({path:process.env.PRIMIO_QA_OUT+'/picker-'+width+'.png'})
    await page.keyboard.press('Escape')
    await goTo(page, 'Explore')
    const filtersBar = page.locator('.explorer-filters')
    await expect(filtersBar).toContainText(/Catalog/)
    await expect(filtersBar).toContainText('Genre')
    const input = page.locator('.search-box input')
    const options = page.locator('.search-suggestions [role=option]')
    await input.fill('QA')
    await expect(options.first()).toBeVisible()
    await input.fill('Zephyr')
    assert.equal(await options.count(), 0)
    await input.press('Enter')
    await expect(page.locator('.detail-play')).toHaveCount(0)
    await input.fill('QA')
    await expect(options.first()).toBeVisible()
    await input.press('ArrowDown')
    await expect(options.first()).toHaveAttribute('aria-selected', 'true')
    await input.press('Escape')
    await expect(options).toHaveCount(0)
    await input.fill('Q')
    await input.fill('QA')
    await expect(options.first()).toBeVisible()
    await input.press('ArrowDown')
    await input.press('Enter')
    await expect(page.locator('.detail-play')).toBeVisible()
    await page.keyboard.press('Escape')
    await goTo(page, 'Settings')
    await page.getByRole('button', { name: 'Options Appearance and navigation' }).click()
    await expect(page.locator('.conversation-launch')).toHaveCount(0)
    const toggle = page.getByRole('switch', { name: 'Show titles and dates' })
    const checked = await toggle.getAttribute('aria-checked')
    assert.ok((await toggle.boundingBox()).height >= 44)
    await toggle.click({position:{ x:14, y:22 }})
    await expect(toggle).toHaveAttribute('aria-checked', String(checked !== 'true'))
    await toggle.press('Space')
    await expect(toggle).toHaveAttribute('aria-checked', checked)
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({width,height,reduced,original,resolved}))
    await page.close()
  }
})
