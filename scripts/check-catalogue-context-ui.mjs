import { strict as assert } from 'node:assert'
import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'
import { goTo } from './fixtures/navigation.mjs'

const origin = new URL(process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:1420')
assert.equal(origin.hostname, '127.0.0.1')
const browser = await chromium.launch()
const failures = []
try {
  for (const width of [390, 1440]) for (const mode of ['purge', 'profile', 'language', 'account']) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width < 500,
      ...(width < 500 ? { userAgent: 'Mozilla/5.0 (Linux; Android 16) Chrome/153.0 Mobile' } : {}),
    })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.route('**/*', route =>
      new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort())
    await prepareDiscoveryFixtures(page)
    await page.addInitScript(() => {
      const bridge = window.__TAURI_INTERNALS__
      const invoke = bridge.invoke
      const f = window.discover = { cleared: 0, pending: 0, responses: 0 }
      const email = 'reader@example.invalid'
      const gate = new Promise(resolve => { f.release = resolve })
      bridge.invoke = async (command, args = {}) => {
        if (command === 'native_auth') return { token: 'fixture', email, user: { username: 'Alice' }, register: false }
        if (command === 'api_request') {
          if (args.path.startsWith('/captcha/')) return {
            id: 'fixture', image: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', audio: 'AAA=',
          }
          if (args.path === '/auth/login') return { token: 'fixture', user: { username: 'Alice' } }
          if (args.path === '/account/sync') return {
            state: JSON.parse(await invoke('secure_read', { key: 'state' })), version: 1,
          }
        }
        if (command === 'detail_cache') {
          if (args.clear) f.cleared++
          return f.cleared ? 0 : 4096
        }
        if (command === 'fetch_json' && args.url.includes('/catalog/movie/movie.json')) {
          const old = ++f.pending <= 2
          if (old) await gate
          const result = await invoke(command, args)
          if (old) f.responses += result.metas.length
          return { metas: result.metas.map(m => ({ ...m, name: (old ? 'Before ' : 'After ') + m.name })) }
        }
        return invoke(command, args)
      }
    })
    await page.goto(origin.href)
    await page.waitForFunction(() => window.discover.pending >= 2)
    if (mode === 'profile') {
      await page.locator('.nav-profile').click()
      await page.locator('.profile-menu').getByRole('button', { name: 'Change profile' }).click()
      await page.locator('.profile-card').nth(1).click()
    } else {
      await goTo(page, 'Settings')
      if (mode === 'purge') {
        await page.getByRole('button', { name: 'Clear cache', exact: true }).click()
        await page.waitForFunction(() => window.discover.cleared === 1)
      } else if (mode === 'language') {
        await page.getByRole('button', { name: 'Options Appearance and navigation' }).click()
        await page.getByRole('button', { name: 'Application language' }).click()
        await page.getByRole('button', { name: 'Français', exact: true }).click()
      } else {
        await page.getByRole('button', { name: /Account and profiles/ }).first().click()
        await page.getByRole('button', { name: 'Log in', exact: true }).click()
        if (width > 500) {
          await page.locator('input[name=email]').fill('reader@example.invalid')
          await page.locator('input[name=password]').fill('Fixture-password-only')
          await expect(page.locator('input[name=captchaId]')).toHaveValue('fixture')
          await page.locator('input[name=captchaAnswer]').fill('12345')
          await page.locator('form .primary').click()
        }
        await page.locator('.profile-picker .profile-card').first().click()
      }
      await goTo(page, mode === 'language' ? 'Accueil' : 'Home')
    }
    const label = mode === 'language' ? 'À découvrir' : 'Discover'
    const shelf = page.locator('.shelf').filter({ has: page.getByRole('heading', { name: label, exact: true }) })
    await expect(shelf).toBeVisible()
    await page.evaluate(() => window.discover.release())
    await page.waitForFunction(() => window.discover.responses >= 12)
    // Give both late replies time to reach React before checking the titles on screen.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await expect(shelf.locator('.skeleton-grid')).toHaveCount(0)
    const posters = await shelf.locator('.poster').count()
    const counts = await page.evaluate(() => [window.discover.pending, window.discover.responses])
    const titles = await shelf.innerText()
    const valid = mode === 'purge' ? titles.includes('Before QA') : titles.includes('After QA') && !titles.includes('Before QA')
    console.log(JSON.stringify({ width, mode, counts, posters, text: titles.slice(0, 100) }))
    if (posters < 5 || !valid || counts[0] !== (mode === 'purge' ? 2 : 4)) failures.push({ width, mode })
    expect(errors).toEqual([])
    await page.close()
  }
  expect(failures).toEqual([])
} finally { await browser.close() }
