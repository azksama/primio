import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'

const require = createRequire(new URL('../apps/client/package.json', import.meta.url))
const { chromium, expect } = require('@playwright/test')
const output = process.env.PRIMIO_MEDIA_QA ? process.env.PRIMIO_MEDIA_QA + '/' : fileURLToPath(new URL('../.impeccable/review/next/', import.meta.url))
await mkdir(output, { recursive:true })
const browser = await chromium.launch({headless:true})
let server
try {
  if (!process.env.PRIMIO_UI_URL) {
    const { preview } = await import(pathToFileURL(require.resolve('vite')))
    server = await preview({
      root:resolve('apps/client'),configFile:false,
      ...(process.env.PRIMIO_BENCHMARK_DIST ? {build:{outDir:resolve(process.env.PRIMIO_BENCHMARK_DIST)}} : {}),
      preview:{host:'127.0.0.1',port:0},
    })
  }
  for (const width of process.env.PRIMIO_ANDROID_QA_BUNDLE==='1' ? [390] : [390,1440]) {
    const mobile = width === 390
    const page = await browser.newPage({ viewport:{ width,height:mobile ? 844 : 900 }, hasTouch:mobile,
      userAgent:mobile?'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36':undefined })
    const errors=[]
    page.setDefaultTimeout(7500)
    page.on('pageerror',e=>errors.push(e.message))
    await prepareDiscoveryFixtures(page)
    await page.addInitScript(()=>{
      window.__requests = []
      const permissions = new Map()
      window.__modelChecks = 0
      window.__spoken = []
      window.__speechEnabled = false
      const original=window.__TAURI_INTERNALS__.invoke
      window.__TAURI_INTERNALS__.invoke=async(command,args={})=>{
        if (command==='chatgpt') {
          if(args.action==='status')return {connected:true,allowed:true,sharing:permissions.get(args.scope),readAloud:window.__speechEnabled}
          if(args.action==='models') {
            ++window.__modelChecks
            return [{id:'test',name:'Test'}]
          }
          if(args.action==='sharing'){
            if (window.__denyWrite) throw 'vault'
            permissions.set(args.scope,args.data.choice)
            return {}
          }
          if(args.action==='speech'){
            window.__speechEnabled=args.data.enabled
            return {}
          }
          if(args.action==='chat'){
            window.__requests.push(args.data)
            if(args.data.messages.at(-1)==='offline')throw 'network'
            if(args.data.messages.at(-1)==='picks'){
              args.channel.onmessage('Voici mes choix…')
              await new Promise(resolve=>{window.__finishAnswer=resolve})
              return 'Trois pistes pour ce soir.\n\n1. **QA Movie 0** (1995) — Un film pour son atmosphère et ses personnages.\n2. Tulsa King — Une autre histoire de pouvoir et de loyauté.\n3. **QA Series 1** (1995) — Une série au rythme plus posé.'
            }
            return 'Sample reply '+window.__requests.length
          }
          throw Error('Unexpected chat action')
        }
        if(command==='voice_search')return 'Voice question'
        if(command==='voice_reply'){if(args.text)window.__spoken.push(args.text);return null}
        if(command==='stop_dictation')return null
        return original(command,args)
      }
    })
    await page.goto(process.env.PRIMIO_UI_URL ?? server.resolvedUrls.local[0],{waitUntil:'domcontentloaded'})
    const launch=page.locator('.conversation-launch')
    await expect(launch).toBeVisible()
    const capture=async name=>page.screenshot({path:output+width+'-'+name+'.png'})
    if(!mobile) {
      const poster = page.locator('main:visible .poster').first()
      await poster.hover()
      const peek = page.locator('.movie-peek')
      await expect(peek).toBeVisible()
      await expect(peek.getByRole('button',{name:'Details',exact:true})).toBeVisible()
      await expect(peek.getByRole('button').first()).toBeVisible()
      expect(await peek.evaluate(n=>n.scrollHeight-n.clientHeight)).toBeLessThan(3)
      await capture('hover')
      await page.keyboard.press('Escape')
      await expect(page.locator('.movie-peek')).toHaveCount(0)
      await page.mouse.move(1,1)
      await poster.hover()
      await expect(peek).toBeVisible()
      const title=await peek.locator('strong').innerText()
      const image=await peek.locator('.media-image').boundingBox()
      await page.mouse.click(image.x+20,image.y+20)
      await expect(page.locator('.feature-detail')).toContainText(title)
      await expect(peek).toHaveCount(0)
      await page.keyboard.press('Escape')
    }
    await launch.click()
    const panel=page.locator('dialog.conversation')
    const button=name=>panel.getByRole('button',{name})
    const snapshots=()=>page.evaluate(()=>window.__requests)
    const input=panel.getByRole('textbox')
    await expect(button('Voice mode')).toBeEnabled()
    await expect(panel.locator('.chat-prompt')).toHaveCount(3)
    await capture('chat')
    await panel.locator('.chat-prompt').first().click()
    await expect(input).not.toHaveValue('')
    await input.fill('Test')
    await input.press('Enter')
    await expect(button('Allow for this chat')).toBeDisabled()
    expect(await snapshots()).toEqual([])
    await capture('privacy')
    await button('Continue without sharing').click()
    await expect(panel.locator('.reply')).toHaveText('Sample reply 1')
    expect((await snapshots())[0].context).toEqual([])
    await input.fill('Follow up')
    await input.press('Enter')
    await expect(panel.locator('.reply')).toHaveCount(2)
    expect((await snapshots())[1].messages).toEqual(['Test','Sample reply 1','Follow up'])
    await button('Shared data').click()
    await panel.locator('.chat-check input').first().check()
    await panel.locator('summary').click()
    const labels=panel.locator('details .chat-check')
    const hidden=await labels.first().innerText()
    await labels.first().locator('input').uncheck()
    await button('Allow for this chat').click()
    await expect(panel.locator('.reply')).toHaveCount(0)
    await button('Voice mode').click()
    expect(await snapshots()).toHaveLength(2)
    await button('Enable microphone').click()
    await expect(panel.getByText('Sample reply 3',{exact:true})).toBeVisible()
    const voice=(await snapshots())[2]
    expect(voice.context.length).toBeGreaterThan(0)
    expect(voice.context).not.toContain(hidden)
    expect(voice.messages).toEqual(['Voice question'])
    await button('Transcript').click()
    await input.fill('offline')
    await input.press('Enter')
    await expect(panel.getByRole('alert')).toBeVisible()
    await expect(input).toHaveValue('offline')
    await expect(panel.locator('.reply')).toHaveCount(1)
    expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3)
    await panel.locator('header .icon').last().click()
    await expect(panel).toHaveCount(0)
    await launch.click()
    await expect(panel.locator('.reply')).toHaveCount(0)
    await expect(button('Shared data 0')).toBeVisible()
    await expect(button('Voice mode')).toBeEnabled()
    await input.fill('Remember')
    await input.press('Enter')
    await panel.locator('.chat-check input').first().check()
    await panel.locator('summary').click()
    await labels.first().locator('input').uncheck()
    await panel.locator('.chat-remember input').check()
    await page.evaluate(()=>{window.__denyWrite=true})
    await button('Save and allow').click()
    await expect(panel.getByRole('alert')).toBeVisible()
    expect(await snapshots()).toHaveLength(4)
    await page.evaluate(()=>{window.__denyWrite=false})
    await button('Save and allow').click()
    await expect(panel.locator('.reply')).toHaveCount(1)
    await panel.locator('header .icon').last().click()
    await launch.click()
    await expect(button('Voice mode')).toBeEnabled()
    await input.fill('picks')
    await input.press('Enter')
    await expect(panel.locator('.chat-stream')).toHaveText('Voici mes choix…')
    await page.evaluate(()=>window.__finishAnswer())
    await expect(panel.locator('.chat-title')).toHaveCount(3)
    await expect(panel.locator('.chat-title img')).toHaveCount(2)
    expect((await snapshots()).at(-1).context).toEqual(voice.context)
    expect(await page.evaluate(()=>window.__modelChecks)).toBe(1)
    expect(await page.evaluate(()=>window.__spoken)).toEqual([])
    expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3)
    await capture('picks')
    await button('Search · Tulsa King').click()
    await expect(page.locator('.quick-search input')).toHaveValue('Tulsa King')
    await page.keyboard.press('Escape')
    await launch.click()
    await expect(button('Voice mode')).toBeEnabled()
    await input.fill('picks')
    await input.press('Enter')
    await expect(panel.locator('.chat-stream')).toBeVisible()
    await page.evaluate(()=>window.__finishAnswer())
    await button('Open details · QA Movie 0').click()
    await expect(page.locator('.feature-detail')).toContainText('QA Movie 0')
    await launch.click()
    await button('Shared data').click()
    await expect(panel.locator('.chat-remember input')).toBeChecked()
    await button('Continue without sharing').click()
    await expect(button('Shared data 0')).toBeVisible()
    await panel.locator('header .icon').last().click()
    await launch.click()
    await expect(button('Voice mode')).toBeEnabled()
    if(mobile){
      await button('Voice mode').click()
      await expect(panel.getByLabel('Read replies aloud')).not.toBeChecked()
      await panel.getByLabel('Read replies aloud').check()
      await button('Enable microphone').click()
      await expect.poll(()=>page.evaluate(()=>window.__spoken.length)).toBe(1)
      await button('Transcript').click()
    }
    await input.fill('private')
    await input.press('Enter')
    await expect(panel.locator('.reply')).toHaveCount(mobile?2:1)
    expect((await snapshots()).at(-1).context).toEqual([])
    await button('Shared data').click()
    await panel.locator('.chat-remember input').uncheck()
    await button('Continue without sharing').click()
    await expect(button('Shared data 0')).toBeVisible()
    await panel.locator('header .icon').last().click()
    await launch.click()
    await expect(button('Voice mode')).toBeEnabled()
    await input.fill('permission reset')
    await input.press('Enter')
    await expect(button('Allow for this chat')).toBeDisabled()
    expect(errors).toEqual([])
    console.log('Conversation, privacy, voice and network error checked at '+width)
    await page.close()
  }
} finally { await browser.close(); await server?.close() }
