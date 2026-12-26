import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'

const require = createRequire(new URL('../apps/client/package.json', import.meta.url))
const { chromium, expect } = require('@playwright/test')
const output = fileURLToPath(new URL('../.impeccable/review/next/', import.meta.url))
await mkdir(output, { recursive:true })
const browser = await chromium.launch({headless:true})
try {
  for (const width of [390,1440]) {
    const mobile = width === 390
    const page = await browser.newPage({ viewport:{ width,height:mobile ? 844 : 900 }, hasTouch:mobile,
      userAgent:mobile?'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36':undefined })
    const errors=[]
    page.setDefaultTimeout(7500)
    page.on('pageerror',e=>errors.push(e.message))
    await prepareDiscoveryFixtures(page)
    await page.addInitScript(()=>{
      window.__requests = []
      const original=window.__TAURI_INTERNALS__.invoke
      window.__TAURI_INTERNALS__.invoke=async(command,args={})=>{
        if (command==='chatgpt') {
          if(args.action==='status')return {connected:true,allowed:true}
          if(args.action==='models')return [{id:'test',name:'Test'}]
          if(args.action==='chat'){
            window.__requests.push(args.data)
            if(args.data.messages.at(-1)==='offline')throw 'network'
            return 'Sample reply '+window.__requests.length
          }
          throw Error('Unexpected chat action')
        }
        if(command==='voice_search')return 'Voice question'
        if(command==='voice_reply'||command==='stop_dictation')return null
        return original(command,args)
      }
    })
    await page.goto(process.env.PRIMIO_UI_URL??'http://127.0.0.1:9477',{waitUntil:'domcontentloaded'})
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
    expect(errors).toEqual([])
    console.log('Conversation, privacy, voice and network error checked at '+width)
    await page.close()
  }
} finally { await browser.close() }
