import assert from 'node:assert/strict'
import { withLocalClient } from './fixtures/benchmark.mjs'

await withLocalClient(async ({ url, newPage }) => {
  const { page, errors } = await newPage({
    viewport: { width: 360, height: 740 },
    hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 16; Mobile)',
  }, { language: 'fr' })
  page.setDefaultTimeout(7500)
  await page.addInitScript(() => {
    const bridge = window.__TAURI_INTERNALS__
    const invoke = bridge.invoke
    const account = 'qa@example.org'
    const ticket = { reference: crypto.randomUUID(), code: 'PRMV2345', expiresIn: 300 }
    const test = window.tvTest = { result: 'ok', calls: [], scans: 0 }
    bridge.invoke = async (command, args) => {
      if (command === 'secure_read' && args.key === 'session') return JSON.stringify({ token: 'fixture', email: account, version: 1 })
      if (command === 'secure_read' && args.key === 'startupProfile') return JSON.stringify({ account, profileId: 'main' })
      if (command === 'scan_tv_code') {
        test.scans++
        return { status: test.result, reference: test.result === 'ok' ? ticket.reference : null }
      }
      if (command === 'api_request') {
        if (args.path === '/account/sync') return { version: 1, state: JSON.parse(await invoke('secure_read', {key:'state'})) }
        if (args.path === '/account/sync/version') return { version: 1 }
        if (args.path === '/account/sync/changes') return new Promise(() => {})
        if (args.path === '/account/tv') {
          if (args.method !== 'POST' || args.token !== 'fixture') throw Error('Expected authenticated POST')
          const {action, account: id, reference, code} = args.body
          test.calls.push(action)
          if (action === 'info') return { account: 1, email: account }
          if (id !== 1) throw Error('Different account')
          if (action === 'preview') {
            if (reference !== ticket.reference && code !== ticket.code) throw Error('Different ticket')
            return { ...ticket, expiresIn: test.expire ? 1 : 300 }
          }
          if (reference !== ticket.reference || code !== ticket.code) throw Error('Invalid confirmation')
          if (test.offline) throw Error('Offline')
          return {status:action === 'approve' ? 'approved' : 'denied'}
        }
      }
      return invoke(command, args)
    }
  })
  await page.goto(url)
  const modal = page.locator('dialog.phone-tv')
  const open = async () => {
    await page.locator('.nav-profile').tap()
    await page.locator('.profile-menu [data-destination=tv]').tap()
    await modal.waitFor()
    assert.ok(await modal.evaluate(n => n.scrollWidth <= n.clientWidth + 1 && n.getBoundingClientRect().bottom <= innerHeight))
  }
  const scan = async result => {
    await page.evaluate(r => { window.tvTest.result = r }, result)
    await modal.getByText('Scanner le QR code').tap()
  }
  const close = async () => modal.locator('.icon').tap()
  await open()
  if (process.env.PRIMIO_PAIR_GUIDE) await page.screenshot({path:process.env.PRIMIO_PAIR_GUIDE})
  assert.equal(await page.evaluate(() => window.tvTest.scans),0)
  await scan('cancelled')
  await scan('invalid')
  await modal.getByRole('alert').waitFor()
  assert.deepEqual(await page.evaluate(() => window.tvTest.calls),[])
  await scan('ok')
  await modal.getByText('Autoriser cette TV').waitFor()
  assert.deepEqual(await page.evaluate(() => window.tvTest.calls),['info','preview'])
  await modal.getByText('Autoriser cette TV').tap()
  await modal.getByText('TV autorisée').waitFor()
  await close()
  await open()
  await scan('denied')
  await modal.locator('input').fill('prmv 2345')
  await modal.getByText('Continuer').tap()
  await modal.getByText('Refuser').tap()
  await modal.getByText('Connexion refusée').waitFor()
  await close()
  await open()
  await page.evaluate(() => {window.tvTest.expire = true})
  await scan('ok')
  await modal.getByText('Ce code a expiré.').waitFor()
  await page.evaluate(() => {window.tvTest.expire = false; window.tvTest.offline = true})
  await scan('ok')
  await modal.getByText('Autoriser cette TV').tap()
  await modal.getByText('Vérifiez la connexion sur la TV avant de réessayer.').waitFor()
  assert.deepEqual(await page.evaluate(() => window.tvTest.calls),['info','preview','approve','info','preview','deny','info','preview','info','preview','approve'])
  assert.deepEqual(errors,[])
  console.log('TV phone pairing passed: scan, cancel, invalid, confirm, manual fallback, deny, expiry, no blind retry')
})
