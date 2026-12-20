import { chromium, expect } from '../apps/client/node_modules/@playwright/test/index.mjs'
import { prepareDiscoveryFixtures } from './fixtures/discovery.mjs'
import { goTo, detailsMenu } from './fixtures/navigation.mjs'

const browser = await chromium.launch()
const origin = process.env.PRIMIO_UI_URL ?? 'http://127.0.0.1:1420'
try {
  for (const width of [1440,390]) {
    const mobile = width === 390
    const page = await browser.newPage({ viewport:{width,height:900},...(mobile ? {
      hasTouch:true,userAgent:'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/145.0 Mobile Safari/537.36',
    } : {}) })
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await prepareDiscoveryFixtures(page)
    await page.addInitScript(() => {
      const bridge = window.__TAURI_INTERNALS__
      const invoke = bridge.invoke
      window.ranked = []
      window.saved = {}
      bridge.invoke = async (command,args = {}) => {
        if (command === 'secure_write') window.saved[args.key] = args.value
        if (command === 'chatgpt') {
          if (args.action === 'models') return [{name:'Test',id:'test'}]
          if (args.action === 'recommend') {window.ranked.push(args.data);return [0]}
          return {connected:true,allowed:true,email:'qa@example.invalid'}
        }
        const value = await invoke(command,args)
        if (command === 'fetch_json') {
          for (const meta of value?.metas ?? (value?.meta ? [value.meta] : [])) {
            if (meta.id === 'qa11') meta.name = 'Orbite'
            if (meta.id === 'qa14') meta.name = 'Orbite Season 2'
            if (['qa11','qa14'].includes(meta.id)) {
              meta.videos[1].released = new Date(Date.now()+200000).toISOString()
            }
          }
        }
        return value
      }
    })
    const snap = async name => {
      if (process.env.PRIMIO_QA_OUT) await page.screenshot({path:process.env.PRIMIO_QA_OUT+'/'+name+'-'+width+'.png'})
    }
    await page.goto(origin)
    await page.locator('.cinema-nav').waitFor({state:'attached'})
    await page.keyboard.press('Control+k')
    const search=page.locator('dialog.quick-search')
    const input=search.locator('input')
    await expect(input).toBeFocused()
    await input.fill('QA')
    await input.press('ArrowDown')
    await expect(input).toHaveAttribute('aria-activedescendant','quick-1')
    await input.press('Escape')
    await expect(search).toHaveCount(0)
    await page.keyboard.press('Control+k')
    await input.fill('Orbite')
    await expect(search.getByRole('option')).toHaveCount(1)
    await snap('palette')
    await input.press('Enter')
    await expect(page.locator('.next-air')).toHaveText(/Next episode in/)
    await expect(page.locator('.detail-copy .status-choice')).toBeVisible()
    await page.locator('.detail-copy .status-choice select').selectOption('watching')
    await expect(page.locator('.detail-copy .status-choice select')).toHaveValue('watching')
    await page.locator('.episodes .choice > .row').first().click()
    await page.getByText('Season 2',{exact:true}).last().click()
    await expect(page.locator('.episodes .choice > .row').first()).toContainText('Season 2')
    await page.locator('.detail-save').click()
    await expect(page.locator('.quick-add')).toContainText('Orbite')
    await snap('add')
    await page.locator('.quick-add span button').click()
    await page.locator('dialog form input').fill('Orbit')
    await page.locator('dialog form button[type=submit]').click()
    await expect.poll(() => page.evaluate(() => JSON.parse(window.saved.state || '{}').collections?.find(c=>c.name==='Orbit')?.items)).toEqual(['["anime","qa11"]'])
    await detailsMenu(page)
    const menu=page.locator('dialog.detail-options')
    await expect(menu.locator('select')).toHaveCount(0)
    await expect(menu.locator('.detail-action')).toHaveCount(3)
    await snap('actions')
    await page.keyboard.press('Escape')
    await goTo(page,'Home')
    await page.locator('main:visible').evaluate(m => m.lastElementChild.scrollIntoView({block:'end'}))
    await page.locator('.chat-action:visible').first().click()
    await expect(page.locator('.chat-picks select')).toHaveValue('test')
    expect(await page.evaluate(()=>window.ranked)).toEqual([])
    await page.locator('.chat-picks .primary').click()
    await expect(page.locator('.chat-results .poster')).toHaveCount(1)
    const [payload] = await page.evaluate(()=>window.ranked)
    expect(Object.keys(payload).sort()).toEqual(['liked','model','options'])
    expect(JSON.stringify(payload)).not.toMatch(/https?:|example.invalid|manifest|profileId|videoId/)
    await page.keyboard.press('Escape')
    await expect(page.locator('.chat-picks')).toHaveCount(0)
    await goTo(page,'Settings')
    await page.getByRole('button',{name:/Connected services/}).first().click()
    const discord=page.locator('.connected-service').filter({hasText:'Discord Rich Presence'})
    await expect(discord.locator('select')).toHaveValue('off')
    await discord.locator('select').selectOption('app')
    await expect(discord.locator('.primary')).toBeDisabled()
    if (!mobile) {
      await discord.locator('input[inputmode=numeric]').fill('123456789012345678')
      await discord.locator('.primary').click()
      await expect(discord.getByRole('status')).toHaveText('Saved')
      expect(await page.evaluate(()=>window.saved.discordConfig)).toContain('"mode":"app"')
    }
    await discord.scrollIntoViewIfNeeded()
    await snap('connected')
    expect(errors).toEqual([])
    console.log('PASS',width,'palette, grouped anime, countdown, status, collection creation, menu, AI opt-in and Discord privacy (mock services)')
    await page.close()
  }
} finally { await browser.close() }
