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
      const future = Date.now() + 200000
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
              meta.videos[1].released = new Date(future + (meta.id === 'qa14' ? 10000 : 0)).toISOString()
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
    const next = page.locator('.next-air:visible').first()
    await expect(next).toHaveAccessibleName(/Next episode in/)
    await expect(next).toHaveText(/^S1 E2 · .*min$/)
    if (mobile) await detailsMenu(page)
    await expect(page.locator('.watch-controls .status-choice')).toBeVisible()
    const status=page.locator('.watch-controls .status-choice .choice > .row')
    await status.click()
    if (mobile) await expect(page.locator('dialog.choice-sheet')).toBeVisible()
    await page.locator('.status-choice .choice-options button').filter({ hasText:'In progress' }).click()
    await expect(status).toHaveText('In progress')
    if (mobile) {
      await page.keyboard.press('Escape')
      await page.locator('.episodes .season-select').click()
      await page.locator('.season-rows').getByText('Season 2',{exact:true}).click()
      await expect(page.locator('.season-select')).toContainText('Season 2')
    } else {
      const second = page.locator('.short-seasons button').nth(1)
      await second.click()
      await expect(second).toHaveAttribute('aria-pressed','true')
    }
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
    await expect(menu.locator('.detail-action')).toHaveCount(6)
    await snap('actions')
    await page.keyboard.press('Escape')
    await goTo(page,'Home')
    await page.locator('main:visible').evaluate(m => m.lastElementChild.scrollIntoView({block:'end'}))
    await page.locator('.chat-action:visible').first().click()
    await expect(page.locator('.chat-picks .choice-value')).toHaveText('Test')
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
    await expect(discord.locator('.choice-value')).toHaveText('Off')
    await discord.locator('.choice > .row').click()
    await discord.locator('.choice-options button').filter({hasText:'Primio only'}).click()
    await expect(discord.locator('input[inputmode=numeric]')).toHaveCount(0)
    if (mobile) {
      await expect(discord.locator('.primary')).toBeDisabled()
    } else {
      await expect(discord.locator('.primary')).toBeEnabled()
      await discord.locator('.primary').click()
      await expect(discord.getByRole('status')).toHaveText('Saved')
      const saved = await page.evaluate(() => JSON.parse(window.saved.discordConfig))
      expect(saved[JSON.stringify(['local','main'])]).toEqual({mode:'app',relay:false})
    }
    await discord.scrollIntoViewIfNeeded()
    await snap('connected')
    expect(errors).toEqual([])
    console.log('PASS',width,'palette, grouped anime, countdown, status, collection creation, menu, AI opt-in and Discord privacy (mock services)')
    await page.close()
  }

  for (const mode of ['off', 'app', 'title']) {
    const page = await browser.newPage({ viewport: {width: 1440, height: 900} })
    page.setDefaultTimeout(7500)
    await prepareDiscoveryFixtures(page)
    await page.addInitScript(mode => {
      const bridge = window.__TAURI_INTERNALS__
      const invoke = bridge.invoke
      const scope = JSON.stringify(['local', 'main'])
      window.presenceCalls = []
      bridge.invoke = async (command, args = {}) => {
        if (command === 'secure_read' && args.key === 'discordConfig') {
          return JSON.stringify({[scope]: {mode, clientId:'123456789012345678', relay:false}})
        }
        if (command === 'api_request' && args.path === '/discord') return {enabled:true,invitations:true,applicationId:'123456789012345679'}
        if (command === 'discord_presence') {
          window.presenceCalls.push(args)
          return
        }
        if (command === 'play_media') {
          window.played = args.title
          return {}
        }
        return invoke(command, args)
      }
    }, mode)
    await page.goto(origin)
    await goTo(page, 'My list')
    await page.locator('main:visible').getByRole('button', {name:'QA Movie 0', exact:true}).first().click()
    await page.locator('.detail-play:visible').first().click()
    await page.locator('.source-play').first().click()
    await page.locator('.source-confirm .primary').click()
    await expect.poll(() => page.evaluate(() => window.played)).toContain('QA Movie 0')
    const expected = mode === 'off' ? [] : [{enabled:true, applicationId:'123456789012345679', title:mode === 'title' ? 'QA Movie 0' : null}]
    const calls = () => page.evaluate(() => window.presenceCalls)
    await expect.poll(calls).toEqual(expected)
    await goTo(page,'Settings')
    await page.getByRole('button',{name:/Connected services/}).first().click()
    const discord = page.locator('.connected-service').filter({hasText:'Discord Rich Presence'})
    await expect(discord.locator('.choice-value')).toHaveText({off:'Off',app:'Primio only',title:'Show title'}[mode])
    expect(await calls()).toEqual(expected)
    if (mode !== 'off') {
      await discord.locator('.choice > .row').click()
      await discord.locator('.choice-options button').filter({hasText:'Off'}).click()
      await discord.locator('.primary').click()
      await expect.poll(calls).toEqual([...expected, {enabled:false, title:null}])
    }
    await page.close()
    console.log('PASS Discord retained preference, playback and privacy:', mode)
  }
} finally { await browser.close() }
