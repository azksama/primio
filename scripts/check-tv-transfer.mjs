import assert from 'node:assert/strict'
import { withLocalClient } from './fixtures/benchmark.mjs'

await withLocalClient(async ({ url, newPage }) => {
  for (const mode of ['tv', 'resume', 'phone']) {
    const tv = mode !== 'phone'
    const { page, errors } = await newPage(
      {
        viewport: tv ? { width: 960, height: 540 } : { width: 390, height: 844 },
        hasTouch: !tv,
        userAgent: tv
          ? 'Mozilla/5.0 (Linux; Android 16; Android TV)'
          : 'Mozilla/5.0 (Linux; Android 16; Mobile)',
      },
      { tv, language: 'fr' },
    )
    page.setDefaultTimeout(7500)
    await page.addInitScript((mode) => {
      const bridge = window.__TAURI_INTERNALS__
      const invoke = bridge.invoke
      const account = 'qa@example.org'
      const media = {
        type: 'movie',
        name: 'QA Movie 0',
        id: 'qa0',
        videoId: 'qa0',
        position: 72.25,
      }
      const log = (window.transfer = { takes: 0, commands: [] })
      bridge.invoke = async (command, args = {}) => {
        if (command === 'secure_read' && args.key === 'session')
          return JSON.stringify({ token: 'fixture', email: account, version: 1 })
        if (command === 'secure_read' && args.key === 'startupProfile')
          return JSON.stringify({ account, profileId: 'main' })
        if (command === 'play_media') {
          log.play = args
          return {}
        }
        if (command === 'api_request') {
          if (args.path === '/account/sync')
            return { version: 1, state: JSON.parse(await invoke('secure_read', { key: 'state' })) }
          if (args.path === '/account/sync/version') return { version: 1 }
          if (args.path === '/account/sync/changes') return new Promise(() => {})
          if (args.path === '/account/presence') {
            const { tv, profileId, command } = args.body
            if (command) {
              log.commands.push(command.type)
              return { ok: true }
            }
            if (profileId !== 'main' || args.token !== 'fixture') return {}
            if (mode === 'resume')
              return {
                playback: {
                  ...media,
                  duration: 3600,
                  session: 'fixture',
                  platform: 'android',
                  updatedAt: 2,
                },
              }
            if (tv?.op === 'listen' && !log.takes) {
              log.receiver = tv.receiver
              return { offer: 'ticket' }
            }
            if (tv?.op === 'take' && tv.receiver === log.receiver && tv.offer === 'ticket') {
              log.takes++
              return { media }
            }
            if (tv?.op === 'send') {
              log.sent = tv
              return { ok: true }
            }
            if (mode === 'phone') return { receiver: '46c73957-6cea-45aa-9238-e774010a2336' }
            return {}
          }
        }
        return invoke(command, args)
      }
    }, mode)
    await page.goto(url)
    if (mode === 'phone') {
      await page.locator('.poster-rail .poster').first().tap()
      const action = page.getByRole('button', { name: 'Reprendre sur TV' })
      await action.waitFor()
      assert.ok(await action.evaluate((el) => el.getBoundingClientRect().right <= innerWidth))
      await action.tap()
      await page.waitForFunction(() => window.transfer.sent)
      const sent = await page.evaluate(() => window.transfer.sent)
      assert.deepEqual(Object.keys(sent.media).sort(), [
        'id',
        'name',
        'position',
        'type',
        'videoId',
      ])
      assert.equal(sent.receiver, '46c73957-6cea-45aa-9238-e774010a2336')
    } else {
      if (mode === 'resume') {
        await page.locator('.tv-resume').focus()
        await page.keyboard.press('Enter')
      }
      await page.waitForFunction(() => window.transfer.play)
      const log = await page.evaluate(() => window.transfer)
      assert.equal(log.play.position, 72.25)
      assert.equal(JSON.parse(log.play.progressContext).platform, 'tv')
      assert.equal(JSON.parse(log.play.progressContext).videoId, 'qa0')
      assert.equal(log.takes, mode === 'tv' ? 1 : 0)
      assert.deepEqual(log.commands, mode === 'resume' ? ['pause'] : [])
    }
    assert.deepEqual(errors, [])
    console.log('TV transfer OK', mode)
    await page.close()
  }
})
