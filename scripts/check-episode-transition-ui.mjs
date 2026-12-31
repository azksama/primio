import assert from 'node:assert/strict'
import { expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { withLocalClient } from './fixtures/benchmark.mjs'
import { goTo } from './fixtures/navigation.mjs'

// Real recommendations, source selection, queue, progress and preload code.
// Only providers, network probing and the native player boundary are simulated.
await withLocalClient(async ({ url, newPage }) => {
  for (const [width, mode] of [[820, 'prepared'],[820, 'movies'], [390, 'in-flight'], [820, 'incompatible'], [390, 'manual']]) {
    const { page, errors } = await newPage({
      viewport: { width, height: 900 }, hasTouch: true, userAgent: 'Mozilla/5.0 (Android 16)',
    }, { opening: { tablet: width >= 600, reduced: true } })
    page.setDefaultTimeout(7500)
    await page.addInitScript(mode => {
      const bridge = window.__TAURI_INTERNALS__
      const callbacks = [], listeners = {}
      const stats = window.stats = { probes: 0, requests: 0, dialogs: 0, releases: [], plays: [] }
      const invoke = bridge.invoke
      bridge.transformCallback = fn => callbacks.push(fn) - 1
      bridge.invoke = async (command, args = {}) => {
        if (command === 'plugin:event|listen') {
          listeners[args.event] = callbacks[args.handler]
          return args.handler
        }
        if (command === 'play_media') {
          stats.plays.push({ at: performance.now(), extra: JSON.parse(args.playerExtra), context: JSON.parse(args.progressContext) })
          return
        }
        if (command === 'unmetered_connection') return mode !== 'manual'
        if (command === 'probe_stream') {
          if (args.url.includes('/next')) {
            stats.probes++
            await new Promise(resolve => setTimeout(resolve, 750))
            stats.checked = true
          }
          return { status: 'ready', ms: 750 }
        }
        if (command === 'warm_episode') { stats.warm = args.key; return true }
        if (command === 'update_media' && args.releaseEpisode) stats.releases.push(args.session)
        const value = await invoke(command, args)
        if (command === 'secure_read' && args.key === 'state' && value) {
          const state = JSON.parse(value)
          for (const profile of [state, ...state.profiles]) {
            if(mode==='movies') profile.progress=profile.progress.filter(p=>p.type!=='movie')
            Object.assign(profile.settings, { smartPreload: true, autoNextEpisode: mode!=='movies' })
          }
          return JSON.stringify(state)
        }
        if (command !== 'fetch_json') return value
        for (const meta of value?.metas ?? (value?.meta ? [value.meta] : [])) {
          for (const episode of meta.videos ?? []) episode.released = '2024-01-01T00:00:00Z'
        }
        if (value?.streams) {
          const next = decodeURIComponent(args.url).includes(mode==='movies'?'qa3':'qa1:1:2')
          const host = new URL(args.url).hostname
          if (next) stats.requests++
          if (next && mode === 'in-flight' && host === 'qb.example') {
            await new Promise(resolve => setTimeout(resolve, 2300))
            stats.otherProviderComplete = true
          }
          return { streams: [{
            name: next && mode === 'incompatible' ? '720p WEBRip' : '1080p WEB-DL',
            url: 'https://media.example/' + (next ? 'next' : 'first') + host + '.mp4',
          }] }
        }
        return value
      }
      window.progress = (action = '') => {
        const { context, extra } = stats.plays[0]
        const event = {
          context:{...context,sleepSession:{count:1,shift:150}}, position: action ? 1400 : 1200, duration: 1400, closed: !!action, updatedAt: Date.now(),
          ...(action ? { actionId: 'next-1', autoPlay: action === 'next',
            requestedVideoId: action === 'next' ? extra.nextVideoId : context.videoId } : {}),
        }
        listeners['player-progress']({ payload: event })
      }
    }, mode)
    await page.goto(url)
    await goTo(page, 'My list')
    if(mode==='movies'){
      await page.locator('main:visible .queue-start').last().click()
      await page.locator('.movie-queue .primary').click()
      await page.waitForFunction(()=>window.stats.plays.length===1,null,{timeout:5000})
    }else{
      await page.locator('main:visible').getByRole('button', { name: 'QA Series 1', exact: true }).first().click()
      await page.locator('.detail-play:visible, .mobile-play:visible').first().click()
      await expect(page.locator('.source-play')).toHaveCount(2)
      await page.locator('.source-play').first().click()
      await page.locator('.source-confirm .primary').click()
    }
    await expect(page.locator('dialog.source-dialog')).toHaveCount(0)
    assert.equal(await page.evaluate(() => window.stats.plays[0].extra.nextVideoId), mode==='movies'?'qa3':'qa1:1:2')
    await page.evaluate(() => {
      new MutationObserver(records => {
        for (const record of records) for (const node of record.addedNodes) {
          if (node.matches?.('dialog.source-dialog') || node.querySelector?.('dialog.source-dialog')) window.stats.dialogs++
        }
      }).observe(document.body, { childList: true, subtree: true })
      window.progress()
    })
    if (mode === 'prepared' || mode==='movies') await page.waitForFunction(() => window.stats.warm)
    if (mode === 'in-flight' || mode === 'incompatible') await page.waitForFunction(() => window.stats.requests === 2)
    await page.evaluate(mode => {
      window.stats.tap = performance.now()
      const action = mode === 'manual' ? 'manual' : 'next'
      window.progress(action)
      window.progress(action)
    }, mode)
    if (mode === 'prepared' || mode==='movies' || mode === 'in-flight') {
      await page.waitForFunction(() => window.stats.plays.length === 2)
      const stats = await page.evaluate(() => window.stats)
      const [first, next] = stats.plays
      console.log(JSON.stringify({ width, mode, tapToCommandMs: Math.round(next.at - stats.tap),
        dialogs: stats.dialogs, probes: stats.probes, checkedBeforeTap: !!stats.warm && stats.checked }))
      assert.deepEqual(next.extra.sleepSession,{count:1,shift:150})
      if(mode==='movies'){assert.equal(next.context.meta.id,'qa3');assert.equal(next.extra.movieNext,'QA Movie 6');assert.equal(first.extra.autoNextEpisode,true)}
      assert.equal(first.extra.allowEpisodeHandoff, true)
      assert.equal(next.context.videoId, first.extra.nextVideoId)
      assert.notEqual(next.context.playbackSession, first.context.playbackSession)
      assert.equal(stats.probes, 1)
      assert.equal(stats.requests, 2)
      assert.equal(stats.dialogs, 0)
      assert.deepEqual(stats.releases, [])
      if (mode === 'prepared'||mode==='movies') assert.equal(next.extra.warmKey, stats.warm)
      else assert.equal(stats.otherProviderComplete, undefined)
    } else {
      await expect(page.locator('dialog.source-dialog')).toBeVisible()
      await expect(page.locator('.source-play').first()).toBeVisible()
      const stats = await page.evaluate(() => window.stats)
      assert.equal(stats.plays.length, 1)
      assert.deepEqual(stats.releases, mode === 'manual' ? [] : [stats.plays[0].extra.mediaSession])
    }
    assert.deepEqual(errors, [])
    await page.close()
  }
})
