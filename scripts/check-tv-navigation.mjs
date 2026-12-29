import assert from 'node:assert/strict'
import { withLocalClient } from './fixtures/benchmark.mjs'

await withLocalClient(async ({ url, newPage }) => {
  const { page, errors } = await newPage(
    {
      viewport: { width: 960, height: 540 },
      userAgent: 'Mozilla/5.0 (Linux; Android 16; Android TV)',
    },
    { tv: true },
  )
  page.setDefaultTimeout(6000)
  await page.goto(url)
  await page.locator('.hero .primary:focus').waitFor()
  await page.locator('.poster-rail .poster:visible').first().waitFor()
  await page.evaluate(() => {
    const row = document.querySelector('.poster-rail')
    for (let i = 0; i < 24; i++) row.parentElement.append(row.cloneNode(true))
    const bridge = window.__TAURI_INTERNALS__
    const invoke = bridge.invoke
    window.sounds = []
    bridge.invoke = (cmd, args) => {
      if (cmd === 'tv_navigation_sound') {
        window.sounds.push(args.direction)
        return Promise.resolve()
      }
      return invoke(cmd, args)
    }
    const original = Element.prototype.getBoundingClientRect
    window.reads = 0
    Element.prototype.getBoundingClientRect = function () {
      window.reads++
      return original.call(this)
    }
  })
  const results = await page.evaluate(async () => {
    const rail = document.querySelector('.tv-rail')
    const home = rail.querySelector('[data-tv-home]')
    const posters = [...document.querySelectorAll('.poster-rail')]
      .map((r) => [...r.querySelectorAll('.poster')])
      .find((items) => items.length >= 5)
    const run = async (start, keys) => {
      start.focus()
      const steps = []
      for (const key of keys) {
        await new Promise((resolve) => requestAnimationFrame(resolve))
        const old = document.activeElement
        window.reads = 0
        const time = performance.now()
        old.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Arrow' + key, bubbles: true, cancelable: true }),
        )
        const delta = performance.now() - time
        const active = document.activeElement
        steps.push({
          delta,
          reads: window.reads,
          moved: active !== old,
          poster: posters.indexOf(active),
        })
      }
      return steps
    }
    const nav = await run(home, Array(4).fill(['Down', 'Down', 'Down', 'Up', 'Up', 'Up']).flat())
    const cards = await run(
      posters[0],
      Array(3)
        .fill([...Array(4).fill('Right'), ...Array(4).fill('Left')])
        .flat(),
    )
    const edge = await run(rail.querySelector('button'), ['Up', 'Left'])
    return { nav, cards, edge, sounds: window.sounds.length }
  })
  const steps = [...results.nav, ...results.cards, ...results.edge]
  console.log(
    JSON.stringify({
      moves: steps.filter((s) => s.moved).length,
      sounds: results.sounds,
      reads: steps.reduce((n, s) => n + s.reads, 0),
      ms: steps.reduce((n, s) => n + s.delta, 0),
      order: results.cards.map((s) => s.poster),
    }),
  )
  if (!process.env.PRIMIO_BENCHMARK_BASELINE) {
    assert.equal(results.sounds, 48)
    assert.ok(results.edge.every((s) => !s.moved))
    assert.ok(results.nav.every((s) => s.moved && s.reads < 30))
    assert.deepEqual(
      results.cards.map((s) => s.poster),
      Array(3).fill([1, 2, 3, 4, 3, 2, 1, 0]).flat(),
    )
    assert.ok(results.cards.every((s) => s.reads < 30))
  }
  assert.deepEqual(errors, [])
})
