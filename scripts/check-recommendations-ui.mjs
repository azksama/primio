import assert from 'node:assert/strict'
import { expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { withLocalClient } from './fixtures/benchmark.mjs'

await withLocalClient(async ({ url, newPage }) => {
  for (const width of [1024, 390, 1440, 600, 768, 820, 960, 1280, 360, 320]) {
    const android = width !== 1440 || process.env.PRIMIO_ANDROID_QA_BUNDLE === '1'
    const tablet = android && width >= 600
    const height = width === 820 ? 1180 : 844
    const { page, errors } = await newPage(
      {
        viewport: { width, height },
        hasTouch: android,
        userAgent: android ? 'Mozilla/5.0 (Android 16)' : 'Primio Windows',
      },
      { language: 'fr', opening: { tablet, reduced: true } },
    )
    page.setDefaultTimeout(5000)
    const snap = async (name) => {
      if (process.env.PRIMIO_QA_OUT)
        await page.screenshot({
          path: process.env.PRIMIO_QA_OUT + '/' + name + '-' + width + '.png',
        })
    }
    const activate = (target) => (android ? target.tap() : target.click())
    await page.goto(url)
    await page.locator('.hero .primary').waitFor()
    await page
      .locator('main:visible')
      .evaluate((m) => m.lastElementChild.scrollIntoView({ block: 'end' }))
    const row = page.locator('.for-you').first()
    const filters = row.locator('.recommendation-filters')
    const card = row.locator('.recommendation-item').first()
    const score = card.locator('.taste-match')
    await score.waitFor()
    await row.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await card.locator('img.image-ready').first().waitFor()
    await snap('recommendations')
    await expect(row.locator('.chat-action,.time-budget,.recommendation-moods')).toHaveCount(0)
    await expect(score).toHaveText(/^\d{1,3}%$/)
    await expect(score).toHaveCSS('color', 'rgb(255, 206, 88)')
    await expect(score).toHaveCSS('text-shadow', 'none')
    await expect(score).toHaveCSS('box-shadow', 'none')
    await expect(score).toHaveCSS('border-radius', '50%')
    await expect(score).toHaveCSS('backdrop-filter', /blur/)
    const heading = await row.locator('h2').boundingBox()
    const filter = await filters.boundingBox()
    assert.ok(filter.x - (heading.x + heading.width) >= 12 && filter.x + filter.width <= width)
    const more = card.locator('.recommendation-more')
    const dots = await more.boundingBox(),
      badge = await score.boundingBox()
    assert.ok(badge.x + badge.width < dots.x && Math.abs(badge.y - dots.y) < 6)
    const menu = page.locator('dialog.recommendation-menu')
    const checkMenu = async () => {
      await menu.waitFor()
      const box = await menu.boundingBox()
      assert.ok(
        box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height,
        JSON.stringify({ width, height, box }),
      )
    }
    if ([1024, 390, 1440].includes(width)) {
      await activate(filters)
      await checkMenu()
      await snap('filters')
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
      await expect(filters).toBeFocused()
      await activate(filters)
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      await expect(filters).toHaveAccessibleName(/Plus sombre/)
      await activate(filters)
      await activate(menu.locator('.duration-choice'))
      await activate(menu.getByText('90 min', { exact: true }))
      await expect(filters).toHaveAccessibleName(/90 min/)
      await activate(filters)
      await activate(menu.locator('.duration-choice'))
      await activate(menu.getByText('Sans limite', { exact: true }))
      await activate(filters)
      await activate(menu.getByText('Même ambiance'))
      await activate(more)
      await checkMenu()
      await snap('options')
      await expect(menu.locator('button')).toHaveCount(3)
      await activate(menu.getByText('Pourquoi ce titre ?'))
      await expect(page.locator('dialog.why')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.locator('dialog.why')).toHaveCount(0)
      await expect(more).toBeFocused()
      for (const action of ['Pas maintenant', 'Pas intéressé']) {
        const original = await more.getAttribute('aria-label')
        await activate(more)
        await activate(menu.getByText(action))
        const hidden = row.getByRole('button', { name: original, exact: true })
        await expect(hidden).toHaveCount(0)
        await expect(row.getByText('Annuler')).toBeFocused()
        await activate(row.getByText('Annuler'))
        await expect(hidden).toHaveCount(1)
        await expect(hidden).toBeFocused()
      }
    }
    // Hold the person sheet until we have checked the first frame of the credits.
    let releaseLinks
    const holdLinks = new Promise(resolve => { releaseLinks = resolve })
    await page.route('**/assets/person-sheet-*.js', async route => {
      await holdLinks
      await route.fallback()
    })
    await activate(card.locator('.poster'))
    const detail = page.locator('.feature-detail')
    await detail.locator('.detail-play').waitFor()
    await detail.locator('.detail-trailer').waitFor()
    if (tablet && await page.locator('html.native-android').count()) {
      const gap = await detail.evaluate(el => el.querySelector('.detail-copy > :first-child').getBoundingClientRect().top -
        el.querySelector('.detail-toolbar .back-button').getBoundingClientRect().bottom)
      assert.ok(gap >= 32, 'No space below Back on tablet: '+width+' ('+gap+'px)')
    }
    const credits = detail.locator('.content-credits')
    try {
      await expect(credits).toContainText('QA Director')
      await expect(credits).toContainText('QA Actor One, QA Actor Two')
    } finally {
      releaseLinks()
    }
    await expect(credits.locator('.person-link').first()).toBeVisible()
    await snap('detail')
    if (android) await expect(page.locator('.cinema-nav[data-page=detail]')).not.toBeVisible()
    if (tablet || !android) {
      const actions = detail.locator('.detail-actions')
      await expect(
        actions.locator('.detail-save + .detail-more + .detail-trailer .trailer-disc'),
      ).toBeVisible()
      await expect(actions.locator('.detail-trailer')).toHaveText('Bande-annonce')
      const controls = detail.locator('.detail-sections .watch-controls')
      for (const name of ['status-choice', 'share-title', 'personal-score', 'reviews-toggle'])
        await expect(controls.locator('.' + name)).toBeVisible()
      await expect(
        detail.locator('.detail-toolbar .detail-more,.detail-toolbar .detail-trailer'),
      ).toHaveCount(0)
      const bounds = await detail.evaluate((el) => {
        const rect = (selector) => el.querySelector(selector).getBoundingClientRect()
        const trailer = rect('.detail-trailer'),
          more = rect('.detail-more'),
          controls = rect('.watch-controls')
        const nav = el.querySelector('.detail-sections nav')
        return [
          trailer.x - more.right,
          Math.abs(trailer.y + trailer.height / 2 - (more.y + more.height / 2)),
          rect('.detail-actions').right - trailer.right,
          rect('.detail-sections').right - controls.right,
          nav.scrollWidth - nav.clientWidth,
          el.scrollWidth - el.clientWidth,
        ]
      })
      console.log('Fiche', width, bounds)
      assert.ok(
        bounds[0] >= 0 && bounds[1] < 3 && Math.abs(bounds[2]) < 3 && Math.abs(bounds[3]) < 3,
      )
      assert.ok(bounds[4] <= 1 && bounds[5] <= 1)
      await activate(actions.locator('.detail-more'))
      await expect(page.locator('dialog.detail-options')).toBeVisible()
      await expect(page.locator('dialog.detail-options .watch-controls')).toHaveCount(0)
      await page.keyboard.press('Escape')
    } else {
      await expect(detail.locator('.detail-toolbar .detail-more')).toBeVisible()
      await expect(detail.locator('.detail-toolbar .detail-trailer')).toBeVisible()
      await expect(detail.locator('.watch-controls')).toHaveCount(0)
    }
    if (width === 1024 || width === 390) {
      await page.setViewportSize({ width: 1024, height: 520 })
      await expect(detail.locator('.detail-actions .detail-more')).toHaveCount(tablet ? 1 : 0)
      await page.setViewportSize({ width: 390, height: 820 })
      await expect(detail.locator('.detail-toolbar .detail-more')).toBeVisible()
    }
    assert.deepEqual(errors, [])
    await page.close()
    console.log('Pour vous et fiche OK', width)
  }
})
