import {strict as assert} from 'node:assert'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'

// Exercise the real client functions, independent of provider latency. Same
// library size and maximum history as restored from a large Primio profile.
const require = createRequire(resolve('apps/client/package.json'))
const {build} = require('esbuild')
const {chromium} = require('@playwright/test')
const bundle = await build({
  stdin: {
    contents: `export {sortCollection, collectionMembers} from './collection-rules'
      export {releaseEntries, inboxEpisodes} from './releases'
      export {todayReleases} from './today-releases'`,
    resolveDir:resolve('apps/client/src'),
  },
  platform:'browser', bundle:true, write:false, format:'iife', globalName:'bench',
  define:{'import.meta.env.DEV':'false'}, minify:true, jsx:'automatic',
})
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  const result = await page.evaluate(() => {
    const now = new Date(2026, 8, 24, 12).getTime()
    const library = Array.from({length:2000}, (_,i) => ({
      id:'m'+i, name:'Title '+i, type:i < 400 ? 'series' : 'movie',
    }))
    const progress = library.slice(-500).map((meta,i)=>({
      ...meta,videoId:meta.id,position:30,duration:120,updatedAt:now-i,watched:i%2===0,
    }))
    const shows = library.slice(0,400).map((m,i)=>({...m,videos:Array.from({length:150},(_,j)=>({
      id:m.id+':'+j, season:1, episode:j+1, title:'Episode '+j,
      released:new Date(now - (149-j)*86400000 - i*1000).toISOString(),
    }))}))
    const entries = bench.releaseEntries(shows)
    const inbox = {entries,now,inbox:{since:now-86400000}}
    const measure = fn=>{
      const times = []
      const sample = fn()
      for (let i=0;i<15;i++){
        const start = performance.now()
        for(let j=0;j<4;j++) fn()
        times.push((performance.now()-start)/4)
      }
      return {ms: +times.sort((a,b)=>a-b)[7].toFixed(3),count:sample.length,first:sample[0]?.id}
    }
    return {
      status: measure(()=>bench.sortCollection(library,[{key:'status',direction:'desc'}],library,[],progress,{})),
      today: measure(()=>bench.todayReleases(entries,progress,now)),
      notifications: measure(()=>bench.inboxEpisodes(inbox)),
    }
  })
  assert.equal(result.status.count,2000)
  assert.equal(result.status.first,'m1500')
  assert.equal(result.today.count,400)
  assert.equal(result.notifications.count,100)
  assert.equal(result.notifications.first,'series:m0:m0:149')
  console.log(browser.version(), JSON.stringify(result))
} finally {
  await browser.close()
}
