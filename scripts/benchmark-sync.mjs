import { strict as assert } from 'node:assert'
import { withLocalClient } from './fixtures/benchmark.mjs'

const modern = process.argv.includes('--modern')
await withLocalClient(async ({ url, newPage }) => {
  const { page, errors } = await newPage()
  await page.clock.install()
  await page.addInitScript((modern) => {
    const invoke = window.__TAURI_INTERNALS__.invoke
    const library = Array.from({ length: 1000 }, (_, i) => ({
      type: 'movie',
      id: 'm' + i,
      name: 'Movie ' + i,
      poster: 'https://images.example/' + 'a'.repeat(80) + i,
    }))
    const settings = { reduceMotion: true, uiLanguage: 'en' }
    const progress = library.slice(0, 300).map((m, i) => ({
      ...m,
      videoId: m.id,
      watched: true,
      position: 100,
      duration: 100,
      updatedAt: 1000 - i,
    }))
    const profile = {
      id: 'main',
      name: 'Test',
      color: '#000000',
      avatar: '01',
      settings,
      library,
      progress,
      collections: [],
      deletedProgress: [],
      lastPlaybackAt: 1000,
    }
    const account = 'bench@example.invalid'
    const state = {
      settings,
      library,
      progress,
      collections: [],
      deletedProgress: [],
      addons: [],
      profiles: [profile],
      activeProfileId: 'main',
    }
    const store = {
      state: JSON.stringify(state),
      session: JSON.stringify({
        token: 'fixture',
        email: account,
        version: 1,
      }),
      accountSync: JSON.stringify({ account, state }),
      startupProfile: JSON.stringify({ account, profileId: 'main' }),
    }
    const fixture = (window.bench = { remote: state, version: 1, events: [] })
    const bytes = (value) => new TextEncoder().encode(JSON.stringify(value)).length
    window.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
      if (command === 'secure_read' && args.key in store) return store[args.key]
      if (command === 'secure_write' && ['state', 'accountSync'].includes(args.key)) {
        if (args.key === 'accountSync' && fixture.failOnce) {
          fixture.failOnce = false
          throw Error('Simulated vault interruption')
        }
        store[args.key] = args.value
        fixture.events.push({ name: args.key, bytes: new TextEncoder().encode(args.value).length })
        return
      }
      if (command === 'api_request' && args.path.startsWith('/account/')) {
        let reply
        if (args.path === '/account/sync/version') reply = { version: fixture.version }
        else if (args.path === '/account/sync/changes' && modern) {
          if (args.body.readProgress) {
            reply = { version: fixture.version, profiles: fixture.remote.profiles.map(
              ({ id, progress, deletedProgress, lastPlaybackAt }) => structuredClone({ id, progress, deletedProgress, lastPlaybackAt })) }
          } else {
            if (fixture.version === args.body.version) await new Promise(resolve => {
              const timer = setTimeout(resolve, 10_000)
              fixture.wake = () => { clearTimeout(timer); resolve() }
            })
            reply = { version: fixture.version, playbackOnly: !!fixture.playbackOnly }
          }
        }
        else if (args.path === '/account/sync') {
          if (args.method === 'PUT') {
            fixture.remote = structuredClone(args.body.state)
            reply = { version: ++fixture.version }
          } else reply = { ...(modern && !fixture.legacy ? { changes: 1 } : {}), version: fixture.version, state: structuredClone(fixture.remote) }
        } else if (args.path === '/account/progress') {
          reply = {
            profiles: fixture.remote.profiles.map(({ id, progress, deletedProgress }) =>
              structuredClone({ id, progress, deletedProgress }),
            ),
          }
        } else return { connections: [] }
        fixture.events.push({
          name: args.method + args.path,
          bytes: bytes(reply) + (args.body ? bytes(args.body) : 0),
        })
        return reply
      }
      return invoke(command, args)
    }
    fixture.position = () => JSON.parse(store.state).progress[0].position
    fixture.saved = () => JSON.parse(store.state).library.length
    fixture.baseline = () => JSON.parse(store.accountSync).state.library.length
  }, modern)
  await page.goto(url)
  await page.waitForFunction(() => window.bench.events.some((e) => e.name === 'accountSync'))
  const sample = async (label) => {
    const events = await page.evaluate(() => window.bench.events.splice(0))
    const result = {}
    for (const { name, bytes } of events) {
      const row = (result[name] ??= { count: 0, bytes: 0 })
      row.count++
      row.bytes += bytes
    }
    console.log(JSON.stringify({ label, result }))
    return result
  }
  await page.clock.runFor(1000)
  const startup = await sample('startup')
  await page.clock.runFor(60000)
  await sample('idle 60s')
  await page.clock.runFor(60000)
  const idle = await sample('idle next 60s')
  if (process.argv.includes('--check')) {
    assert.equal(startup['GET/account/sync'].count, 1)
    assert.equal(startup['POST/account/progress'].count, 1)
    assert.equal(idle.state, undefined)
    assert.equal(idle.accountSync, undefined)
    if (modern) {
      assert.equal(idle['GET/account/sync'], undefined)
      assert.equal(idle['POST/account/progress'], undefined)
      assert.equal(idle['GET/account/sync/version'], undefined)
      assert.ok(idle['POST/account/sync/changes'].count >= 5 && idle['POST/account/sync/changes'].count <= 6)
    } else {
      assert.equal(idle['GET/account/sync'].count, 2)
      assert.equal(idle['POST/account/progress'].count, 6)
    }
  }
  await page.evaluate(() => {
    const b = window.bench
    b.remote.library = b.remote.library.slice(1)
    b.remote.profiles[0].library = b.remote.library
    b.version++
    b.wake?.()
  })
  await page.clock.runFor(2000)
  assert.equal(await page.evaluate(() => window.bench.saved()), 999)
  await sample('remote removal')
  if (modern) {
    await page.evaluate(() => {
      const b = window.bench
      b.remote.progress[0].updatedAt = 3000
      b.remote.progress[0].position = 42
      b.remote.profiles[0].progress = b.remote.progress
      b.remote.profiles[0].lastPlaybackAt = 3000
      b.version++
      b.playbackOnly = true
      b.wake?.()
    })
    await page.clock.runFor(2500)
    assert.equal(await page.evaluate(() => window.bench.position()), 42)
    const changes = await sample('remote progress only')
    assert.equal(changes['GET/account/sync'], undefined)
    assert.equal(changes['POST/account/progress'], undefined)
    await page.evaluate(() => {
      const b = window.bench
      b.playbackOnly = false
      b.legacy = true
      b.version++
      b.wake?.()
    })
    await page.clock.runFor(2500)
    await sample('return to legacy server')
  }
  // An older server may return a different snapshot with the same version.
  await page.evaluate(() => {
    const b = window.bench
    b.remote.library = b.remote.library.slice(1)
    b.remote.profiles[0].library = b.remote.library
    b.failOnce = true
  })
  await page.clock.runFor(30500)
  await sample('unchanged revision and interrupted baseline')
  await page.clock.runFor(30500)
  const saved = await page.evaluate(() => [
    window.bench.saved(),
    window.bench.baseline(),
    window.bench.failOnce,
  ])
  assert.deepEqual(saved, [998, 998, false])
  await sample('recovered')
  assert.deepEqual(errors, [])
})
