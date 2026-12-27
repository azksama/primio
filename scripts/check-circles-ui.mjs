import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'

const browser=await chromium.launch()
try {
 for(const width of [390,1440]) {
  const page=await browser.newPage({viewport:{width,height:844},hasTouch:width<600,...(width<600?{userAgent:'Mozilla/5.0 (Linux; Android 16) Mobile'}:{})})
  page.setDefaultTimeout(5800)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await prepareDiscoveryFixtures(page)
  await page.addInitScript(()=>{
    const bridge=window.__TAURI_INTERNALS__
    const invoke=bridge.invoke
    const account='demo@example.invalid'
    let room
    const code = 'a'.repeat(24)
    window.actions=[]
    window.schedules=[]
    bridge.invoke=async(command,args={})=>{
      if(command==='notification_config'){
        const config=JSON.parse(args.data)
        if(config.kind==='evenings') window.schedules.push(config.entries)
        return
      }
      if(command==='secure_read'){
        if(args.key==='session')return JSON.stringify({token:'fixture',email:account,version:1})
        if(args.key==='startupProfile')return JSON.stringify({account,profileId:'main'})
        if(args.key==='state'){
          const state=JSON.parse(await invoke(command,args))
          for(const profile of [state,...state.profiles])profile.settings.uiLanguage='fr'
          return JSON.stringify(state)
        }
      }
      if(command==='play_media'){window.plays=(window.plays??0)+1;return}
      if(command==='update_check') return null
      if(command==='copy_text'){window.copied=args.text;return}
      if(command==='api_request') {
        const {path,body}=args
        if(path==='/account/sync')return {version:1,state:JSON.parse(await bridge.invoke('secure_read',{key:'state'}))}
        if(path==='/account/sync/version')return {version:1}
        if(path==='/account/sync/changes')return new Promise(()=>{})
        if(path==='/account/reviews')return {votes:1,average:7}
        if(path==='/account/party'){
          if(body.action==='create') window.screening={...body,code:'b'.repeat(24),host:true,count:1,capacity:8,
            me:'one',participants:[{id:'one',name:'Ava',host:true,control:true,state:'choosing',rtt:93}],messages:[],readyCount:0,
            epoch:0,revision:1,started:false,private:!!body.circleId}
          if(body.action==='create' && body.permanent){
            window.screening={...window.screening,...room.resume.media,position:room.resume.position}
          }
          if(body.action==='prepare'||body.action==='unprepare')window.screening.participants[0].prepared=body.action==='prepare'
          if(body.action==='launch')window.screening.started=true
          if(body.action==='leave') window.left=true
          return structuredClone(window.screening)
        }
        if(path==='/account/circles'){
          if(body.action==='agenda')return {events:(room?.events||[]).map(ev=>({...ev,title:ev.media.name,circle:room.name,circleId:room.id}))}
          window.actions.push(body.action)
          switch(body.action){
            case 'create':
              room={id:'circle',name:body.name,owner:true,invite:code,joinCode:"8BHYQ3D4",members:[{id:'one',name:'Ava',owner:true},{id:'two',name:'Léo'}],items:[],events:[],history:[]}
              break
            case 'add':
              room.items.push({id:'i',media:body.media})
              room.history.push({id:'h',startedAt:Date.now()-3_600_000,media:body.media})
              break
            case 'follow':
              room.resume={media:body.media,position:142,updatedAt:Date.now()}
              break
            case 'schedule':
              room.events.push({id:'eve'+room.events.length,media:body.media,startsAt:body.startsAt,going:1,attending:true,organizer:true})
              break
            case 'rsvp':
              room.events[0].attending=body.attending
              room.events[0].going=body.attending ? 1 : 0
              break
            case 'remove': room.items=[]; break
            case 'join': if(body.invite!=='8BHYQ3D4') throw {status:404};break
            case 'list': break
            default: throw new Error('Unknown action '+body.action)
          }
          return structuredClone({circles:room ? [room] : [],circleId:room?.id})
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
  await expect(page.locator('body')).toContainText('QA')
  await page.keyboard.press('Control+k')
  const input=page.locator('dialog.quick-search input')
  await input.fill('QA Anime 11')
  await input.press('Enter')
  await page.locator('.detail-more').click()
  await page.locator('.detail-action').filter({hasText:'Salons entre amis'}).click()
  const modal=page.locator('dialog.circles-dialog')
  const action=label=>modal.getByRole('button',{name:label,exact:true})
  const press=label=>action(label).click()
  const snap=async name=>{
     await capture(name)
     expect(await modal.locator('.circle-scroll').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2)
  }
  await expect(modal.locator('.watch-banner')).toBeVisible()
  await capture('watchparty')
  await modal.locator('form input').fill('Les amis du jeudi')
  await modal.locator('form .primary').click()
  await press('Ajouter au salon')
  await expect(modal.locator('.circle-row')).toContainText('QA Anime 11')
  await snap('circle-list')
  await modal.locator('.circle-row button[aria-label^="Planifier"]').click()
  await snap('circle-form')
  await press('Planifier une soirée')
  await expect(modal.locator('article')).toContainText('QA Anime 11')
  await expect.poll(()=>page.evaluate(()=>window.schedules.at(-1)?.length)).toBe(1)
  await press('Je décline')
  await expect.poll(()=>page.evaluate(()=>window.schedules.at(-1)?.length)).toBe(0)
  await press('Je participe')
  await expect.poll(()=>page.evaluate(()=>window.schedules.at(-1)?.length)).toBe(1)
  await snap('circle-events')
  await press('Historique')
  await expect(modal.locator('.circle-row')).toContainText('QA Anime 11')
  await press('Membres')
  await modal.locator('.invite-code').click()
  expect(await page.evaluate(()=>window.copied)).toBe('8BHY-Q3D4')
  await press('Inviter')
  await press('Copier le lien')
  const invitation='https://primio.azks.fr/watch#circle-'+'a'.repeat(24)
  await expect.poll(()=>page.evaluate(()=>window.copied)).toBe(invitation)
  await snap('circle-friends')
  await press('Retour')
  await press('Rejoindre')
  await modal.locator('form input').fill('8bhy-q3d4')
  await press('Rejoindre le salon')
  await expect(modal.locator('h2')).toHaveText('Les amis du jeudi')
  await modal.locator('.circle-row button[aria-label^="Supprimer"]').click()
  await page.keyboard.press('Escape')
  await expect(modal.locator('.circle-row')).toHaveCount(1)
  await modal.locator('.circle-row button[aria-label^="Supprimer"]').click()
  await press('Confirmer')
  await expect(modal.locator('.circle-row')).toHaveCount(0)
  expect(await page.evaluate(()=>window.actions.filter(a=>a!=='list'))).toEqual(['create','add','schedule','rsvp','rsvp','join','remove'])
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  await page.locator('.detail-more').click()
  await page.locator('.detail-action').filter({hasText:'Watch Party'}).click()
  await page.locator('.party-schedule').click()
  await modal.locator('.circle-row').filter({hasText:'Les amis du jeudi'}).click()
  await expect(modal.locator('input[type=datetime-local]')).toBeVisible()
  await press('Planifier une soirée')
  await expect.poll(()=>page.evaluate(()=>window.schedules.at(-1)?.length)).toBe(2)
  await press('Historique')
  await modal.locator('.circle-row button[aria-label^="Séance permanente"]').click()
  await press('Confirmer')
  await expect(modal.locator('.circle-resume')).toContainText('2:22')
  await snap('permanent')
  await press('Reprendre ensemble')
  await expect(page.locator('.party-lobby')).toBeVisible()
  expect(await page.evaluate(()=>window.screening)).toMatchObject({circleId:'circle',permanent:true,position:142})
  await page.locator('.source-confirm .primary').click()
  const presence=page.locator('.waiting')
  await expect(presence.locator('.party-ping')).toContainText('93 ms')
  await expect(presence.locator('.party-ping')).toHaveAttribute('data-rating','good')
  await capture('quality')
  await page.keyboard.press('Escape')
  await expect(presence).toHaveCount(0)
  await expect.poll(()=>page.evaluate(()=>window.left)).toBe(true)
  await page.evaluate(()=>{window.left=false})
  if(width>800){
    const rail=page.locator('.nav-party')
    await rail.click()
    await modal.locator('.circle-row').filter({hasText:'Les amis du jeudi'}).click()
    await modal.getByRole('button',{name:/Explorer.*En groupe/}).click()
    await expect(rail).toHaveAttribute('aria-pressed','true')
    await expect(page.locator('.circle-session')).toContainText('Les amis du jeudi')
    await page.locator('.bottom-nav button').nth(1).click()
    await page.locator('main:visible .poster').first().click()
    await page.locator('.detail-play').click()
    await expect(page.locator('.party-lobby')).toBeVisible()
    expect(await page.evaluate(()=>window.screening)).toMatchObject({circleId:'circle',action:'create',protocol:3})
    await page.locator('.source-confirm .primary').click()
    const waiting = page.locator('.waiting')
    await expect(waiting).toBeVisible()
    await waiting.getByRole('button',{name:'Je suis prêt'}).click()
    await expect(waiting.getByText('Lancer la séance')).toBeEnabled()
    await capture('waiting-room')
    const row=waiting.locator('.waiting-title')
    expect(await row.evaluate(node=>getComputedStyle(node).display)).toBe('flex')
    expect((await row.boundingBox()).height).toBeLessThan(95)
    await waiting.getByText('Je ne suis plus prêt').click()
    await expect(waiting.getByText('Je suis prêt')).toBeVisible()
    expect(await page.evaluate(()=>window.plays??0)).toEqual(0)
    expect(await waiting.locator('.waiting-title strong').evaluate(n=>n.getBoundingClientRect().width)).toBeGreaterThan(110)
    await waiting.getByRole('button',{name:'Ma source'}).click()
    await expect(page.locator('.party-lobby')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect.poll(()=>page.evaluate(()=>window.left)).toBe(true)
    await page.locator('.circle-session .icon').click()
    await expect(rail).toHaveAttribute('aria-pressed','false')
    await page.locator('.detail-group').click()
    await expect(page.locator('.party-art')).toBeVisible()
    await capture('party-invite')
    await page.locator('.party-feature > .primary').click()
    await expect(page.locator('.party-person')).toBeVisible()
    await capture('party-members')
    await page.locator('.party-feature > .primary').click()
    await page.locator('.source-confirm .primary').click()
    await waiting.getByRole('button',{name:'Je suis prêt'}).click()
    await waiting.getByText('Lancer la séance').click()
    await expect.poll(()=>page.evaluate(()=>window.plays)).toBe(1)
    await expect(waiting).toHaveCount(0)
    await page.keyboard.press('Escape')
  }
  expect(errors).toEqual([])
  console.log('Circles, invitations and reminders OK',width)
  await page.close()
 }
} finally { await browser.close() }
