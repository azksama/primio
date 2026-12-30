import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'

const browser=await chromium.launch()
try {
 for(const width of [390,768,1024,1440]) {
  const android=width!==1440
  const page=await browser.newPage({viewport:{width,height:844},hasTouch:android,...(android?{userAgent:'Mozilla/5.0 (Linux; Android 16) Mobile'}:{})})
  page.setDefaultTimeout(5800)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await prepareDiscoveryFixtures(page)
  await page.addInitScript(()=>{
    const bridge=window.__TAURI_INTERNALS__
    const invoke=bridge.invoke
    const account='demo@example.invalid'
    let mine, hidden=false
    window.actions=[]
    window.lookups=[]
    const entry={id:'review',body:'Une réussite !',created_at:'2026-03-03'}
    const participants=['Lou','Mina','Sam'].map((name,i)=>({id:String(i),name,state:i===0?'choosing':'ready',host:i===0,control:i===0,eligible:true}))
    const room={name:'QA movie',type:'movie',id:'tt1234567',videoId:'tt1234567',code:'ABCDEFGHIJKLMNOP',count:1,capacity:8,paused:true,position:72}
    bridge.invoke=async(command,args={})=>{
      if(command==='secure_read'){
        if(args.key==='session')return JSON.stringify({token:'fixture',email:account,version:1})
        if(args.key==='startupProfile')return JSON.stringify({account,profileId:'main'})
        if(args.key==='state'){
          const state=JSON.parse(await invoke(command,args))
          for(const profile of [state,...state.profiles])profile.settings.uiLanguage='fr'
          return JSON.stringify(state)
        }
      }
      if(command==='update_check')return {version:'1.4.1',channel:'stable',size:4000000,notes:'# Primio 1.4.1\n- Amélioration du lecteur\n- <img src=x onerror=alert(1)>'}
      if(command==='fetch_json' && args.url.includes('/stream/'))window.lookups.push(args.url)
      if(command==='copy_text'){window.copied=args.text;return}
      if(command==='api_request') {
        const {path,body}=args
        if(path==='/account/sync')return {version:1,state:JSON.parse(await bridge.invoke('secure_read',{key:'state'}))}
        if(path==='/account/sync/version')return {version:1}
        if(path==='/account/sync/changes')return new Promise(()=>{})
        if(path==='/account/reviews'){
          window.actions.push(body.action)
          switch(body.action){
            case 'score': return {votes:1,average:7,reviews:1}
            case 'vote': return {votes:2,average:(body.score+7)/2,reviews:1}
            case 'list':return {mine,items:hidden?[]:[entry],total:hidden?0:1,perPage:12,page:1}
            case 'publish': mine={...entry,id:'mine',body:body.body};return {}
            case 'report':hidden=true;return {}
            case 'delete':mine=null;return {}
          }
        }
        if(path==='/account/party'){
          window.actions.push(body.action)
          if(body.action==='peek' && !['F7KP4M2Q',room.code].includes(body.code))throw {status:404}
          return {...room,...(body.action==='peek'?{}:{participants,me:'0',readyCount:2,count:3,joinCode:'F7KP4M2Q'}),host:body.action==='create'||body.action==='status'}
        }
      }
      return invoke(command,args)
    }
  })
  const capture=async name=>{
    if(process.env.PRIMIO_QA_OUT)await page.screenshot({path:process.env.PRIMIO_QA_OUT+'/'+name+'-'+width+'.png'})
    expect(await page.evaluate(()=>[...document.querySelectorAll('dialog[open]')].every(d=>d.scrollWidth<=d.clientWidth+1))).toBeTruthy()
  }
  await page.goto(process.env.PRIMIO_UI_URL??'http://127.0.0.1:1420')
  await expect(page.locator('.update-notes')).toContainText('Amélioration du lecteur')
  await expect(page.locator('.update-notes img')).toHaveCount(0)
  await capture('notes')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+k')
  const input=page.locator('dialog.quick-search input')
  await input.fill('QA Anime 11')
  await input.press('Enter')
  await expect(page.locator('.primio-average')).toHaveAttribute('title',/7\/10/)
  await expect.poll(()=>page.evaluate(()=>window.lookups.length)).toBeGreaterThan(0)
  const mobile=width<600
  const tools=page.locator('.watch-controls')
  const comments=tools.locator('.reviews-toggle')
  const openActions=async()=>{if(mobile)await page.locator('.detail-more').click()}
  await openActions()
  await expect(comments).toHaveText('1')
  await expect(tools.locator('.status-choice')).toHaveAttribute('data-status','watching')
  for(const action of ['.choice>.row','.personal-score','.reviews-toggle']){
    await expect(tools.locator(action)).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
    await expect(tools.locator(action)).toHaveCSS('border-top-width','0px')
  }
  if(!mobile){
    await expect(page.locator('.detail-trailer .trailer-disc')).toHaveCSS('border-radius','50%')
    await expect(page.locator('.detail-trailer')).toHaveCSS('background-color','rgba(0, 0, 0, 0)')
  }else await expect(page.locator('.detail-toolbar .detail-trailer .lucide-clapperboard')).toHaveCount(1)
  await capture('detail-controls')
  await page.locator('.watch-controls .personal-score:not(.reviews-toggle)').click()
  await page.locator('.score-values button').nth(7).click()
  await expect(page.locator('.primio-average')).toHaveAttribute('title',/7[.,]5\/10 · 2 votes/)
  expect(await page.evaluate(()=>window.actions)).toEqual(['score','vote'])
  if(mobile)await page.keyboard.press('Escape')
  await capture('social')
  await openActions()
  await comments.click()
  const modal=page.locator('.reviews-pane')
  await expect(modal).toContainText('Une réussite')
  await expect(modal.locator('.reviews-count')).toHaveText('1 avis')
  await expect(modal.locator('article time')).toHaveCount(1)
  await capture('comments')
  await modal.locator('.reviews-summary .secondary').click()
  await modal.locator('textarea').fill('Magnifique.')
  expect(await page.evaluate(()=>window.actions)).not.toContain('publish')
  await capture('reviews')
  await modal.locator('form button').click()
  await expect(modal.locator('article')).toHaveCount(2)
  await expect(modal.locator('.reviews-count')).toHaveText('2 avis')
  await modal.locator('article').last().locator('.review-more').click()
  await capture('comment-options')
  await modal.locator('article').last().getByRole('button',{name:'Signaler'}).click()
  await modal.locator('article').last().getByRole('button',{name:'Confirmer'}).click()
  await expect(modal.locator('article')).toHaveCount(1)
  await expect(modal.locator('article')).toContainText('Magnifique.')
  await page.locator('.section-main').click()
  await openActions()
  await expect(comments).toHaveText('1')
  if(!mobile)await page.locator('.detail-more').click()
  await page.locator('.detail-action').filter({hasText:'Watch Party'}).click()
  const party=page.locator('.party-dialog')
  await party.locator('.primary').click()
  await expect(party.locator('.invite-code')).toHaveText('F7KP-4M2Q')
  await capture('party-created')
  await party.locator('.invite-code').click()
  expect(await page.evaluate(()=>window.copied)).toBe('F7KP-4M2Q')
  await party.locator('.invitation-heading button').click()
  await party.locator('.party-share button').first().click()
  expect(await page.evaluate(()=>window.copied)).toBe('https://primio.azks.fr/watch#ABCDEFGHIJKLMNOP')
  await capture('party')
  await page.keyboard.press('Escape')
  if(!android){
    await page.locator('.nav-back').click()
    await page.locator('.nav-profile').click()
    await page.locator('.profile-menu [data-destination=settings]').click()
    await page.locator('[data-destination=party]').click()
    await party.locator('input').fill('https://example.invalid/watch#ABCDEFGHIJKLMNOP')
    await expect(party.locator('.primary')).toBeDisabled()
    await party.locator('input').fill('f7kp4m2q')
    await expect(party.locator('input')).toHaveValue('F7KP-4M2Q')
    await capture('party-code')
    await party.locator('.primary').click()
    await expect(party).toContainText('QA movie')
    expect(await page.evaluate(()=>window.actions)).not.toContain('join')
    await party.locator('.primary').click()
    await expect(page.locator('.source-target-title')).toContainText('QA movie')
    expect(await page.evaluate(()=>window.actions)).toContain('join')
  }
  expect(errors).toEqual([])
  console.log('PASS changelog, prefetch, average, reviews and party',width)
  await page.close()
 }
} finally { await browser.close() }
