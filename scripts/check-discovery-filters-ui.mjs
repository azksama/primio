import assert from 'node:assert/strict'
import { expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { withLocalClient } from './fixtures/benchmark.mjs'
import { goTo } from './fixtures/navigation.mjs'

await withLocalClient(async ({ url, newPage }) => {
  for (const width of [390,820,1440]) {
    const {page,errors} = await newPage(
      {viewport:{width,height:900},hasTouch:width<1440,userAgent:width<1440?'Mozilla/5.0 (Android 16)':'Primio Windows'},
      {language:'fr',opening:{tablet:width===820,reduced:true}},
    )
    page.setDefaultTimeout(7500)
    await page.addInitScript(()=>{
      const bridge=window.__TAURI_INTERNALS__, invoke=bridge.invoke
      window.queries=[]
      bridge.invoke=async (cmd,args={})=>{
        if(cmd==='fetch_json'){
          const u=new URL(args.url)
          const first = u.hostname==='qa.example'
          if (['qa.example','qb.example'].includes(u.hostname)) {
            const provider=first?'Cinemeta':'Atlas'
            if(u.pathname.endsWith('manifest.json')){
              return {id:provider.toLowerCase(),name:provider,version:'1',types:['movie'],resources:['catalog'],
                catalogs:(first?['popular','new']:['originals']).map(id=>({
                  type:'movie',name:id,id,extra:[{name:'search'},{name:'genre',options:first?['Comedy','Drama']:['Comédie','Drame']}],
                }))}
            }
            if(u.pathname.includes('/catalog/')){
              const route = decodeURIComponent(u.pathname)
              window.queries.push([provider,route])
              const drama = /genre=Drama|genre=Drame/.test(route)
              return {metas:[{type:'movie',id:provider+(drama?'2':'1'),name:'Nebula '+provider,genres:drama?['Drama']:['Comedy'],
                poster:'/avatars/02.jpg',releaseInfo:'2025',imdbRating:'8.2',country:'France',runtime:'95 min'}]}
            }
          }
        }
        return invoke(cmd,args)
      }
    })
    await page.goto(url)
    await goTo(page,'Explorer')
    await page.locator('.type-chips button').nth(1).click()
    await page.locator('.search-filter-toggle').click()
    const field=page.locator('.discovery-controls input').first()
    await field.fill('2024')
    const results=page.locator('main:visible .search-section')
    await expect(results).toContainText('Nebula Cinemeta')
    await expect(results).toContainText('Nebula Atlas')
    const choose = async (position,label)=>{
      await page.locator('.explorer-filters .choice').nth(position).locator('button').first().click()
      await page.locator('.choice-options:visible button').filter({hasText:label}).first().click()
    }
    await choose(1,'Comédie')
    await expect.poll(()=>page.evaluate(()=>window.queries.some(([p,u])=>p==='Atlas' && u.includes('genre=Comédie')))).toBe(true)
    await page.locator('.search-box input').first().fill('Nebula')
    await expect.poll(()=>page.evaluate(()=>window.queries.some(([p,u])=>p==='Atlas' && u.includes('genre=Comédie') && /search=nebula/i.test(u)))).toBe(true)
    await expect(results).toContainText('Nebula Atlas')
    await page.locator('.search-box input').first().press('Enter')
    await expect(page.locator('.search-suggestions')).toHaveCount(0)
    await choose(1,'Drame')
    await expect.poll(()=>page.evaluate(()=>window.queries.some(([p,u])=>p==='Atlas' && u.includes('genre=Drame') && /search=nebula/i.test(u)))).toBe(true)
    await expect(results).toContainText('Nebula Atlas')
    await expect(results).toContainText('Nebula Cinemeta')
    await results.locator('.poster').first().scrollIntoViewIfNeeded()
    await expect(page.locator('.search-criteria')).toContainText('Films')
    if(process.env.PRIMIO_MEDIA_QA)await page.screenshot({path:process.env.PRIMIO_MEDIA_QA+'/filters-'+width+'.png'})
    await choose(0,'Atlas')
    await expect(results).toContainText('Nebula Atlas')
    await expect(results).not.toContainText('Nebula Cinemeta')
    await field.fill('2026')
    await expect(results).toHaveCount(0)
    assert.deepEqual(errors,[])
    console.log('PASS',width,'Explorer: multiple providers, aliases, text, year, scope')
    await page.close()
  }
})
