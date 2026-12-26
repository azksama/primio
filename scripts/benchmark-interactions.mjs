import { strict as assert } from 'node:assert'
import { withLocalClient } from './fixtures/benchmark.mjs'

// Real React, local assets, synthetic providers. Times stop at a frame callback,
// not at physical screen presentation or the first video frame.
const check = process.argv.includes('--check')
const median = values => values.slice().sort((a,b) => a-b)[Math.floor(values.length/2)]
await withLocalClient(async ({ url, newPage, version }) => {
  for (const width of [390, 1440]) {
    const { page, errors } = await newPage({ viewport: { width, height: 844 },
      userAgent: width < 500 ? 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile' : undefined })
    page.setDefaultTimeout(6000)
    await page.addInitScript(() => {
      const invoke = window.__TAURI_INTERNALS__.invoke
      const sample = window.interaction = { started: 0, slow: false, blocked: false, metadata: 0 }
      window.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
        if (command === 'secure_read' && args.key === 'state') {
          const state = JSON.parse(await invoke(command, args))
          const books = Array.from({ length: 1000 }, (_, i) => ({
            type: 'movie', id: 'm' + i, name: 'Film ' + i,
            poster: '/avatars/0' + (i % 9 + 1) + '.jpg',
          }))
          state.library = state.profiles[0].library = books
          const pref = { contentId: 'movie:qa0', videoId: 'qa0', provider: 'https://qb.example/manifest.json',
            quality:'', format:'', audio:[], subtitles:[], fingerprint: JSON.stringify(['title', '1080p WEB-DL', '1.5 GB']) }
          state.settings.sourcePreferences = state.profiles[0].settings.sourcePreferences = [pref]
          return JSON.stringify(state)
        }
        if (command === 'fetch_json' && args.url.includes('/meta/movie/m')) {
          sample.metadata++
          const id = new URL(args.url).pathname.split('/').pop().split('.')[0]
          return { meta: { type:'movie', id, name:'Film ' + id.slice(1), genres:['Adventure'],
            description:'Cached local fixture', poster:'/avatars/01.jpg', background:'/avatars/02.jpg' } }
        }
        if (command === 'fetch_json' && args.url.includes('/stream/')) {
          if (args.url.startsWith('https://qa.example/')) {
            sample.slow = true
            await new Promise(resolve => setTimeout(resolve, 1200))
            sample.slow = false
          }
          const result = await invoke(command, args)
          result.streams.forEach(s => { s.url = s.url.replace('media.example', new URL(args.url).host) })
          return result
        }
        if (command === 'play_media') {
          sample.started++
          sample.elapsed = performance.now() - sample.clicked
          sample.blocked = sample.slow
          sample.provider = new URL(args.url).hostname
          return
        }
        return invoke(command, args)
      }
    })
    await page.goto(url)
    const nav = page.getByRole('navigation')
    await nav.getByRole('button', { name: 'My list', exact: true }).waitFor()
    const cdp = await page.context().newCDPSession(page)
    const heap = async () => {
      await cdp.send('HeapProfiler.collectGarbage')
      return (await cdp.send('Runtime.getHeapUsage')).usedSize
    }
    const cycle = () => page.evaluate(async () => {
      const click = async (el, selector) => {
        const began = performance.now()
        el.click()
        const dispatched = performance.now() - began
        for (let n = 0; n < 180; n++) {
          await new Promise(done => requestAnimationFrame(done))
          const next = document.querySelector(selector)
          if (next && next.getClientRects().length) return [+dispatched.toFixed(2), Math.round(performance.now()-began)]
        }
        throw Error('Missing ' + selector)
      }
      const [,open] = await click(document.querySelector('.selectable-poster'), 'main.detail')
      const [dispatch,back] = await click([...document.querySelectorAll('.detail-toolbar button, .nav-back')].find(el => el.getClientRects().length), '.selectable-poster')
      return {open,back,dispatch}
    })
    const tab = await nav.getByRole('button', { name: 'My list', exact: true }).evaluate(async button => {
      const start = performance.now()
      button.click()
      for (let n = 0; n < 180; n++) {
        await new Promise(resolve => requestAnimationFrame(resolve))
        if (document.querySelector('.selectable-poster')) return Math.round(performance.now()-start)
      }
      throw Error('Library unavailable')
    })
    await cycle()
    await page.waitForTimeout(300)
    const metadata = await page.evaluate(() => window.interaction.metadata)
    assert.ok(metadata > 0)
    const before = await heap()
    const runs=[]
    for (let n=0; n<10; n++) runs.push(await cycle())
    await page.waitForTimeout(400)
    const after = await heap()
    const afterMetadata = await page.evaluate(() => window.interaction.metadata)
    console.log(JSON.stringify({ width, metadata, afterMetadata }))
    assert.equal(afterMetadata, metadata)
    const measures = Object.fromEntries(['open','back','dispatch'].map(k => [k, median(runs.map(r=>r[k]))]))
    await nav.getByRole('button',{name:'Home',exact:true}).click()
    await page.locator('.continue-card').filter({ hasText:'QA Movie 0' }).first().evaluate(el => {
      window.interaction.clicked = performance.now()
      el.click()
    })
    await page.waitForFunction(() => window.interaction.started)
    await page.waitForTimeout(1300)
    const play = await page.evaluate(() => window.interaction)
    console.log(JSON.stringify({version, width, tab, ...measures, heapBefore:before, heapAfter:after,
      savedSourceMs:Math.round(play.elapsed), launchedWhileOtherPending:play.blocked, starts:play.started}))
    assert.equal(play.provider, 'qb.example')
    assert.equal(play.started, 1)
    assert.deepEqual(errors, [])
    if (check) {
      assert.equal(play.blocked, true)
      assert.ok(play.elapsed < 1000)
      assert.ok(tab < 100 && measures.open < 100 && measures.back < 100 && measures.dispatch < 50)
      assert.ok(after - before < 3 * 1024 * 1024)
    }
    await page.close()
  }
})
