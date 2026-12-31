import assert from 'node:assert/strict'
import { expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { withLocalClient } from './fixtures/benchmark.mjs'
import { goTo } from './fixtures/navigation.mjs'
import { checkControls } from './fixtures/controls.mjs'

await withLocalClient(async ({ url, newPage }) => {
  for (const width of [390, 820, 320, 1024, 1440]) {
    const touch = width !== 1440
    const { page, errors } = await newPage(
      { viewport: { width, height: width === 1024 ? 640 : 850 }, hasTouch: touch,
        userAgent: touch ? 'Mozilla/5.0 (Android 16)' : 'Primio Windows' },
      { language: 'fr', opening: { tablet: touch && width >= 600, reduced: true } },
    )
    page.setDefaultTimeout(7500)
    const activate = target => touch ? target.tap() : target.press('Enter')
    const snap = async name => {
      if (process.env.PRIMIO_MEDIA_QA) await page.screenshot({path:process.env.PRIMIO_MEDIA_QA+'/'+name+'-'+width+'.png'})
    }
    await page.addInitScript(() => {
      const bridge = window.__TAURI_INTERNALS__, invoke = bridge.invoke
      const email = 'demo@example.invalid'
      let connected = false, cancel, attempt = 0
      bridge.invoke = async (command,args = {}) => {
        if (command === 'secure_read' && args.key === 'session')
          return JSON.stringify({ token:'fixture', email, version:1 })
        if (command === 'secure_read' && args.key === 'startupProfile')
          return JSON.stringify({ account:email, profileId:'main' })
        if (command === 'api_request') {
          if (args.path === '/account/sync') return { version:1, state:JSON.parse(await invoke('secure_read',{key:'state'})) }
          if (args.path === '/account/sync/version') return {version:1}
          if (args.path === '/account/sync/changes') return new Promise(()=>{})
          if (args.path === '/account/integrations') return {connections:[],providers:[],simklClientId:'fixture'}
        }
        if (command === 'chatgpt') {
          if (args.action === 'login') {
            if (++attempt === 1) return new Promise((_,reject)=>{cancel=()=>reject('denied')})
            if (attempt === 2) throw 'browser'
            connected = true
            // The native side committed but Android suspended the WebView
            // before it could receive the login reply. Only status will resolve.
            if (attempt === 3 || attempt === 4) {
              window.waitingForResume = attempt
              return new Promise(()=>{})
            }
          }
          if (args.action === 'cancelLogin') return cancel()
          if (args.action === 'logout') connected = false
          if (args.action === 'models') return [{id:'demo',name:'Demo'}]
          return { connected, allowed:connected }
        }
        if (command === 'simkl_request') {
          if (args.operation === 'start') return {device_code:'fixture',user_code:'TEST',interval:2,expires_in:30}
          if (args.operation === 'token') return {access_token:'fixture'}
          if (args.operation === 'activities') return {all:'2026-03-01T00:00:00Z'}
          if (args.operation === 'resume') return []
          return {}
        }
        if (command === 'open_link') {window.launched = args.url;return}
        return invoke(command,args)
      }
    })
    await page.goto(url)
    await page.locator('.hero .primary').waitFor()
    await activate(page.locator('.conversation-launch'))
    const dialog = page.locator('dialog.conversation')
    const login = dialog.locator('.chat-signin')
    await expect(login).toBeInViewport()
    await checkControls(login)
    await snap('chat-login')
    await activate(login)
    await expect(login).toBeDisabled()
    await activate(dialog.getByRole('button',{name:'Annuler'}))
    await expect(dialog.getByRole('status')).toContainText('annulée')
    await activate(login)
    await expect(dialog.getByRole('status')).toContainText('navigateur')
    await activate(login)
    await page.waitForFunction(()=>window.waitingForResume===3)
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
    await expect(dialog.locator('select')).toBeVisible()
    await page.keyboard.press('Escape')
    await goTo(page,'Paramètres')
    await page.locator('.settings-link[aria-label^="Services connectés"]').first().click()
    const chat = page.locator('.connected-service').filter({hasText:'ChatGPT'}).first()
    await activate(chat.getByRole('button',{name:'Déconnecter'}))
    await checkControls(chat.locator('.chat-signin'))
    await page.evaluate(()=>window.dispatchEvent(new Event('primio:chatgpt-return')))
    await expect(chat.locator('.chat-signin')).toBeVisible()
    await activate(chat.locator('.chat-signin'))
    await page.waitForFunction(()=>window.waitingForResume===4)
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
    await expect(chat.getByRole('button',{name:'Déconnecter'})).toBeVisible()
    await activate(chat.getByRole('button',{name:'Déconnecter'}))
    await activate(chat.locator('.chat-signin'))
    await expect(chat.getByRole('button',{name:'Déconnecter'})).toBeVisible()
    const simkl = page.locator('.simkl-settings')
    const button = name => simkl.getByRole('button',{name,exact:true})
    await activate(button('Connecter'))
    await checkControls(simkl.locator('button'))
    await activate(button('Ouvrir SIMKL'))
    assert.equal(await page.evaluate(()=>window.launched),'https://simkl.com/pin')
    await activate(button('Annuler'))
    await activate(button('Connecter'))
    await expect(button('Confirmer la synchronisation')).toBeEnabled()
    await simkl.evaluate(el=>el.scrollIntoView({block:'center'}))
    await checkControls(simkl.locator('button'))
    await snap('simkl')
    await activate(button('Annuler'))
    await activate(button('Synchroniser'))
    await activate(button('Confirmer la synchronisation'))
    await expect(simkl.getByRole('status')).toContainText('activée')
    await activate(button('Déconnecter'))
    await expect(button('Connecter')).toBeEnabled()
    assert.deepEqual(errors,[])
    console.log('PASS',width,'ChatGPT, lost reply and resume, settings, SIMKL')
    await page.close()
  }
})
