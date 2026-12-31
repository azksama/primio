import { strict as assert } from 'node:assert'
import { withLocalClient } from './fixtures/benchmark.mjs'

await withLocalClient(async ({ url, newPage }) => {
  for (const advertised of [true, false]) {
    const { page, errors } = await newPage({
      viewport: { width: 390, height: 844 },
      userAgent:
        'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36',
    })
    await page.addInitScript((advertised) => {
      const bridge = window.__TAURI_INTERNALS__
      const invoke = bridge.invoke
      window.counts = { catalogs: 0, raw: 0 }
      bridge.invoke = async (command, args = {}) => {
        if (command === 'fetch_json' && args.url.includes('/catalog/')) {
          window.counts.catalogs++
          if (args.url.includes('search=films')) window.counts.raw++
        }
        const response = await invoke(command, args)
        if (advertised && command === 'fetch_json' && args.url.endsWith('manifest.json')) {
          for (const catalog of response.catalogs)
            catalog.extra.find((extra) => extra.name === 'genre').options.push('Science Fiction')
        }
        return response
      }
    }, advertised)
    await page.goto(url)
    await page.getByRole('navigation').getByRole('button', { name: 'Explore', exact: true }).click()
    // Include the 300 ms debounce even on steps with no visible dropdown.
    const sample = async (label, expected) => {
      await page.waitForTimeout(600)
      const snapshot = await page.evaluate(() => ({
        ...window.counts,
        dropdowns: document.querySelectorAll('.search-suggestions').length,
        posters: document.querySelectorAll('.search-section .poster').length,
      }))
      console.log(JSON.stringify({ advertised, label, ...snapshot }))
      assert.equal(snapshot.dropdowns, 0)
      assert.equal(snapshot.posters, expected)
      return snapshot
    }
    const start = await sample('explore', 0)
    await page
      .getByRole('combobox', { name: 'Search for a title', exact: true })
      .fill('films de SF japonais des années 90')
    const query = await sample('query', 6)
    await page.locator('.search-filter-toggle').click()
    const minimum = page.getByRole('spinbutton', { name: 'Minimum rating' })
    await minimum.fill('9')
    await sample('minimum 9', 0)
    await minimum.fill('8')
    const end = await sample('minimum 8', 6)
    if (process.argv.includes('--check')) {
      assert.equal(end.raw - start.raw, 0)
      // Query both providers once for a remote facet, or reuse the warm
      // unfiltered pages when the manifests only list other genres.
      assert.equal(query.catalogs - start.catalogs, advertised ? 2 : 0)
      assert.equal(end.catalogs, query.catalogs)
    }
    assert.deepEqual(errors, [])
    await page.close()
  }
})
