import assert from 'node:assert/strict'
import { expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { checkControls } from './fixtures/controls.mjs'
import { withLocalClient } from './fixtures/benchmark.mjs'
import { goTo } from './fixtures/navigation.mjs'

await withLocalClient(async ({ url, newPage }) => {
  for (const width of [390, 820, 1280, 1440]) {
    const mobile = width !== 1440 || process.env.PRIMIO_ANDROID_QA_BUNDLE === '1'
    const { page, errors } = await newPage(
      {
        viewport: { width, height: width === 820 ? 1180 : 844 },
        hasTouch: mobile,
        userAgent: mobile ? 'Mozilla/5.0 (Android 16)' : 'Primio Windows',
      },
      { language: 'fr', opening: { tablet: width > 600 && mobile, reduced: true } },
    )
    page.setDefaultTimeout(7500)
    const snap = async (name) => {
      if (process.env.PRIMIO_LUMIO_QA)
        await page.screenshot({
          path: process.env.PRIMIO_LUMIO_QA + '/' + name + '-' + width + '.png',
        })
    }
    await page.route('https://mylumio.tv/api/moteur/v/*/static/assets/**', (route) =>
      route.fulfill({ path: 'apps/client/public/avatars/01.jpg', contentType: 'image/jpeg' }),
    )
    await page.route('https://images.metahub.space/poster/small/tt1234567/img', (route) =>
      route.fulfill({ status: 404 }),
    )
    await page.route('https://live.metahub.space/poster/small/tt1234567/img', (route) =>
      route.fulfill({ path: 'apps/client/public/avatars/03.jpg', contentType: 'image/jpeg' }),
    )
    const images = []
    await page.route('https://image.tmdb.org/t/p/**', (route) => {
      const path = new URL(route.request().url()).pathname
      images.push(path)
      return path.includes('/original/')
        ? route.fulfill({ path: 'apps/client/public/avatars/03.jpg', contentType: 'image/jpeg' })
        : route.fulfill({ status: 404 })
    })
    await page.addInitScript(() => {
      const bridge = window.__TAURI_INTERNALS__
      const invoke = bridge.invoke
      const tile = {
        id: 'netflix',
        nom: 'Netflix',
        cat: 'lc.top.netflix.movie',
        image:
          'https://mylumio.tv/api/moteur/v/abcd/static/assets/plateformes/netflix/signature/vignette.webp',
      }
      window.lines = []
      bridge.invoke = async (command, args = {}) => {
        if (command === 'secure_read' && args.key === 'state') {
          const s = JSON.parse(await invoke(command, args))
          s.addons[0].url = 'https://mylumio.tv/test/manifest.json'
          for (const p of [s, ...s.profiles]) {
            p.library.unshift(
              ...['A', 'B'].map((id) => ({
                id: 'voyage' + id,
                type: 'movie',
                name: 'Voyages : ' + id,
                poster: '/avatars/02.jpg',
              })),
            )
            p.collections = [{ id: 'choice', name: 'Weekend', items: ['["movie","voyageA"]'] }]
            p.settings.homeRows = [{ id: 'lumio', hidden: false, banner: false }]
          }
          return JSON.stringify(s)
        }
        if (command === 'fetch_json' && args.url === 'https://mylumio.tv/test/manifest.json') {
          return { ...(await invoke(command, args)), id: 'tv.lumio', name: 'Lumio' }
        }
        if (command === 'provider_request') {
          if (args.operation === 'lumioLibrary')
            return {
              collections: [
                { id: 'plateformes', nom: 'Plateformes', image: tile.image, tuiles: [tile] },
              ],
            }
          if (args.operation === 'lumioCollection')
            return {
              large: true,
              tuiles: [
                {
                  ...tile,
                  lignes: [
                    { nom: 'Films', d: { src: { cat: tile.cat } } },
                    { nom: 'Séries', d: { src: { cat: 'lc.top.netflix.series' } } },
                  ],
                },
              ],
            }
          if (args.operation === 'lumioLine') {
            const cat = args.body.cat
            window.lines.push(cat)
            const type = cat.split('.').at(-1)
            if (type === 'series' && window.lines.length === 2) throw Error('Unavailable')
            return {
              lignes: [
                {
                  metas: [
                    {
                      type,
                      id: 'tmdb:123',
                      name: type + ' A',
                      poster: 'https://image.tmdb.org/t/p/original/test.jpg',
                    },
                    {
                      type,
                      id: 'tmdb:124',
                      name: type + ' B',
                      poster: '/missing.jpg',
                      background: '/avatars/02.jpg',
                    },
                    {
                      type,
                      id: 'tmdb:125',
                      name: type + ' C',
                      poster: 'https://images.metahub.space/poster/small/tt1234567/img',
                    },
                    ...Array.from({ length: 28 }, (_, i) => ({
                      type,
                      id: 'tmdb:' + (200 + i),
                      name: type + ' ' + i,
                      poster: '/avatars/02.jpg',
                    })),
                  ],
                },
              ],
            }
          }
        }
        return invoke(command, args)
      }
    })
    await page.goto(url)
    const shelf = page.locator('section.lumio')
    const collection = page.locator('main.lumio-page:visible')
    const platforms = shelf.getByRole('button', { name: 'Plateformes', exact: true })
    if (mobile) await platforms.tap()
    else await platforms.click()
    const netflix = collection.getByRole('button', { name: 'Netflix', exact: true })
    await netflix.locator('img').evaluate((img) => img.decode())
    assert.equal(await page.locator('dialog[open]').count(), 0)
    await collection.locator('.lumio-search input').fill('Absent')
    await collection.getByText('Aucun résultat').waitFor()
    await collection.locator('.lumio-search input').fill('netfl')
    assert.ok(
      await netflix.evaluate((el) => {
        const art = el.querySelector('.lumio-art'),
          label = el.querySelector('strong')
        return (
          parseFloat(getComputedStyle(art).borderRadius) > 0 &&
          label.getBoundingClientRect().top >= art.getBoundingClientRect().bottom
        )
      }),
    )
    await netflix.click()
    const cards = collection.locator('.poster')
    await cards.nth(1).waitFor()
    await checkControls(collection.locator('.lumio-actions .queue-start'))
    await collection.locator('.lumio-actions .queue-start').click()
    await page.locator('.movie-queue header button').click()
    await cards.nth(1).locator('img[src="/avatars/02.jpg"]').waitFor()
    await cards.first().locator('.image-ready').waitFor()
    await cards.nth(2).locator('img.image-ready[src*="live.metahub.space"]').waitFor()
    assert.ok(images.some((p) => p.includes('original/')))
    await snap('fallback')
    await collection.getByRole('button', { name: 'Séries', exact: true }).click()
    await collection.getByRole('button', { name: 'Réessayer' }).click()
    await collection.locator('[aria-label="series A"]').waitFor()
    const deep = collection.locator('[aria-label="series 18"]')
    const scrollTop = () =>
      page.evaluate(
        () =>
          (document.querySelector('.desktop .page-slide') ?? document.scrollingElement).scrollTop,
      )
    await deep.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    const offset = await scrollTop()
    assert.ok(offset > 100)
    await deep.focus()
    await deep.press('Enter')
    await page.locator('.detail-play').waitFor()
    await page.keyboard.press('Escape')
    await deep.waitFor()
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'series 18')
    assert.ok(Math.abs((await scrollTop()) - offset) < 3)
    await deep.click()
    await page.locator('.detail-play').waitFor()
    if (mobile) {
      assert.equal(await page.locator('.cinema-nav[data-page=detail]').isVisible(), false)
      await snap('tablet')
      await page.locator('.detail-toolbar .back-button').tap()
    } else await page.locator('.cinema-nav .nav-back').click()
    await deep.waitFor()
    assert.ok(Math.abs((await scrollTop()) - offset) < 3)
    assert.equal(await collection.locator('.lumio-lines [aria-pressed=true]').innerText(), 'Séries')
    await collection.getByRole('button', { name: 'Films', exact: true }).click()
    await collection.locator('[aria-label="movie A"]').waitFor()
    assert.equal(await page.evaluate(() => window.lines.length), 3)
    await page.keyboard.press('Escape')
    await netflix.waitFor()
    assert.equal(await collection.locator('.lumio-search input').inputValue(), 'netfl')
    await collection.locator('.back-button').click()
    await goTo(page, 'Explorer')
    await page.locator('.search-filter-toggle').click()
    const fields = page.locator('.discovery-controls input')
    for (const [index, value] of ['1994', '2026', '8,5', '115'].entries()) {
      const field = fields.nth(index)
      await field.click()
      await field.pressSequentially(value)
      assert.equal(await field.inputValue(), value)
      await field.press('Tab')
      assert.equal(await field.inputValue(), value.replace(',', '.'))
    }
    await page.getByRole('button', { name: 'Réinitialiser', exact: true }).click()
    assert.equal(await fields.first().inputValue(), '')
    await page.locator('.explorer-filters .choice').first().locator('button').first().click()
    const field = page.locator('.choice-search:visible')
    await field.click()
    await field.pressSequentially('lumio')
    assert.ok(
      (await page.locator('.choice-options:visible button').allInnerTexts()).every((s) =>
        s.includes('Lumio'),
      ),
    )
    await field.press('Enter')
    assert.equal(await field.count(), 0)
    await page.locator('.type-chips button').last().click()
    await page.locator('main:visible .poster').first().waitFor()
    await goTo(page, 'Ma liste')
    await page.locator('.collection-covers button').filter({ hasText: 'Weekend' }).click()
    const universe = page.locator('.universes').getByRole('button', { name: /Voyages/ })
    await universe.click()
    await page.locator('dialog.universe-route').waitFor()
    const actions = page.locator('.universe-actions')
    await checkControls(actions.locator('button'))
    await actions.locator('.queue-start').click()
    await expect(page.locator('.movie-queue li')).toHaveCount(2)
    await page.keyboard.press('Escape')
    await expect(page.locator('dialog.universe-route')).toBeVisible()
    await page.keyboard.press('Escape')
    assert.deepEqual(errors, [])
    console.log('OK', width, 'Lumio, covers, navigation, keyboard, anime, universes')
    await page.close()
  }
})
