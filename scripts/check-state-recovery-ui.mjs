import { strict as assert } from 'node:assert'
import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { goTo } from './fixtures/navigation.mjs'

const origin = new URL(process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:1420')
assert.equal(origin.hostname, '127.0.0.1')
const browser = await chromium.launch()
const failures = []
async function scenario(width, mode, check) {
  const page = await browser.newPage({
    viewport: { width, height: 900 }, hasTouch: width < 500,
    ...(width < 500 ? { userAgent: 'Mozilla/5.0 (Linux; Android 16) Chrome/153.0 Mobile' } : {}),
  })
  const errors = []
  page.setDefaultTimeout(4000)
  page.on('pageerror', event => errors.push(event.message))
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort())
  await page.addInitScript(mode => {
    const email = 'reader@example.invalid'
    const profile = {
      id: 'main', name: 'Alice', color: '#DAD4C5', avatar: '14',
      settings: { uiLanguage: 'fr', reduceMotion: true },
      library: [{ id: 'movie', type: 'movie', name: 'Film local' }],
      progress: [], collections: [], deletedProgress: [],
    }
    const state = {
      library: profile.library, progress: [], addons: [], settings: profile.settings,
      profiles: [profile], activeProfileId: 'main', collections: [], deletedProgress: [],
    }
    const original = JSON.stringify(state)
    const accountSync = JSON.stringify({ account: email, state })
    const fresh = mode.startsWith('login')
    const guest = original.replaceAll('Film local', 'Film invité')
    const restored = sessionStorage.getItem('saved')
    const store = restored ? JSON.parse(restored) : {
      session: fresh ? '{}' : JSON.stringify({ token: 'fixture', email, version: 1 }),
      state: fresh ? guest : mode.startsWith('missing') ? null : mode === 'malformed' ? '[]' :
        mode === 'malformed-addon' ? JSON.stringify({ ...state, addons: [{ url: 'missing-host', enabled: false }] }) : original,
      onboarding: fresh ? '' : 'done',
      accountSync: fresh ? '' : mode === 'reference' ? '{broken' : accountSync,
      startupProfile: JSON.stringify({ account: email, profileId: 'main' }),
    }
    const fixture = window.fixture = {
      store, original, accountSync, writes: [], reads: 0, requests: 0,
      uploads: 0, interrupted: false, loggedOut: false, revoked: 0, deletions: 0, authenticated: false,
    }
    window.isTauri = true
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} }
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback() { return 1 }, unregisterCallback() {},
      async invoke(command, args = {}) {
        if (command === 'native_auth') return { token: 'fixture', email, user: { username: 'Alice' }, register: false }
        if (command === 'secure_read') {
          if (args.key === 'accountSync') {
            fixture.reads++
            if (mode === 'transient' && fixture.reads === 1) throw Error('Read interrupted')
          }
          return store[args.key] ?? null
        }
        if (command === 'secure_write') {
          if (args.key === 'session' && !JSON.parse(args.value).token) fixture.loggedOut = true
          if (!restored && (
            (mode === 'logout' || mode === 'delete-interrupted') && fixture.loggedOut && args.key === 'accountSync' ||
            mode === 'delete-marker' && fixture.loggedOut && !fixture.interrupted && args.key === 'session' ||
            fixture.authenticated && fresh && args.key === (mode === 'login-before' ? 'accountSync' : 'onboarding')
          )) {
            fixture.interrupted = true
            throw Error('Write interrupted')
          }
          store[args.key] = args.value
          fixture.writes.push(args.key)
          sessionStorage.setItem('saved', JSON.stringify(store))
          return
        }
        if (command === 'api_request') {
          if (args.path.startsWith('/captcha/')) return {
            id: 'fixture', image: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', audio: 'AAA=',
          }
          if (args.path === '/auth/login') return { token: 'fixture', user: { username: 'Alice' } }
          if (args.path === '/account' && args.method === 'DELETE') {
            fixture.deletions++
            await new Promise(resolve => setTimeout(resolve, 200))
            if (mode === 'delete-rejected') throw Error('Unavailable')
            return null
          }
          if (args.path === '/account/sync') {
            fixture.authenticated = true
            fixture.requests++
            if (args.method === 'PUT') fixture.uploads++
            if (mode === 'missing-offline' && !fixture.online) throw Error('Offline')
            return { state, version: 1 }
          }
          if (args.path === '/account/logout') fixture.revoked++
          if (args.path === '/account/progress') return { profiles: [{ id: 'main', progress: [] }] }
          if (args.path === '/account/sync/version') return { version: 1 }
          if (args.path === '/account/integrations') return { connections: [], providers: [] }
          return { items: [], version: '1.0.0', platforms: {} }
        }
        if (command === 'download_list') return { items: [] }
        if (command === 'fetch_json') return { metas: [], streams: [] }
        if (command === 'plugin:event|listen') return 1
        return null
      },
    }
  }, mode)
  try {
    await page.goto(origin.href)
    await check(page)
    assert.deepEqual(errors, [])
    console.log(JSON.stringify({ width, mode, passed: true }))
  } catch (error) {
    failures.push({ width, mode, reason: error.message.slice(0, 360) })
    console.log(JSON.stringify({ width, mode, passed: false, errors,
      state: await page.evaluate(() => ({
        reads: fixture.reads, writes: fixture.writes, active: !!JSON.parse(fixture.store.session).token,
        requests: fixture.requests, uploads: fixture.uploads, interrupted: fixture.interrupted,
      })),
    }))
  } finally { await page.close() }
}

try {
  for (const width of [390, 1440]) {
    for (const mode of ['malformed', 'malformed-addon']) await scenario(width, mode, async page => {
      await expect(page.locator('.boot-screen [role=alert]')).toBeVisible({ timeout: 1500 })
      expect(await page.evaluate(() => fixture.writes.includes('state'))).toBe(false)
      expect(await page.evaluate(() => fixture.requests)).toBe(0)
      await page.evaluate(() => { fixture.store.state = fixture.original })
      await page.locator('.boot-screen button').focus()
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => fixture.requests > 0)
      expect(await page.evaluate(() => JSON.parse(fixture.store.state).library[0].name)).toBe('Film local')
    })
    for (const mode of ['missing', 'missing-offline']) await scenario(width, mode, async page => {
      if (mode === 'missing-offline') {
        await expect(page.locator('.boot-screen [role=alert]')).toBeVisible({ timeout: 1500 })
        expect(await page.evaluate(() => fixture.writes.includes('state'))).toBe(false)
        await page.evaluate(() => { fixture.online = true })
        await page.locator('.boot-screen button').click()
      }
      await page.waitForFunction(() => fixture.writes.includes('state'))
      expect(await page.evaluate(() => JSON.parse(fixture.store.state).library[0]?.name)).toBe('Film local')
      expect(await page.evaluate(() => fixture.uploads)).toBe(0)
    })
    for (const mode of ['transient', 'reference']) {
      await scenario(width, mode, async page => {
        await page.waitForFunction(() => fixture.reads > 0)
        await page.waitForTimeout(300)
        expect(await page.evaluate(() => fixture.requests)).toBe(0)
        expect(await page.evaluate(() => fixture.writes.includes('accountSync'))).toBe(false)
        await page.evaluate(() => {
          fixture.store.accountSync = fixture.accountSync
          window.dispatchEvent(new Event('online'))
        })
        await page.waitForFunction(() => fixture.requests > 0, undefined, { timeout: 1500 })
        expect(await page.evaluate(() => fixture.reads)).toBeGreaterThan(1)
      })
    }
    for (const mode of ['login-before', 'login-after']) await scenario(width, mode, async page => {
      await page.getByRole('button', { name: 'Se connecter', exact: true }).click()
      if (width > 500) {
        await page.locator('input[name=email]').fill('reader@example.invalid')
        await page.locator('input[name=password]').fill('Fixture-password-only')
        await expect(page.locator('input[name=captchaId]')).toHaveValue('fixture')
        await page.locator('input[name=captchaAnswer]').fill('12345')
        await page.locator('form .primary').click()
      }
      await page.waitForFunction(() => fixture.interrupted)
      await page.reload()
      if (mode === 'login-before') {
        await expect(page.locator('.onboarding')).toBeVisible()
        expect(await page.evaluate(() => JSON.parse(fixture.store.state).library[0]?.name)).toBe('Film invité')
        expect(await page.evaluate(() => !!JSON.parse(fixture.store.session).token)).toBe(false)
      } else {
        await page.waitForFunction(() => fixture.requests > 0, undefined, { timeout: 1500 })
        expect(await page.evaluate(() => JSON.parse(fixture.store.state).library[0]?.name)).toBe('Film local')
        expect(await page.evaluate(() => !!JSON.parse(fixture.store.session).token)).toBe(true)
      }
    })
    for (const mode of ['delete', 'delete-rejected', 'delete-interrupted', 'delete-marker']) await scenario(width, mode, async page => {
      await page.waitForFunction(() => fixture.writes.includes('accountSync'))
      await goTo(page, 'Paramètres')
      await page.getByRole('button', { name: /Compte et profils/ }).click()
      await page.getByRole('button', { name: 'Supprimer mon compte', exact: true }).click()
      await page.getByRole('button', { name: 'Supprimer définitivement' }).dblclick()
      await page.waitForTimeout(500)
      expect(await page.evaluate(() => fixture.deletions)).toBe(1)
      if (mode === 'delete-rejected') {
        expect(await page.evaluate(() => !!JSON.parse(fixture.store.session).token)).toBe(true)
        expect(await page.evaluate(() => JSON.parse(fixture.store.state).library[0]?.name)).toBe('Film local')
      } else {
        if (mode === 'delete-interrupted' || mode === 'delete-marker')
          await expect(page.locator('.boot-screen [role=alert]')).toBeVisible({ timeout: 1500 })
        if (mode === 'delete-marker') {
          await page.locator('.boot-screen button').click()
          await expect(page.locator('.onboarding')).toBeVisible()
          expect(await page.evaluate(() => fixture.deletions)).toBe(1)
          expect(await page.evaluate(() => !!JSON.parse(fixture.store.session).token)).toBe(false)
        }
        await page.reload()
        await expect(page.locator('.onboarding')).toBeVisible()
        expect(await page.evaluate(() => fixture.deletions + fixture.requests + fixture.revoked)).toBe(0)
        expect(await page.evaluate(() => JSON.parse(fixture.store.state).library.length)).toBe(0)
        expect(await page.evaluate(() => fixture.store.accountSync)).toBe('')
      }
    })
    await scenario(width, 'logout', async page => {
      await page.waitForFunction(() => fixture.writes.includes('accountSync'))
      await goTo(page, 'Paramètres')
      await page.getByRole('button', { name: /Compte et profils/ }).click()
      await page.getByRole('button', { name: 'Se déconnecter', exact: true }).click()
      await page.waitForFunction(() => fixture.interrupted)
      await expect(page.locator('.boot-screen [role=alert]')).toBeVisible({ timeout: 1500 })
      expect(await page.evaluate(() => !!JSON.parse(fixture.store.session).token)).toBe(false)
      await page.reload()
      await expect(page.locator('.onboarding')).toBeVisible()
      expect(await page.evaluate(() => JSON.parse(fixture.store.state).library.length)).toBe(0)
      expect(await page.evaluate(() => fixture.store.accountSync)).toBe('')
      expect(await page.evaluate(() => fixture.revoked + fixture.requests)).toBe(0)
    })
  }
  assert.deepEqual(failures, [])
} finally {
  await browser.close()
}
