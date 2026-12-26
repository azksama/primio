import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { withLocalClient } from './fixtures/benchmark.mjs'

// A real compiled UI, local assets, simulated addon latency and Tauri boundary.
// The launch time ends at play_media. It does not include decoding the first frame.
const check = process.argv.includes('--check')
const dist = process.env.PRIMIO_BENCHMARK_DIST ?? 'apps/client/dist'
const html = readFileSync(join(dist, 'index.html'), 'utf8')
const initial = [...new Set([...html.matchAll(/(?:src|href)="\/?(assets\/[\w.-]+\.js)"/g)].map(m => m[1]))]
assert.ok(initial.length)
const gzipBytes = initial.reduce((sum, file) => sum + gzipSync(readFileSync(join(dist, file))).length, 0)
console.log(JSON.stringify({ initialScripts: initial.length, gzipBytes }))
if (check) assert.ok(gzipBytes <= 225_000, 'Initial JavaScript exceeds the 225 kB gzip budget')
const screenshots = process.env.PRIMIO_BENCHMARK_SCREENSHOTS
await withLocalClient(async ({ url, newPage }) => {
  for (const width of [390, 1440]) {
    const { page, errors } = await newPage({ viewport: { width, height: 844 }, hasTouch: width < 500, userAgent: width < 500 ? "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile" : undefined })
    page.setDefaultTimeout(10000)
    await page.addInitScript(() => {
      const invoke = window.__TAURI_INTERNALS__.invoke
      const sample = (window.perfSample = { patches: [], starts: 0 })
      window.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
        if (command === 'secure_read' && args.key === 'state') {
          const state = JSON.parse(await invoke(command, args))
          const books = Array.from({ length: 1000 }, (_, i) => ({
            type: 'movie', id: 'm' + i, name: 'Film ' + i,
            poster: '/avatars/0' + (i % 9 + 1) + '.jpg',
          }))
          state.library = state.profiles[0].library = books
          state.settings.reduceMotion = state.profiles[0].settings.reduceMotion = false
          return JSON.stringify(state)
        }
        if (command === 'fetch_json' && args.url.includes('/subtitles/')) {
          await new Promise(resolve => setTimeout(resolve, 1200))
          return { subtitles: [{ id: 'qa', lang: 'en', url: 'https://qa.example/s.srt' }] }
        }
        if (command === 'fetch_json' && args.url.endsWith('manifest.json')) {
          const result = await invoke(command, args)
          return { ...result, resources: [...result.resources, 'subtitles'] }
        }
        if (command === 'play_media') {
          sample.starts++
          sample.launch = performance.now() - sample.clicked
          sample.subs = args.subtitles?.length
          sample.session = JSON.parse(args.playerExtra).mediaSession
          return {}
        }
        if (command === 'update_media') {
          sample.patches.push({ session: args.session, subs: args.subtitles?.length })
          return {}
        }
        return invoke(command, args)
      }
      document.addEventListener('click', e => {
        if (e.target.closest('.source-play')) sample.clicked = performance.now()
      }, true)
    })
    await page.goto(url)
    const nav = page.getByRole('navigation')
    await nav.getByRole('button', { name: 'My list', exact: true }).click()
    await page.locator('.selectable-poster').first().waitFor()
    const grid = await page.evaluate(async () => {
      const root = document.querySelector('.desktop .page-slide') || document.scrollingElement
      const cards = () => [...document.querySelectorAll('.selectable-poster')]
      const frames = []
      const tick = () => new Promise(resolve => requestAnimationFrame(resolve))
      for (let i = 0; i < 80; i++) {
        const start = performance.now()
        root.scrollTop = Math.min(28000, root.scrollTop + 480)
        await tick()
        await tick()
        frames.push(performance.now() - start)
        if (root.scrollTop >= 27990) break
      }
      await new Promise(resolve => setTimeout(resolve, 300))
      const visible = cards().filter(el => {
        const box = el.getBoundingClientRect()
        return box.top + box.height/2 >= 80 && box.top + box.height/2 < innerHeight - 80
      })
      const rect = el => [el.getBoundingClientRect().top,el.getBoundingClientRect().height,el.getBoundingClientRect().width].map(Math.round)
      return { bounds:[rect(cards()[0]),rect(cards().at(-1)),rect(cards()[0].parentElement)], top: root.scrollTop, count: cards().length, visible: visible.length,
        title: visible[0]?.getAttribute('aria-label'), framePairP95: Math.round(frames.sort((a,b)=>a-b)[Math.floor(frames.length*.95)]) }
    })
    assert.ok(grid.visible && grid.top > 10000, JSON.stringify(grid))
    if (screenshots) await page.screenshot({path:join(screenshots, 'grid-' + width + '.png')})
    await page.getByRole('button', { name: grid.title, exact: true }).evaluate(el => el.click())
    await page.locator('main.detail').waitFor()
    await page.locator('.detail-toolbar button:visible, .nav-back:visible').first().click()
    await page.locator('.selectable-poster').first().waitFor()
    await page.waitForTimeout(300)
    const returned = await page.evaluate(() => (document.querySelector('.desktop .page-slide') || document.scrollingElement).scrollTop)
    if (check) {
      const title = await page.getByRole('button', { name:grid.title, exact:true }).boundingBox()
      assert.ok(title && title.y + title.height / 2 >= 80 && title.y + title.height / 2 < 764)
    }
    if (screenshots) await page.screenshot({path:join(screenshots, 'back-' + width + '.png')})
    await nav.getByRole('button', { name: 'Home', exact: true }).click()
    await page.locator('.continue-card').filter({hasText:'QA Movie 0'}).first().click()
    await page.locator('.source-play').first().click()
    // Source selection now has a separate confirmation step.
    assert.equal(await page.evaluate(() => window.perfSample.starts), 0)
    await page.locator('.source-confirm .primary').click()
    await page.waitForFunction(() => window.perfSample.starts > 0)
    await page.waitForTimeout(1500)
    const play = await page.evaluate(() => window.perfSample)
    console.log(JSON.stringify({ width, ...grid, returned, launchMs: Math.round(play.launch), starts:play.starts, initial:play.subs, late:play.patches.length }))
    assert.equal(play.starts, 1)
    assert.deepEqual(errors, [])
    if (check) {
      assert.ok(grid.count < 150 && Math.abs(returned - grid.top) <= 2)
      assert.equal(play.patches.length, 1)
      assert.equal(play.patches[0].subs, 1)
      assert.ok(play.launch < 1000)
      assert.ok(play.patches.some(p => p.session && p.session === play.session && p.subs > 0))
    }
    await page.close()
  }
})
