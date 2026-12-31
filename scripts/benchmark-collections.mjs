import { strict as assert } from 'node:assert'
import { withLocalClient } from './fixtures/benchmark.mjs'

// Real production bundle, deterministic local fixtures. Count native requests and
// measure from a DOM click to the frame following the visible result.
const check = process.argv.includes('--check')
const median = xs => xs.sort((a,b) => a-b)[Math.floor(xs.length/2)]
await withLocalClient(async ({ url, newPage, version }) => {
  for (const [size, count] of [[120, 6], [2000, 40], [120, 0]]) {
    const samples = []
    for (let run = 0; run < (count ? 5 : 2); run++) {
      const { page, errors } = await newPage({ viewport: { width: 820, height: 1180 }, hasTouch: true })
      await page.addInitScript(({size, count}) => {
        const invoke = window.__TAURI_INTERNALS__.invoke
        const books = Array.from({length:size}, (_,i) => ({
          type:'movie', id:'local'+i, name:'Volume '+i+' / set '+(i%10),
          poster: count || i !== size - 1 ? '/avatars/01.jpg' : undefined,
        }))
        const collections = Array.from({length:count}, (_,i) => ({
          id:'group-'+i, name:'Set '+i, items:[], rules:{version:1,match:'all',groups:[
            {id:'g',match:'all',conditions:[
              {id:'type',field:'type',operator:'is',value:'movie'},
              {id:'name',field:'name',operator:'contains',value:'set '+(i%10)},
            ]},
          ]},
        }))
        // Keep speculative viewport prefetch out of the cover-repair metric.
        Object.defineProperty(navigator, 'connection',{configurable:true,value:{saveData:true}})
        window.stats = {meta:0, titles:[]}
        window.__TAURI_INTERNALS__.invoke = async (command,args={}) => {
          if (command === 'secure_read' && args.key === 'state') {
            const state = JSON.parse(await invoke(command,args))
            for(const data of [state,state.profiles[0]]) Object.assign(data,{library:books,collections,progress:[]})
            return JSON.stringify(state)
          }
          if (command === 'secure_write' && args.key === 'state') {
            const saved = JSON.parse(args.value)
            if (saved.library?.at(-1)?.poster === '/avatars/02.jpg') window.repaired = true
          }
          if (command === 'fetch_json') {
            const id = args.url.match(/\/meta\/movie\/local(\d+)\.json/)
            if (id) {
              window.stats.meta++
              window.stats.titles.push(+id[1])
              return {meta:{...books[+id[1]],poster:'/avatars/02.jpg',description:'Restored cover'}}
            }
          }
          return invoke(command,args)
        }
      },{size,count})
      await page.goto(url)
      const list = page.getByRole('navigation').getByRole('button',{name:'My list',exact:true})
      await list.waitFor()
      await page.waitForTimeout(300)
      const measure = (el, selector) => el.evaluate((button, selector) => new Promise(resolve => {
        const start = performance.now()
        button.click()
        const frame = () => {
          if (document.querySelector(selector))
            requestAnimationFrame(() => resolve(Math.round(performance.now()-start)))
          else if (performance.now()-start > 8000) resolve(-1)
          else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }),selector)
      // Measure the extra work of My list separately from home recommendations.
      await page.evaluate(()=>{window.stats={meta:0, titles:[]}})
      const open = await measure(list,'.selectable-poster')
      assert.ok(open > 0)
      const covers = page.locator('.collection-covers button')
      let select
      if (count) {
        await covers.nth(count).waitFor({state:'attached',timeout:10000})
        assert.equal(await covers.count(),count+1)
        assert.equal(+(await covers.nth(1).locator('small').innerText()).split(' ')[0],size/10)
        select = await measure(covers.nth(2),'.collection-covers button:nth-child(3)[aria-pressed="true"]')
        assert.ok(select > 0)
        assert.match(await page.locator('.selectable-poster').first().getAttribute('aria-label'), /set 1$/)
      } else {
        await page.waitForFunction(()=>window.stats.titles.includes(119),undefined,{timeout:5000})
        await page.waitForFunction(() => window.repaired, undefined, {timeout:5000})
        await page.waitForTimeout(600)
      }
      const {meta, titles} = await page.evaluate(()=>window.stats)
      assert.deepEqual(errors,[])
      samples.push({open,select,meta,unique:new Set(titles).size})
      await page.close()
    }
    const result = { version, size, count, openMs:median(samples.map(r=>r.open)),
      selectMs:count?median(samples.map(r=>r.select)):undefined, meta:Math.max(...samples.map(r=>r.meta)), samples }
    console.log(JSON.stringify(result))
    if (check) {
      assert.ok(samples.every(s => s.unique === (count ? 0 : 1)))
      assert.ok(result.meta <= (count ? 0 : 2))
      assert.ok(result.openMs < 350 && (!count || result.selectMs < 200))
    }
  }
})
