import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'

const browser = await chromium.launch()
try {
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: width < 600, ...(width<600?{userAgent:'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36'}:{}) })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(7500)
    await prepareDiscoveryFixtures(page)
    await page.addInitScript(() => {
      const bridge = window.__TAURI_INTERNALS__
      const invoke = bridge.invoke
      bridge.invoke = async (command, args = {}) => {
        if (command === 'secure_read' && args.key === 'metadataCredentials')
          return JSON.stringify({ 'tmdb:local': 'fixture' })
        if (command === 'provider_request' && args.operation === 'tmdb') {
          if (args.body.path === 'search/person')
            return { results: [{ name: args.body.params.query, id: 20 }] }
          if (args.body.path === 'person/20')
            return {
              biography: 'Fixture biography '.repeat(28) + 'Conclusion',
              combined_credits: {
                cast: [
                  {
                    id: 2,
                    media_type: 'movie',
                    title: 'Fixture movie',
                    release_date: '1991-04-04',
                  },
                ],
              },
            }
        }
        return invoke(command, args)
      }
    })
    const check = async (name) => {
      if (process.env.PRIMIO_QA_OUT)
        await page.screenshot({
          path: process.env.PRIMIO_QA_OUT + '/' + name + '-' + width + '.png',
        })
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth + 1 &&
            [...document.querySelectorAll('dialog[open]')].every(
              (d) => d.scrollWidth <= d.clientWidth + 1,
            ),
        ),
      ).toBeTruthy()
    }
    await page.goto(process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:1420')
    await page.locator(width<600?'.mobile-access':'.dock-handle').click()
    await page.locator('.home-dock .home-customize').click()
    const editor = page.locator('dialog.home-editor')
    const rows = editor.locator('.section-item')
    await expect(rows).toHaveCount(6)
    await rows.nth(1).click()
    await editor.locator('input[type=text]').fill('My picks')
    await editor.locator('.section-fields button').first().click()
    await expect(rows.first()).toContainText('My picks')
    if(width<600)await editor.locator('.section-back').click()
    await editor.locator('.home-add').click()
    const picker = page.locator('dialog.home-picker')
    await picker.locator('input').fill('anime')
    await picker.locator('.home-add-row').first().click()
    await expect(rows).toHaveCount(7)
    await editor.locator('input[type=checkbox]').last().check()
    await check('editor')
    await editor.locator('.primary').click()
    await expect(page.locator('.shelf:visible h2').first()).toHaveText('My picks')
    await expect(page.locator('.hero h1')).toContainText('Anime')
    await page.keyboard.press('Control+k')
    const input = page.locator('dialog.quick-search input')
    await input.fill('QA Anime 11')
    await expect(page.locator('#quick-results [aria-selected=true]')).toContainText('QA Anime 11')
    await input.press('Enter')
    await expect(input).toHaveCount(0)
    await expect(page.locator('.feature-detail')).toBeVisible()
    if(width<600) await page.locator('.detail-more:visible').first().click()
    await page.locator('.watch-controls .personal-score:not(.reviews-toggle)').click()
    await check('rating')
    await page.locator('.score-values button').nth(8).click()
    await expect(page.locator('.watch-controls .personal-score:not(.reviews-toggle)')).toHaveText('9/10')
    await check('detail')
    await expect(page.locator('.reviews-pane')).toHaveCount(0)
    await page.locator('.reviews-toggle').click()
    await expect(page.locator('.reviews-pane')).toBeVisible()
    await page.locator('.section-main').click()
    await expect(page.locator('.reviews-pane')).toHaveCount(0)
    await page.locator('.shuffle-episode').click()
    await expect(page.locator('.shuffle-dialog input')).toBeChecked()
    await page.locator('.shuffle-dialog input').uncheck()
    await check('shuffle')
    await page.keyboard.press('Escape')
    await page.locator('.episode-options').first().click()
    await page.locator('dialog .personal-score').click()
    await page.locator('.score-values button').nth(7).click()
    await expect(page.locator('.episode-rating').first()).toContainText('8/10')
    await expect(page.locator('.episode-detail-dialog')).toHaveCount(0)
    await page.locator('.section-about').click()
    await page.locator('.person-link').first().click()
    await expect(page.locator('dialog.person-sheet')).toContainText('Fixture biography')
    await expect(page.locator('.credit-grid')).toContainText('Fixture movie')
    await expect(page.locator('dialog.person-sheet')).not.toContainText('Conclusion')
    await check('actor')
    await page.locator('dialog.person-sheet button[aria-expanded]').click()
    await expect(page.locator('dialog.person-sheet')).toContainText('Conclusion')
    await page.keyboard.press('Escape')
    expect(errors).toEqual([])
    console.log(
      'PASS profile customization, title and episode ratings, shuffle and filmography',
      width,
    )
    await page.close()
  }
} finally {
  await browser.close()
}
