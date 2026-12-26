import { goTo } from './fixtures/navigation.mjs'
import { createRequire } from 'node:module'
import { mkdir, writeFile } from 'node:fs/promises'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'
const require = createRequire(new URL('../apps/client/package.json', import.meta.url))
const { chromium, expect } = require('@playwright/test')
const root = new URL('../', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')
const output = root + '.impeccable/review/plugins'
await mkdir(output, { recursive:true })
const browser = await chromium.launch({ headless:true }), results=[]
try {
  for(const width of [1440,390,1024]) {
    const page = await browser.newPage({ viewport:{width,height:width===390?844:900},hasTouch:width<1100,userAgent:width<1100?'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36':undefined })
    page.setDefaultTimeout(10000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await prepareDiscoveryFixtures(page)
    await page.addInitScript(()=>{
      const original=window.__TAURI_INTERNALS__.invoke
      const plugins=[
        {schemaVersion:2,id:'primio.oled',name:'OLED',version:'1.0.0',author:'Primio',description:'Noir pur et contraste renforcé.',category:'theme',enabled:true,permissions:['theme'],theme:{background:'#000000',surface:'#121212',accent:'#FFFFFF',text:'#FFFFFF',muted:'#C4C4C4',radius:12}},
        {schemaVersion:2,id:'primio.star-wars',name:'Star Wars',version:'1.0.0',author:'Primio',description:'Les neuf films de la saga Skywalker dans l’ordre de sortie.',enabled:true,permissions:['watchOrder'],watchOrder:[{id:'release',title:'Star Wars',order:'release',entries:[{id:'tt0076759',type:'movie',name:'A New Hope'}]}]},
        {schemaVersion:2,id:'personal.sources',name:'QA source preferences',version:'1.0.0',author:'QA',description:'Synthetic source configuration for UI checks.',icon:'https://qa.example/plugin-icon.svg',permissions:['sources'],sources:{prefer:['1080p'],hide:['CAM']},enabled:true},
      ]
      window.__TAURI_INTERNALS__.invoke=async(command,args={})=>{
        if(command==='secure_read'&&args.key==='plugins') return sessionStorage.getItem('qa-plugins')??JSON.stringify(plugins)
        if(command==='secure_read'&&args.key==='state'&&sessionStorage.getItem('qa-state')) return sessionStorage.getItem('qa-state')
        if(command==='secure_write'&&['state','plugins'].includes(args.key)) {
          sessionStorage.setItem('qa-'+args.key,args.value)
          if(args.key==='state') window.__qaState=JSON.parse(args.value)
          if(args.key==='plugins') window.__qaPlugins=JSON.parse(args.value)
        }
        if(command==='fetch_json'&&args.url.includes('/meta/movie/tt')){
          const id=args.url.split('/').at(-1).replace('.json','')
          const names={tt0120915:'The Phantom Menace',tt0121765:'Attack of the Clones',tt1185834:'Star Wars: The Clone Wars',tt0121766:'Revenge of the Sith',tt3778644:'Solo: A Star Wars Story',tt3748528:'Rogue One: A Star Wars Story',tt0076759:'A New Hope',tt0080684:'The Empire Strikes Back',tt0086190:'Return of the Jedi',tt30825738:'The Mandalorian and Grogu',tt2488496:'The Force Awakens',tt2527336:'The Last Jedi',tt2527338:'The Rise of Skywalker'}
          return {meta:{id,type:'movie',name:names[id]??'Synthetic film',poster:'/avatars/04.jpg',genres:['Adventure'],releaseInfo:'2026',description:'Synthetic metadata for layout verification.'}}
        }
        return original(command,args)
      }
    })
    await page.route('**/qa-logo.svg',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="500" height="170"><text x="250" y="115" text-anchor="middle" fill="white" font-size="76">QA Story</text></svg>'}))
    await page.route('https://qa.example/plugin-icon.svg',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="52" height="52"><rect width="52" height="52" rx="12" fill="#26CBA8"/><path d="M20 15 38 26 20 37Z" fill="white"/></svg>'}))
    await page.goto(process.env.PRIMIO_UI_URL??'http://127.0.0.1:9477',{waitUntil:'domcontentloaded'})
    const openPlugins=async()=>{
      await goTo(page, 'Settings')
      await page.getByRole('button',{name:/^Plugins\s/}).click()
      await expect(page.locator('.installed-plugins')).toBeVisible()
    }
    const capture=async(name)=>{
      await page.evaluate(()=>document.fonts.ready)
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' overflow').toBe(true)
      await page.screenshot({path:`${output}/${width}-${name}.png`})
    }
    await openPlugins()
    await expect(page.locator('.installed-plugin')).toHaveCount(3)
    await expect(page.locator('.installed-plugin .plugin-art')).toHaveCount(3)
    await expect.poll(()=>page.locator('.installed-plugin .plugin-art img').evaluate(n=>n.complete&&n.naturalWidth>0)).toBe(true)
    await expect(page.locator('.plugin-store')).toHaveCount(0)
    expect(await page.locator('.installed-plugin').nth(1).locator('.installed-title small').textContent()).toContain('1.1.0')
    await capture('installed')
    await expect(page.getByRole('heading',{name:'OLED',exact:true})).toHaveCount(0)
    await expect.poll(()=>page.evaluate(()=>window.__qaPlugins?.map(p=>p.id))).toEqual(['primio.star-wars','personal.sources'])
    const builtin=page.locator('.installed-plugin').first()
    await builtin.getByRole('button',{name:'Configure',exact:true}).click()
    const introDialog=page.getByRole('dialog',{name:'Primio Intro Skipper',exact:true})
    const before=await introDialog.getByRole('switch').first().getAttribute('aria-checked')
    await introDialog.getByRole('switch').first().click()
    await introDialog.getByRole('button',{name:'Cancel',exact:true}).click()
    await builtin.getByRole('button',{name:'Configure',exact:true}).click()
    await expect(introDialog.getByRole('switch').first()).toHaveAttribute('aria-checked',before)
    await introDialog.getByRole('switch').first().click()
    await capture('intro')
    await introDialog.getByRole('button',{name:'Save',exact:true}).click()
    await expect.poll(()=>page.evaluate(()=>window.__qaState.settings.autoNextEpisode)).toBe(before!=='true')
    const guide=page.locator('.installed-plugin').filter({has:page.getByRole('heading',{name:'Star Wars',exact:true})})
    await guide.getByRole('button',{name:'Configure',exact:true}).click()
    const guideDialog=page.getByRole('dialog',{name:'Star Wars',exact:true})
    await expect(guideDialog.getByRole('button',{name:'Watch order',exact:true})).toContainText('Chronological')
    await capture('guide')
    await guideDialog.getByRole('button',{name:'Save',exact:true}).click()
    await goTo(page, 'My list')
    await expect(page.locator('.library-title')).toContainText('My list')
    await expect.poll(()=>page.evaluate(()=>window.__qaState?.collections?.[0]?.items.length)).toBe(13)
    const expected=['tt0120915','tt0121765','tt1185834','tt0121766','tt3778644','tt3748528','tt0076759','tt0080684','tt0086190','tt30825738','tt2488496','tt2527336','tt2527338']
    expect(await page.evaluate(()=>window.__qaState.collections[0].items.map(key=>JSON.parse(key)[1]))).toEqual(expected)
    await expect(page.locator('.poster-grid .poster').first()).toContainText('The Phantom Menace')
    await expect.poll(()=>page.evaluate(()=>window.__qaState.library.filter(m=>m.id.startsWith('tt')&&!!m.poster).length)).toBe(13)
    await page.evaluate(()=>scrollTo(0,0))
    await capture('watch-collection')
    await page.reload()
    await goTo(page, 'My list')
    await page.locator('.collection-covers button').filter({hasText:'Star Wars'}).click()
    await expect(page.locator('.poster-grid .poster').first()).toContainText('The Phantom Menace')
    await openPlugins()
    const source=page.locator('.installed-plugin').filter({has:page.getByRole('heading',{name:'QA source preferences',exact:true})})
    await source.getByRole('button',{name:'Configure',exact:true}).click()
    const sourceDialog=page.getByRole('dialog',{name:'QA source preferences',exact:true})
    let preferred=sourceDialog.getByRole('textbox',{name:/Preferred terms/})
    await preferred.fill('temporary')
    await sourceDialog.getByRole('button',{name:'Close',exact:true}).click()
    expect(await page.evaluate(()=>window.__qaPlugins?.find(p=>p.id==='personal.sources')?.sources.prefer)).toEqual(['1080p'])
    await source.getByRole('button',{name:'Configure',exact:true}).click()
    preferred=sourceDialog.getByRole('textbox',{name:/Preferred terms/})
    await expect(preferred).toHaveValue('1080p')
    await preferred.fill('2160p, MULTI')
    await sourceDialog.getByRole('button',{name:'Save',exact:true}).click()
    await expect.poll(()=>page.evaluate(()=>window.__qaPlugins?.find(p=>p.id==='personal.sources')?.sources.prefer)).toEqual(['2160p','MULTI'])
    await page.getByRole('button',{name:'Open plugin store',exact:true}).click()
    await expect(page.locator('.plugin-store')).toBeVisible()
    await page.evaluate(()=>scrollTo(0,0))
    await capture('store')
    await page.locator('.page-head').getByRole('button',{name:'Back',exact:true}).click()
    await expect(page.locator('.installed-plugins')).toBeVisible()
    await expect(page.locator('.plugin-store')).toHaveCount(0)
    await page.getByRole('button',{name:'Uninstall Star Wars',exact:true}).click()
    await expect(page.getByRole('dialog',{name:'Uninstall Star Wars'})).toBeVisible()
    await page.getByRole('button',{name:'Confirm uninstall'}).click()
    await goTo(page, 'My list')
    expect(await page.evaluate(()=>window.__qaState.collections.length)).toBe(1)
    await page.getByRole('button',{name:'Edit collection',exact:true}).click()
    const dialog=page.getByRole('dialog',{name:'Collection',exact:true})
    await dialog.getByRole('button',{name:'Delete',exact:true}).click()
    await expect.poll(()=>page.evaluate(()=>window.__qaState.collections.length)).toBe(0)
    await page.reload()
    await expect.poll(()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('qa-state')).collections.length)).toBe(0)
    await openPlugins()
    await page.getByRole('button',{name:'Open plugin store',exact:true}).click()
    await page.getByRole('textbox',{name:'Search plugins',exact:true}).fill('Star Wars')
    await page.locator('.store-entry').getByRole('button',{name:'Install',exact:true}).click()
    await page.getByRole('dialog').getByRole('button',{name:'Authorize and install',exact:true}).click()
    await expect(page.locator('.installed-plugins')).toBeVisible()
    await expect.poll(()=>page.evaluate(()=>window.__qaState.collections.length)).toBe(1)
    expect(await page.evaluate(()=>window.__qaState.collections[0].items.map(key=>JSON.parse(key)[1]))).toEqual(expected)
    expect(errors).toEqual([])
    results.push({width,overflow:false,modalSaveCancel:true,retiredThemesRemoved:true,builtinSettingsStaged:true,chronology13:true,collectionRestored:true,pluginSettingsSaved:true,uninstallPreservesCollection:true,deletedCollectionStaysDeleted:true,installCreatesCollection:true,errors})
    await page.close()
  }
  await writeFile(output+'/results.json',JSON.stringify(results,null,2)+'\n')
  console.log(JSON.stringify(results,null,2))
}finally{await browser.close()}
