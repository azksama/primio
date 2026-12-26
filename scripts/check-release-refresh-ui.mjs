import { strict as assert } from 'node:assert'
import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { goTo } from './fixtures/navigation.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'

const origin = new URL(process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:1420')
assert.equal(origin.hostname, '127.0.0.1')
const browser = await chromium.launch()
const failures = []
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: 900 }, hasTouch: width < 500,
      ...(width < 500 ? { userAgent: 'Mozilla/5.0 (Linux; Android 16) Chrome/153.0 Mobile' } : {}),
    })
    page.setDefaultTimeout(4000)
    const errors = []
    page.on('pageerror', event => errors.push(event.message))
    await page.route('**/*', route =>
      new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort())
    await prepareDiscoveryFixtures(page)
    await page.addInitScript(() => {
      const bridge = window.__TAURI_INTERNALS__
      const invoke = bridge.invoke
      const seed = { id: 'release-fixture', type: 'series', name: 'Local' }
      const released = new Date(Date.now() + 86400000).toISOString()
      const sample = window.sample = { calls: 0, events: [], title: 'Initial', failing: false }
      bridge.invoke = async (command, args = {}) => {
        if (command === 'fetch_json' && args.url.endsWith('/meta/series/release-fixture.json')) {
          sample.calls++
          if (sample.failing) throw Error('Unavailable')
          return { meta: { ...seed, name: sample.title, description: 'Series', genres: ['Drama'],
            videos: [{ id: 'ep', episode: 1, season: 1, released, title: 'New' }] } }
        }
        if (command === 'notification_config') {
          const { scope, episodes, entries } = JSON.parse(args.data)
          if (episodes) sample.events.push([scope, entries[0]?.title])
        }
        const value = await invoke(command, args)
        if (command !== 'secure_read' || args.key !== 'state') return value
        const state = JSON.parse(value)
        state.addons.length = 1
        state.profiles = state.profiles.map(p => ({ ...p, library: [seed], progress: [] }))
        return JSON.stringify({ ...state, library: [seed], progress: [] })
      }
    })
    try {
      await page.goto(origin.href)
      const events = () => page.evaluate(() => sample.events)
      await expect.poll(events).toContainEqual(['local:main', 'Initial'])
      await page.evaluate(() => { sample.title = 'Second' })
      await page.locator('.nav-profile').click()
      await page.locator('.profile-menu').getByRole('button', { name: 'Change profile' }).click()
      await page.locator('.profile-card').nth(1).click()
      await page.waitForFunction(() => sample.events.some(([scope]) => scope === 'local:second'))
      const other = (await events()).find(([scope]) => scope === 'local:second')
      if (other[1] !== 'Second') failures.push({ width, reason: 'wrong profile', other })
      await goTo(page, 'Releases')
      const button = page.locator('.release-list > button.secondary')
      await page.evaluate(() => { sample.title = 'Changed' })
      await button.click()
      await expect.poll(events, { timeout: 1500 }).toContainEqual(['local:second', 'Changed'])
      await page.evaluate(() => { sample.failing = true })
      await button.click()
      await expect(page.locator('.release-list .muted').filter({ hasText: /unavailable/ })).toBeVisible()
      await page.evaluate(() => { sample.title = 'Restored'; sample.failing = false })
      await button.click()
      await expect.poll(events).toContainEqual(['local:second', 'Restored'])
      await expect(page.locator('.release-list .muted').filter({ hasText: /unavailable/ })).toHaveCount(0)
      assert.deepEqual(errors, [])
    } catch (error) {
      failures.push({ width, reason: error.message.slice(0, 360) })
    } finally {
      console.log(JSON.stringify({ width, ...await page.evaluate(() => ({ calls: sample.calls, events: sample.events })) }))
      await page.close()
    }
  }
  assert.deepEqual(failures, [])
} finally { await browser.close() }
