import { strict as assert } from 'node:assert'
import { withLocalClient } from './fixtures/benchmark.mjs'

const phone = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  userAgent:
    'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36',
}
const desktop = { viewport: { width: 1440, height: 840 } }
await withLocalClient(async ({ url, newPage }) => {
  async function launch(mobile) {
    const { page, errors } = await newPage(mobile ? phone : desktop)
    page.setDefaultTimeout(5800)
    await page.addInitScript((mobile) => {
      const bridge = window.__TAURI_INTERNALS__,
        invoke = bridge.invoke
      const account = 'demo@example.invalid'
      const remote = {
        session: 'qa-audio-clock',
        platform: 'windows',
        id: 'qa1',
        type: 'series',
        name: 'QA Series 1',
        videoId: 'qa1:1:1',
        position: 91,
        paused: false,
        duration: 620,
        updatedAt: Date.now(),
      }
      window.events = []
      window.mode = 'normal'
      const sha = async (data) =>
        Array.from(
          new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data))),
          (b) => b.toString(16).padStart(2, '0'),
        ).join('')
      const file = (id) => ({
        id,
        title: 'Downloaded ' + id,
        status: 'complete',
        total: 402000000,
        bytes: 402000000,
        meta: {
          profileId: id === 'hidden' ? 'second' : 'main',
          accountId: 'local',
          meta: { id: 'qa1', type: 'series', name: 'QA Series 1' },
          videoId: 'qa1:1:1',
        },
      })
      bridge.invoke = async (command, args = {}) => {
        if (command === 'secure_write') sessionStorage.setItem('test:' + args.key, args.value)
        if (command === 'secure_read') {
          const data = sessionStorage.getItem('test:' + args.key)
          if (data !== null) return data
          if (mobile && args.key === 'session')
            return JSON.stringify({ token: 'fixture', email: account, version: 1 })
          if (mobile && args.key === 'startupProfile')
            return JSON.stringify({ account, profileId: 'main' })
        }
        if (command === 'api_request' && mobile) {
          const { path, body } = args
          if (path === '/account/sync')
            return {
              version: 1,
              state: JSON.parse(await bridge.invoke('secure_read', { key: 'state' })),
            }
          if (path === '/account/sync/version') return { version: 1 }
          if (path === '/account/sync/changes') return new Promise(() => {})
          if (path === '/account/presence') {
            const audio = body?.headphones
            if (!audio) return { active: true, playback: remote }
            window.events.push(['relay', audio.action, body])
            if (window.mode === 'lost') return { ok: false }
            const fingerprint =
              'id1:' + (await sha(JSON.stringify(['title', '1080p WEB-DL', '1.5 GB'])))
            const source = await sha(remote.session + fingerprint)
            return {
              ok: true,
              source,
              language: 'fra',
              paused: false,
              position: 91,
              speed: 1,
              ack: audio.action === 'ready' && audio.source === source,
            }
          }
        }
        if (command === 'private_audio') {
          window.events.push(['native', args.payload.action, args.payload])
          return {
            headset: window.mode !== 'unplugged',
            ready: true,
            duration: window.mode === 'mismatch' ? 700 : 620,
            buffering: false,
          }
        }
        if (!mobile && command === 'download_list')
          return { items: ['valid', 'broken', 'hidden'].map(file) }
        if (command === 'inspect_download') {
          window.events.push(['inspect', args.id, args.profileId])
          if (args.id === 'broken') throw Error('Unreadable file')
          return { duration: 105, audio: ['eng', 'fra'], subtitles: ['jpn'] }
        }
        return invoke(command, args)
      }
    }, mobile)
    await page.goto(url)
    await page.locator('.hero .primary').waitFor()
    return { page, errors }
  }
  {
    const { page, errors } = await launch(true)
    await page.locator('.handoff-bubble').click()
    await page.locator('.handoff-choices .handoff-icon').click()
    const control = page.locator('.private-listening button')
    const live = page.locator('.private-listening[data-live="true"]')
    const history = () => page.evaluate(() => window.events)
    await control.click()
    await live.waitFor()
    await page.locator('.private-listening input').press('ArrowRight')
    assert.match(await page.locator('.private-listening output').innerText(), /25 ms/)
    await control.click()
    await live.waitFor({ state: 'detached' })
    const events = await history()
    assert.equal(events.filter((e) => e[0] === 'relay' && e[1] === 'stop').length, 1)
    assert.equal(events.find((e) => e[1] === 'start')[2].url, 'https://media.example/one.mp4')
    assert.ok(events.some((e) => e[1] === 'sync' && e[2].ack))
    assert.ok(!JSON.stringify(events.filter((e) => e[0] === 'relay')).includes('media.example'))
    for (const mode of ['unplugged', 'mismatch', 'lost']) {
      await page.evaluate((mode) => {
        window.mode = mode === 'lost' ? 'normal' : mode
        window.events = []
      }, mode)
      await control.click()
      if (mode === 'lost') {
        await live.waitFor()
        await page.evaluate(() => (window.mode = 'lost'))
      }
      await page.locator('.private-listening button[aria-pressed=false]').waitFor()
      const seen = await history()
      assert.equal(seen.filter((e) => e[0] === 'native' && e[1] === 'stop').length, 1, mode)
      assert.ok(!seen.some((e) => e[0] === 'relay' && e[1] === 'stop'), mode)
      assert.ok((await page.locator('.private-listening [role=status]').innerText()).length > 5)
    }
    await page.close()
    assert.deepEqual(errors, [])
    console.log(
      'Private listening relay and WebView simulation OK · release, disconnect, duration mismatch, lost lease, no URL',
    )
  }
  {
    const { page, errors } = await launch(false)
    await page.locator('.nav-download:visible').first().click()
    await page.locator('.travel-header button').click()
    await page.locator('.travel-info').waitFor()
    await page.locator('p.travel-alert').waitFor()
    assert.deepEqual(await page.evaluate(() => window.events), [
      ['inspect', 'valid', 'main'],
      ['inspect', 'broken', 'main'],
    ])
    assert.equal(await page.getByText('Downloaded hidden').count(), 0)
    const pin = page.locator('button[aria-label*="Downloaded valid"][aria-pressed]')
    await pin.click()
    await page.locator('button[aria-label*="Downloaded valid"][aria-pressed=true]').waitFor()
    await page.reload()
    await page.locator('.nav-download:visible').first().click()
    await page.locator('button[aria-label*="Downloaded valid"][aria-pressed=true]').waitFor()
    await page.close()
    assert.deepEqual(errors, [])
    console.log('Travel check simulation OK · account, corruption, persist pin')
  }
  {
    const { page, errors } = await launch(false)
    async function series() {
      await page.keyboard.press('Control+f')
      await page.locator('.quick-input input').fill('QA Anime 2')
      await page.locator('#quick-results').getByText('QA Anime 2', { exact: true }).first().click()
      await page.locator('.detail-play:visible').waitFor()
    }
    await series()
    await page.locator('.episode-options:visible').first().click()
    await page.locator('.filler-edit .secondary').click()
    await page.locator('.filler-badge').first().waitFor({ state: 'attached' })
    await page.keyboard.press('Escape')
    await page.locator('.filler-guide summary').click()
    await page.locator('.filler-guide input').check()
    await page.waitForFunction(() =>
      sessionStorage.getItem('test:profileTools')?.includes('"skip":true'),
    )
    await page.reload()
    await page.locator('.hero .primary').waitFor()
    await series()
    await page.locator('.filler-badge').first().waitFor()
    await page.locator('.filler-guide summary').click()
    assert.ok(await page.locator('.filler-guide input').isChecked())
    await page.locator('.episode-options:visible').first().click()
    await page.locator('.filler-edit .icon').click()
    await page.locator('.filler-badge').first().waitFor({ state: 'detached' })
    await page.close()
    assert.deepEqual(errors, [])
    console.log('Episode guide OK · mark, skip rule, reload and reset')
  }
})
