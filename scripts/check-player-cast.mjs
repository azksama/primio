import assert from 'node:assert/strict'
import { withLocalClient } from './fixtures/benchmark.mjs'

await withLocalClient(async ({url, newPage}) => {
  for (const android of [true,false]) {
    const {page, errors} = await newPage(android ? {
      viewport:{width:390,height:844},hasTouch:true, userAgent:'Mozilla/5.0 (Linux; Android 16)',
    } : {viewport:{width:1280,height:800}}, {language:'fr'})
    page.setDefaultTimeout(7500)
    await page.addInitScript(() => {
      const bridge = window.__TAURI_INTERNALS__
      const invoke = bridge.invoke
      const cast = window.testCast = {calls:[]}
      bridge.invoke = async (command, args={}) => {
        if (command === 'play_media') { cast.playback=args; return {} }
        if (command === 'secure_read' && args.key === 'playerProgress') return cast.closed
        if (command === 'google_cast') {
          cast.calls.push([args.action, args.data.id])
          return {position:62,duration:600,connected:true}
        }
        if (command === 'cast_discover') {cast.calls.push(['discover']); return []}
        return invoke(command,args)
      }
    })
    await page.goto(url)
    await page.locator('.continue-card').first().click()
    await page.locator('.source-play').first().click()
    await page.locator('.source-confirm .primary').click()
    await page.waitForFunction(() => window.testCast.playback)
    const handle = android ? 'google' : 'google:fixture'
    assert.ok(await page.evaluate(id => {
      const cast = window.testCast
      const {playerExtra, progressContext} = cast.playback
      const context = {...JSON.parse(progressContext),castConnected:id}
      cast.closed = JSON.stringify({context,closed:true,position:42,duration:600,updatedAt:Date.now()+1})
      window.dispatchEvent(new Event('focus'))
      return JSON.parse(playerExtra).canCast
    },handle))
    const panel=page.locator('dialog.cast-panel')
    await panel.getByText('Chromecast').waitFor()
    await panel.getByText('1:02').waitFor()
    assert.deepEqual(await page.evaluate(()=>window.testCast.calls),[['status',handle]])
    assert.ok(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+1))
    if (process.env.PRIMIO_CAST_FIXTURES) await page.screenshot({path:process.env.PRIMIO_CAST_FIXTURES+'/cast-'+(android?'phone':'desktop')+'.png'})
    await panel.getByLabel('Pause',{exact:true}).click()
    await panel.getByLabel('Lecture',{exact:true}).click()
    await panel.locator('[type="range"]').press('ArrowRight')
    await page.waitForFunction(()=>window.testCast.calls.some(([op])=>op==='seek'))
    await panel.getByText('Arrêter').click()
    await page.waitForFunction(()=>window.testCast.calls.some(([op])=>op==='stop'))
    const commands=await page.evaluate(()=>window.testCast.calls.filter(([op])=>op!=='status'&&op!=='discover'))
    assert.deepEqual(commands,['pause','play','seek','stop'].map(op=>[op,handle]))
    assert.deepEqual(errors,[])
    console.log('Cast handoff, single load, status, controls OK',android?'phone':'desktop')
    await page.close()
  }
})
