import assert from 'node:assert/strict'
import { withLocalClient } from './fixtures/benchmark.mjs'

await withLocalClient(async ({ url, newPage }) => {
  for (const [width, height, tv] of [
    [390, 844, false],
    [960, 540, true],
    [1440, 900, false],
  ]) {
    const mobile = width < 600
    const { page, errors } = await newPage(
      {
        viewport: { width, height },
        hasTouch: mobile,
        userAgent: tv
          ? 'Mozilla/5.0 (Linux; Android 16; Android TV)'
          : mobile
            ? 'Mozilla/5.0 (Linux; Android 16; Mobile)'
            : 'Primio Windows',
      },
      { tv, language: 'fr' },
    )
    page.setDefaultTimeout(7500)
    await page.addInitScript(() => {
      const bridge = window.__TAURI_INTERNALS__
      const original = bridge.invoke
      window.lumioChecks = []
      bridge.invoke = async (command, args = {}) => {
        if (command === 'provider_request' && args.operation.startsWith('lumio')) {
          window.lumioChecks.push(args.operation)
          if (args.operation === 'lumioLogin') return { user: 'qa', token: 'fixture' }
          if (args.operation === 'lumioViews')
            return { Items: [{ Id: 'root', Name: 'Plateformes', Type: 'Folder', ImageTags: {} }] }
          if (args.operation === 'lumioItems') {
            if (args.body.id === 'root')
              return { Items: [{ Id: 'folder', Name: 'Studio QA', Type: 'BoxSet', ImageTags: {} }] }
            return {
              Items: [
                {
                  Id: 'title',
                  Name: 'Film privé',
                  Type: 'Movie',
                  ProviderIds: { Imdb: 'tt1000001' },
                  ImageTags: {},
                },
              ],
            }
          }
          if (args.operation === 'lumioImage') throw Error('Missing artwork')
        }
        const data = await original(command, args)
        if (command === 'fetch_json' && args.url === 'https://qa.example/manifest.json') {
          return {
            ...data,
            id: 'tv.lumio',
            name: 'Lumio',
            catalogs: [
              { type: 'movie', id: 'movie', name: 'Le Top 10 du jour' },
              { type: 'series', id: 'series', name: 'Les derniers ajouts' },
              { type: 'movie', id: 'movie2', name: 'Sagas · Fiction', showInHome: false },
            ],
          }
        }
        return data
      }
    })
    await page.goto(url)
    const shelf = page.locator('section.lumio')
    const tile = shelf.getByRole('button', { name: 'Parcourir par thème' })
    await tile.scrollIntoViewIfNeeded()
    const snap = async (name) => {
      if (process.env.PRIMIO_LUMIO_QA)
        await page.screenshot({
          path: process.env.PRIMIO_LUMIO_QA + '/' + name + '-' + width + '.png',
        })
    }
    await snap('lumio')
    if (tv) {
      await tile.focus()
      await page.keyboard.press('ArrowRight')
      assert.equal(await page.locator(':focus').innerText(), 'Le Top 10 du jour')
      await page.keyboard.press('ArrowLeft')
      await page.keyboard.press('Enter')
    } else if (mobile) await tile.tap()
    else await tile.click()
    const collection = page.locator('main.lumio-page:visible')
    await collection.getByRole('button', { name: 'Décennies', exact: true }).click()
    await collection.getByRole('button', { name: '1990', exact: true }).click()
    await collection.locator('.poster').first().waitFor()
    await collection.locator('.poster img').first().waitFor({ state: 'attached' })
    await collection
      .locator('.poster img')
      .first()
      .evaluate((img) => img.decode().catch(() => {}))
    await snap('lumio-detail')
    await collection.locator('.poster').first().click()
    await page.locator('.detail-play').waitFor()
    assert.deepEqual(await page.evaluate(() => window.lumioChecks), [])
    await page.reload()
    await shelf.getByRole('button', { name: 'Sagas', exact: true }).click()
    await collection.getByRole('button', { name: 'Fiction', exact: true }).click()
    await collection.locator('.poster').first().waitFor()
    await page.keyboard.press('Escape')
    await collection.getByRole('button', { name: 'Fiction', exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await collection.waitFor({ state: 'hidden' })
    assert.deepEqual(await page.evaluate(() => window.lumioChecks), [])
    await shelf.getByRole('button', { name: 'Collections privées' }).click()
    const setup = page.locator('dialog.lumio-setup')
    await setup.locator('[name=server]').fill('https://lumio.example')
    await setup.locator('[name=password]').fill('sample')
    await setup.getByRole('button', { name: 'Connecter', exact: true }).click()
    await shelf.getByRole('button', { name: 'Plateformes' }).click()
    await collection.getByRole('button', { name: 'Studio QA' }).click()
    await collection.getByRole('button', { name: 'Film privé' }).click()
    await page.locator('.detail-play').waitFor()
    assert.equal(
      await page.evaluate(() => window.lumioChecks.filter((x) => x === 'lumioLogin').length),
      1,
    )
    assert.deepEqual(errors, [])
    console.log('Lumio OK', width)
    await page.close()
  }
})
