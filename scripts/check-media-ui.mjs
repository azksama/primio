import assert from 'node:assert/strict'
import { expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { withLocalClient } from './fixtures/benchmark.mjs'
import { goTo } from './fixtures/navigation.mjs'

const names = [
  'Horizon',
  'Studio Ciné',
  'Évasion',
  'France Actualités',
  'Prisme',
  'Panorama',
  'En scène',
]
const titles = [
  'La traversée du grand Nord',
  'Le temps des lucioles',
  'De Séoul à Tokyo',
  'Le journal de la mi-journée',
  'Les maisons du monde',
  'Retour à la mer',
  'Concert au musée',
]
const playlist =
  '#EXTM3U\n' +
  names
    .map(
      (name, i) =>
        '#EXTINF:-1 tvg-id="c' +
        i +
        '" group-title="' +
        ['Découverte', 'Cinéma', 'Voyage', 'Info'][i % 4] +
        '",' +
        name +
        '\nhttps://media.example/' +
        i +
        '.m3u8',
    )
    .join('\n')
const stamp = (d) =>
  new Date(Date.now() + d * 60000).toISOString().slice(0, 19).replace(/[-T:]/g, '') + ' +0000'
const guide =
  '<tv>' +
  names
    .map((_, i) =>
      [-1, 0, 1]
        .map((offset) => {
          const start = 50 * offset - 10 - i * 5
          return (
            '<programme channel="c' +
            i +
            '" start="' +
            stamp(start) +
            '" stop="' +
            stamp(start + 50) +
            '"><title>' +
            titles[(i + 7 + offset) % 7] +
            '</title></programme>'
          )
        })
        .join(''),
    )
    .join('') +
  '</tv>'
await withLocalClient(async ({ url, newPage }) => {
  for (const width of [390, 820, 1024, 1440]) {
    const mobile = width !== 1440
    const { page, errors } = await newPage(
      {
        viewport: { width, height: width === 1024 ? 640 : width === 820 ? 1050 : 850 },
        hasTouch: mobile,
        userAgent: mobile ? 'Mozilla/5.0 (Android 16)' : 'Primio Windows',
      },
      { language: 'fr', opening: { tablet: mobile && width >= 600, reduced: true } },
    )
    page.setDefaultTimeout(5000)
    const snap = async (label) => {
      if (process.env.PRIMIO_MEDIA_QA)
        await page.screenshot({
          path: process.env.PRIMIO_MEDIA_QA + '/' + label + '-' + width + '.png',
        })
    }
    await page.addInitScript(() => {
      const bridge = window.__TAURI_INTERNALS__,
        invoke = bridge.invoke
      const store = {}
      bridge.invoke = async (cmd, args = {}) => {
        if (cmd === 'play_media') {
          window.testPlay = { title: args.title, guest: JSON.parse(args.progressContext).guest }
          return
        }
        if (cmd === 'secure_write' && args.key === 'liveChannels') {
          store[args.key] = args.value
          return
        }
        if (cmd === 'secure_read' && args.key === 'liveChannels') return store[args.key]
        return invoke(cmd, args)
      }
    })
    await page.goto(url)
    await goTo(page, 'Explorer')
    await page.locator('.live-entry:visible').click()
    const tv = page.locator('.live-tv')
    await expect(tv).toBeVisible()
    await page.waitForTimeout(330)
    const nativeAndroid = await page.locator('html.native-android').count()
    const navigation = page.locator('.cinema-nav')
    if (mobile || nativeAndroid) {
      await expect(navigation).toBeHidden()
      const box = await page.locator('.live-main .back-button').boundingBox()
      assert.ok(
        box && box.y < 40,
        'Direct must use its own header without blank space for the global menu',
      )
    } else await expect(navigation).toBeVisible()
    await snap('empty')
    await tv
      .locator('input[type=file]')
      .first()
      .setInputFiles({ name: 'tv.m3u', mimeType: 'audio/x-mpegurl', buffer: Buffer.from(playlist) })
    await expect(tv.locator('.live-row')).toHaveCount(names.length)
    await page.locator('.live-manage').click()
    await tv
      .locator('input[type=file]')
      .last()
      .setInputFiles({ name: 'guide.xml', mimeType: 'text/xml', buffer: Buffer.from(guide) })
    await expect(tv.locator('progress')).toHaveCount(names.length)
    await tv.locator('.live-star').first().click()
    await expect(tv.locator('.live-star').first()).toHaveAttribute('aria-pressed', 'true')
    if (mobile || nativeAndroid) await expect(navigation).toBeHidden()
    const search = tv.locator('.live-search input')
    const fits = await search.evaluate((input) => {
      const probe = document.createElement('canvas').getContext('2d')
      probe.font = getComputedStyle(input).font
      return probe.measureText(input.placeholder).width + 16 <= input.clientWidth
    })
    assert.ok(fits, 'The channel search hint must fit alongside the native clear button')
    await snap('guide')
    await tv.locator('.live-next').first().click()
    await page.locator('.live-detail button[aria-pressed=false]').first().click()
    await expect(page.locator('.live-detail button[aria-pressed=true]')).toBeVisible()
    await snap('program')
    await page.keyboard.press('Escape')
    await tv.locator('.chips button').nth(1).click()
    await expect(tv.locator('.live-row')).toHaveCount(1)
    await tv.locator('.live-channel').click()
    await expect
      .poll(() => page.evaluate(() => window.testPlay))
      .toEqual({ title: names[0], guest: true })
    await page.locator('.live-main .back-button').click()
    await expect(navigation).toBeVisible()
    await goTo(page, 'Ma liste')
    await page.locator('main:visible .queue-start').last().click()
    const queue = page.locator('.movie-queue')
    await expect(queue).toBeVisible()
    const top = queue.locator('li strong').first(),
      original = await top.innerText()
    await queue
      .locator('li')
      .first()
      .getByRole('button', { name: /Descendre/ })
      .click()
    await expect(top).not.toHaveText(original)
    await page.waitForTimeout(220)
    await snap('queue')
    await page.keyboard.press('Escape')
    await goTo(page, 'Paramètres')
    await page
      .getByRole('button', { name: /^Options Apparence/ })
      .first()
      .click()
    await page.locator('.media-backup-open').click()
    await page.locator('.media-extra h2').scrollIntoViewIfNeeded()
    await page.waitForTimeout(250)
    await snap('backup')
    assert.deepEqual(errors, [])
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    )
    console.log('PASS', width, 'playlist, guide, favorites, reminder, playback, queue, options')
    await page.close()
  }
})
