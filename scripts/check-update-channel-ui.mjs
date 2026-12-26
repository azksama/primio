import { strict as assert } from 'node:assert'
import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'
import { goTo } from './fixtures/navigation.mjs'

const origin = new URL(process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:1420')
assert.equal(origin.hostname, '127.0.0.1')
const browser = await chromium.launch()
const failures = []
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width < 500 })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.route('**/*', route =>
      new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort())
    await prepareDiscoveryFixtures(page)
    await page.addInitScript(() => {
      const bridge = window.__TAURI_INTERNALS__
      const invoke = bridge.invoke
      const f = window.updates = {
        channel: 'preview', calls: [], conflicts: 0, downloads: [], installs: 0, locked: false,
      }
      bridge.invoke = async (command, args = {}) => {
        if (command === 'secure_read' && args.key === 'updateChannel') return f.channel
        if (command === 'secure_write' && args.key === 'updateChannel') {
          f.channel = args.value
          return
        }
        if (!['update_check', 'update_download', 'update_install'].includes(command))
          return invoke(command, args)
        // The native commands share DOWNLOAD.try_lock(), including manifest reads.
        if (f.locked) {
          f.conflicts++
          throw 'Update already downloading'
        }
        f.locked = true
        try {
          if (command === 'update_download') {
            f.downloads.push(args.version)
            return args.version
          }
          if (command === 'update_install') {
            f.installs++
            return
          }
          const channel = f.channel
          f.calls.push(channel)
          if (f.calls.length === 1) await new Promise(resolve => { f.release = resolve })
          if (f.pause) {
            f.pause = false
            await new Promise(resolve => { f.release = resolve })
            throw 'Earlier response'
          }
          if (f.offline) throw 'Update unavailable'
          if (f.current) return null
          return { version: channel === 'preview' ? '1.8.0' : '1.7.0', size: 4000000,
            channel, downloaded: channel === 'preview' }
        } finally { f.locked = false }
      }
    })
    await page.goto(origin.href)
    await page.waitForFunction(() => window.updates.locked)
    await goTo(page, 'Settings')
    await page.getByRole('button', { name: 'Update channel', exact: true }).click()
    await page.getByRole('button', { name: 'Stable', exact: true }).click()
    await page.waitForFunction(() => window.updates.channel === 'stable')
    const dialog = page.locator('.update-dialog')
    await page.evaluate(() => window.updates.release())
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('Primio')
    const result = await page.evaluate(() => ({
      checks: window.updates.calls, conflicts: window.updates.conflicts,
      text: document.querySelector('.update-dialog').innerText,
    }))
    console.log(JSON.stringify({ width, ...result }))
    if (result.conflicts || result.text.includes('Beta')) failures.push(width)
    else {
      expect(result.checks).toEqual(['preview', 'stable'])
      await expect(dialog).toContainText('Primio 1.7.0 · Stable')
      await dialog.getByRole('button', { name: 'Download update' }).click()
      await dialog.getByRole('button', { name: 'Install and restart' }).click()
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      const check = page.getByRole('button', { name: 'Check for updates', exact: true })
      await page.evaluate(() => { window.updates.pause = true })
      await check.click()
      await page.waitForFunction(() => window.updates.locked)
      // Two manual requests during the same check need only one fresh read.
      await check.click()
      await check.click()
      await page.evaluate(() => {
        window.updates.current = true
        window.updates.release()
      })
      await expect(dialog).toContainText('Your app is up to date.')
      expect(await page.evaluate(() => window.updates.calls)).toEqual(['preview', 'stable', 'stable', 'stable'])
      await page.keyboard.press('Escape')
      await page.evaluate(() => { window.updates.offline = true })
      await check.click()
      await expect(dialog.getByRole('alert')).toHaveText('Update unavailable')
      expect(await page.evaluate(() => [window.updates.conflicts, window.updates.downloads, window.updates.installs]))
        .toEqual([0, ['1.7.0'], 1])
      console.log(JSON.stringify({ width, repeated: true, conflict: false, downloads: 1, installs: 1 }))
    }
    expect(errors).toEqual([])
    await page.close()
  }
  expect(failures).toEqual([])
} finally { await browser.close() }
