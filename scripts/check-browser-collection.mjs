import { strict as assert } from 'node:assert'
import { withLocalClient } from './fixtures/benchmark.mjs'
await withLocalClient(async ({ url, newPage }) => {
  const { page, errors } = await newPage(
    { viewport: { width: 1250, height: 840 } },
    { link: 'primio://collect?type=movie&year=1995&name=QA+Movie+15' },
  )
  page.setDefaultTimeout(5000)
  await page.goto(url)
  const dialog = page.locator('dialog.browser-collection')
  await dialog.waitFor()
  const stored = () =>
    page.evaluate(async () =>
      JSON.parse(await window.__TAURI_INTERNALS__.invoke('secure_read', { key: 'state' })),
    )
  const has = (s) => s.library.some((m) => m.id === 'qa15')
  assert.equal(has(await stored()), false)
  await dialog.locator('form button').click()
  await dialog.locator('.collect-list button').filter({ hasText: 'QA Movie 15' }).first().click()
  await dialog.locator('.collect-targets button').last().click()
  await dialog.locator('input').fill('Voyage')
  assert.equal(has(await stored()), false)
  await dialog.locator('.primary').click()
  let next = await stored()
  for (let n = 0; n < 80 && !next.collections?.some((c) => c.name === 'Voyage'); n++) {
    await page.waitForTimeout(50)
    next = await stored()
  }
  assert.equal(has(next.profiles.find((p) => p.id === 'second')), false)
  assert.ok(has(next))
  assert.equal(next.library.filter((m) => m.id === 'qa15').length, 1)
  assert.deepEqual(next.collections.find((c) => c.name === 'Voyage').items, [
    JSON.stringify(['movie', 'qa15']),
  ])
  assert.deepEqual(errors, [])
  console.log('Confirmation, profile library and collection OK')
})
