import { strict as assert } from 'node:assert'
import { withLocalClient } from './fixtures/benchmark.mjs'

// A large but valid genre list from a single provider. No network or provider time.
await withLocalClient(async ({url, newPage, version}) => {
  for (const size of [25, 300]) {
    const {page,errors} = await newPage({viewport:{width:820,height:1180}})
    await page.addInitScript(size => {
      const bridge = window.__TAURI_INTERNALS__, invoke = bridge.invoke
      bridge.invoke = async (command,args = {}) => {
        const result = await invoke(command,args)
        if (command === 'fetch_json' && args.url.endsWith('/manifest.json')) {
          const options = Array.from({length:size}, (_,i) => 'Film genre '+(i*53 % size))
          result.catalogs[0].extra.find(e=>e.name==='genre').options.push(...options)
        }
        return result
      }
    },size)
    await page.goto(url)
    await page.getByRole('navigation').getByRole('button',{name:'Explore',exact:true}).click()
    const box = page.getByRole('combobox',{name:'Search for a title',exact:true})
    await box.waitFor()
    await page.locator('.search-filter-toggle').click()
    await page.locator('.explorer-filters .choice button').first().waitFor({timeout:3000})
    await page.waitForTimeout(500)
    const result = await box.evaluate(async el => {
      const times = []
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      el.focus()
      for (const char of 'nebula99') {
        const start = performance.now()
        set.call(el,el.value + char)
        el.dispatchEvent(new Event('input',{bubbles:true}))
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
        times.push(Math.round(performance.now()-start))
      }
      return {text:el.value,times}
    })
    assert.equal(result.text,'nebula99')
    await box.fill('')
    await page.waitForTimeout(350)
    await page.locator('.explorer-filters .choice').last().locator('button').first().click()
    await page.locator('.choice-options button').first().waitFor({timeout:3000})
    const options = await page.locator('.choice-options button').count()
    assert.ok(options >= size, 'Expected genre options, got '+options)
    const sorted = [...result.times].sort((a,b)=>a-b)
    const medianMs = sorted[4]
    console.log(JSON.stringify({version,options,medianMs,frames:result.times}))
    if(process.argv.includes('--check')) assert.ok(medianMs<100)
    assert.deepEqual(errors,[])
    await page.close()
  }
})
