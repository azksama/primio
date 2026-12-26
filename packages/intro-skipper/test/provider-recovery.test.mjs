import assert from 'node:assert/strict'
import test from 'node:test'
import { createIntroSkipper } from '../dist/index.js'

const options = { aniSkip: true, skipIntro: true }
const aniSkip = { results: [{ skipType: 'op', interval: { startTime: 5, endTime: 65 } }] }
const series = { id: 'tt22', type: 'anime', malId: 2 }

test('a synchronous fallback failure keeps validated AniSkip segments', async () => {
  const skipper = createIntroSkipper(url => {
    if (url.includes('introdb')) throw Error('Transport unavailable')
    return Promise.resolve(aniSkip)
  })
  const result = await skipper.resolve(series, 'tt22:1:1', options)
  assert.deepEqual(result.map(item => item.provider), ['AniSkip'])
})

test('an inferred title mapping only applies to an unambiguous first season', async () => {
  const urls = []
  const skipper = createIntroSkipper(async url => {
    urls.push(url)
    if (url.includes('filter[text]')) return {
      data: [{ id: '1', attributes: { canonicalTitle: 'Title', titles: {} } }],
    }
    if (url.includes('/mappings')) return {
      data: [{ attributes: { externalSite: 'myanimelist/anime', externalId: '2' } }],
    }
    return aniSkip
  })
  const title = { id: 'show', name: 'Title', type: 'anime' }
  for (const id of ['show:0:1', 'show:2:1', 'show:unknown:1', 'show:1.5:1']) {
    assert.deepEqual(await skipper.resolve(title, id, options), [])
  }
  assert.equal(urls.length, 0)
  assert.equal((await skipper.resolve(title, 'show:1:1', options)).length, 1)
  assert.equal(urls.length, 3)
})

test('invalid episode numbers are never sent to either transport', async () => {
  const urls = []
  const skipper = createIntroSkipper(async url => { urls.push(url); return {} })
  for (const id of ['tt22:1:1.25', 'tt22:1:Infinity', 'tt22:1:9007199254740992']) {
    assert.deepEqual(await skipper.resolve(series, id, options), [])
  }
  assert.deepEqual(urls, [])
})

test('a caller cannot corrupt subsequent cache reads or concurrent results', async () => {
  let calls = 0
  const skipper = createIntroSkipper(async () => { calls++; return aniSkip })
  const read = () => skipper.resolve(series, 'tt22:1:1', { ...options, skipIntro: false })
  const [a, b] = await Promise.all([read(), read()])
  a[0].end = 12345
  a.pop()
  assert.equal(b[0]?.end, 65)
  assert.equal((await read())[0]?.end, 65)
  assert.equal(calls, 1)
})
