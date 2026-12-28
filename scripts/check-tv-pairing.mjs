import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { withLocalClient } from './fixtures/benchmark.mjs'

const out = process.env.PRIMIO_TV_FIXTURES
if (out) await mkdir(out, { recursive: true })
await withLocalClient(async ({ url, newPage }) => {
  for (const [width, language] of [[960,'fr'],[1280,'en'],[1920,'de'],[960,'ja']]) {
    const { page, errors } = await newPage({
      viewport: { width, height: width * 9 / 16 },
      userAgent: 'Mozilla/5.0 (Linux; Android 16; Android TV)',
    }, { tv: true, welcome: true, language })
    page.setDefaultTimeout(7500)
    await page.goto(url)
    await page.locator('.welcome .primary:focus').waitFor()
    await page.evaluate(() => {
      const bridge = window.__TAURI_INTERNALS__
      const original = bridge.invoke
      const request = window.tvTest = { start: 0, cancel: 0, redeem: 0, reply: 'waiting' }
      bridge.invoke = async (command, args) => {
        if (command === 'api_request' && args.path.startsWith('/auth/tv/')) {
          if (args.token || args.method !== 'POST') throw Error('TV must use anonymous POST')
          if (args.path === '/auth/tv/start') {
            request.start++
            return { code: 'PRMV2345', device: 'x'.repeat(43), reference: '12345678-1234-4567-89ab-0123456789ab',
              expiresIn: request.start === 2 ? 2 : 300, interval: 2 }
          }
          if (args.body.device !== 'x'.repeat(43)) throw Error('Device proof missing')
          if (args.path === '/auth/tv/cancel') { request.cancel++; return null }
          if (args.path === '/auth/tv/status') return { status: request.reply }
          if (args.path === '/auth/tv/redeem') {
            request.redeem++
            return { token: 'fixture', user: { email: 'qa@example.org' } }
          }
        }
        if (command === 'api_request' && args.path === '/account/sync') return { version: 0, state: null }
        return original(command, args)
      }
    })
    await page.keyboard.press('Enter')
    const qr = page.locator('.tv-pair-media svg')
    await qr.waitFor()
    assert.ok(await page.locator('.tv-pair').evaluate(node =>
      node.scrollHeight <= node.clientHeight + 1 && node.scrollWidth <= node.clientWidth + 1 &&
      node.contains(document.activeElement) && !node.textContent.includes('xxxxx')))
    assert.equal(await page.locator('.tv-pair-code').textContent(), 'PRMV 2345')
    if (out) await page.screenshot({path:join(out, 'fixture-tv-' + language + '.png')})
    await page.keyboard.press('Escape')
    await page.locator('.tv-pair').waitFor({state:'detached'})
    await page.locator('.welcome .primary:focus').waitFor()
    await page.waitForFunction(() => window.tvTest.cancel === 1)
    if (language === 'fr') {
      await page.keyboard.press('Enter')
      await qr.waitFor()
      await page.locator('.tv-pair-actions .primary:focus').waitFor()
      await page.evaluate(() => {window.tvTest.reply = 'denied'})
      await page.keyboard.press('Enter')
      await qr.waitFor()
      await page.locator('.tv-pair-actions .primary:focus').waitFor()
      await page.evaluate(() => {window.tvTest.reply = 'approved'})
      await page.keyboard.press('Enter')
      await qr.waitFor()
      await page.locator('.tv-pair').waitFor({state:'detached'})
      assert.deepEqual(await page.evaluate(() => [window.tvTest.start, window.tvTest.redeem]), [4,1])
    }
    assert.deepEqual(errors, [])
    await page.close()
    console.log('TV pairing UI OK', width, language)
  }
})
