import assert from 'node:assert/strict'
import {withLocalClient} from './fixtures/benchmark.mjs'

// The native bridge owns the once-per-process claim. This check covers the
// actual bundled artwork, audio decoding, overlay and cancellation in Chromium.
await withLocalClient(async ({url, newPage}) => {
  for (const [mode, flags, width, height] of [
    ['landscape', {}, 1280, 720],
    ['portrait', {sound:false}, 390, 844],
    ['key', {}, 960, 540],
    ['background', {}, 800, 1280],
    ['reduced', {reduced:true}, 390, 844],
    ['system', {}, 1280, 800],
    ['resume', {play:false}, 800, 1280],
    ['slow', {delay:1400}, 390, 844],
    ['missing', {}, 1280, 720],
  ]) {
    const opening = {play:true, sound:true, reduced:false, ...flags}
    const {page, errors} = await newPage({
      viewport:{width,height}, reducedMotion: mode === 'system' ? 'reduce' : 'no-preference',
    }, {opening})
    page.setDefaultTimeout(4500)
    const requests = []
    page.on('request', req => {
      if (/brand\/(ribbon-|ambience)/.test(req.url())) requests.push(req.url().slice(url.length))
    })
    if (mode === 'missing') await page.route('**/ribbon-*.svg', route=>route.abort())
    await page.addInitScript(()=>{
      window.sounds = []
      const createAudio = window.Audio
      window.Audio = function(src) {
        const element = new createAudio(src)
        window.sounds.push(element)
        return element
      }
    })
    await page.goto(url)
    const splash = page.locator('.primio-opening')
    const home = page.locator('.hero .primary').first()
    if (['landscape','portrait','key','background'].includes(mode)) {
      await page.locator('.primio-opening.playing img').waitFor()
      assert.equal(await splash.locator('img').getAttribute('src'),
        '/brand/ribbon-' + (width > height ? 'landscape' : 'portrait') + '.svg')
      await home.waitFor()
      assert.equal(await splash.count(),1,'Loading the home screen should overlap the opening')
      if (mode === 'landscape') {
        await page.waitForFunction(()=>window.sounds[0]?.readyState >= 2)
        const duration = await page.evaluate(()=>window.sounds[0].duration)
        assert.ok(Math.abs(duration-1.8) < .05)
      } else if (mode === 'key') {
        await page.keyboard.press('Enter')
        assert.equal(await splash.count(),0)
        assert.equal(await page.locator('dialog[open]').count(),0)
      } else if (mode === 'background') {
        await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')))
        assert.equal(await splash.count(),0)
      } else {
        await page.mouse.click(width/2,height/2)
        assert.equal(await splash.count(),0)
      }
    }
    await splash.waitFor({state:'detached'})
    if (mode === 'slow') await page.waitForTimeout(600)
    await home.waitFor()
    assert.equal(await splash.count(),0)
    if (['reduced','resume','system','slow'].includes(mode)) assert.deepEqual(requests,[])
    const audio = await page.evaluate(()=>window.sounds.map(el=>el.paused))
    assert.deepEqual(audio,['landscape','key','background'].includes(mode) ? [true] : [])
    assert.deepEqual(errors,[])
    console.log('Opening OK',mode, requests)
    await page.close()
  }
})
