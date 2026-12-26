import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'

const browser=await chromium.launch()
try {
  for(const width of [390,320,1440]){
    const mobile=width<800
    const page=await browser.newPage({viewport:{width,height:844},hasTouch:mobile,
      ...(mobile?{userAgent:'Mozilla/5.0 (Linux; Android 16) Mobile'}:{})})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await prepareDiscoveryFixtures(page)
    await page.addInitScript(()=>{
      const bridge=window.__TAURI_INTERNALS__
      const invoke=bridge.invoke
      const name='QA Anime 11 et les extraordinaires aventures des derniers gardiens du phare oublié des îles de la mer du Nord au bout du monde'
      const videos=Array.from({length:2400},(_,i)=>{
        const season=1+Math.floor(i/40), episode=i%40+1
        return {id:'qa11:'+season+':'+episode,season,episode,title:'Chapitre '+(i+1),thumbnail:'/avatars/04.jpg',
          released:new Date(Date.now()+(i===2399?90000000:-120000)).toISOString()}
      })
      bridge.invoke=async(command,args={})=>{
        if(command==='copy_text'){ window.copiedTitle=args.text; return }
        const result=await invoke(command,args)
        if(command==='secure_read'&&args.key==='state'){
          const state=JSON.parse(result)
          for(const profile of [state,...state.profiles]){
            profile.settings.uiLanguage='fr'
            for(const p of profile.progress)if(p.id==='qa11')p.videoId='qa11:32:17'
          }
          return JSON.stringify(state)
        }
        if(command==='fetch_json'&&result?.meta?.id==='qa11')return {meta:{...result.meta,name,videos}}
        return result
      }
    })
    await page.goto(process.env.PRIMIO_UI_URL??'http://127.0.0.1:1420')
    await expect(page.locator('.hero').first()).toBeVisible()
    await page.keyboard.press('Control+k')
    const input=page.locator('dialog.quick-search input')
    await input.fill('QA Anime 11')
    await input.press('Enter')
    const title=page.locator('.copy-title')
    await expect(title).toHaveAttribute('aria-expanded','false')
    await title.click()
    await expect(title).toHaveAttribute('aria-expanded','true')
    const fullTitle=await title.getAttribute('title')
    expect(fullTitle).toContain('QA Anime 11')
    await expect(title).toHaveRole('heading')
    await expect(title).toHaveAccessibleName(fullTitle+' · Copier le titre')
    await title.press('Enter')
    await expect.poll(()=>page.evaluate(()=>window.copiedTitle)).toBe(fullTitle)
    await expect(title).toHaveAttribute('aria-expanded','true')
    await title.press('Space')
    await expect(title).toHaveAttribute('aria-expanded','false')
    await expect(page.locator('.season-select')).toHaveText(/32/)
    const current=page.locator('.episode-entry[data-current=true]')
    await expect(current).toContainText('17.')
    expect(await page.locator('.episode-entry').count()).toBeLessThanOrEqual(24)
    expect(await page.locator('.episode-list').evaluate(el=>getComputedStyle(el).flexDirection)).toBe(mobile?'column':'row')
    await expect(page.locator('.next-air')).toContainText('S60 E40')
    await page.locator('.next-air').click()
    await expect(page.locator('.next-air')).toContainText(/20\d\d/)
    await page.locator('.next-air').click()
    if(process.env.PRIMIO_QA_OUT)await page.screenshot({path:process.env.PRIMIO_QA_OUT+'/long-'+width+'.png'})
    await page.locator('.season-select').click()
    await expect(page.locator('.season-dialog input')).toHaveCount(0)
    await page.locator('.season-ranges button').last().click()
    await expect(page.locator('.season-rows button')).toHaveCount(10)
    await page.locator('.season-rows button').last().click()
    await expect(page.locator('.season-select')).toHaveText(/60/)
    await page.locator('.episode-ranges button').last().click()
    await expect(page.locator('.episode-entry').last()).toContainText('40.')
    expect(await page.locator('.feature-detail').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
    expect(errors).toEqual([])
    console.log('PASS long title, 60 seasons, 2400 episodes, countdown',width)
    await page.close()
  }
} finally { await browser.close() }
