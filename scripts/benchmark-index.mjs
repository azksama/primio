import { strict as assert } from 'node:assert'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require = createRequire(resolve('apps/client/package.json'))
const { build } = require('esbuild')
const { chromium } = require('@playwright/test')
const bundle = await build({
  entryPoints: ['apps/client/src/search-index.ts'],
  platform: 'browser',
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'PrimioIndex',
  minify: true,
})
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const result = await page.evaluate(() => {
    const titles = Array.from({ length: 2000 }, (_, i) => ({
      id: 'movie-' + i,
      type: 'movie',
      name: 'The hidden planet ' + i,
      cast: Array.from({ length: 12 }, (_, j) => 'Camille Durand ' + ((i + j) % 500)),
      director: ['Francis Morel ' + (i % 200)],
      characters: ['Marie Lefevre ' + i],
      universe: 'Deep Space ' + (i % 12),
    }))
    const start = performance.now()
    const index = PrimioIndex.searchIndex(titles)
    const buildMs = performance.now() - start
    const values = {}
    for (const text of ['Camille Durand', 'hiden planet', 'Deep Space 10', 'introuvable']) {
      const times = []
      let hits = 0
      for (let n = 0; n < 6; n++) {
        const at = performance.now()
        hits = PrimioIndex.lookup(index, text).length
        times.push(performance.now() - at)
      }
      values[text] = { hits, firstMs: times[0], medianMs: times.slice(1).sort((a, b) => a - b)[2] }
    }
    return { titles: titles.length, buildMs, values }
  })
  console.log(JSON.stringify(result))
  assert.equal(result.values['Camille Durand'].hits, 2000)
  assert.equal(result.values['hiden planet'].hits, 2000)
  assert.equal(result.values.introuvable.hits, 0)
} finally {
  await browser.close()
}
