import { afterEach, expect, it, vi } from 'vitest'
import { sourcePreloader, shouldPrepare } from './source-prefetch'
import { streams, type StreamResults } from './addons'
import { nextEpisodeTtl } from './playback-preparation'
import { watchVideoId } from './episodes'
import type { Meta, Stream } from './types'

vi.mock('./addons', () => ({ streams: vi.fn() }))
afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})
const film: Meta = { name:'Film', id:'movie-1', type:'movie' }
const series: Meta = { name:'TV', id:'s', type:'series', videos:[
  { id:'ep1',season:1, episode:1, title:'One' },
  { id:'ep2',season:1, episode:2, title:'Two' },
]}
const progress = { ...film,videoId:film.id,position:30,duration:100,updatedAt:10 }
const snapshot: StreamResults = { items:[{url:'https://demo.invalid/1'} as Stream], groups:[], pending:0, failed:0, providers:1 }

it('prepares only saved or started titles and uses the next episode when appropriate',()=>{
  expect(shouldPrepare(film,[],[])).toBe(false)
  expect(shouldPrepare(film,[film],[])).toBe(true)
  expect(shouldPrepare(film,[],[progress])).toBe(true)
  expect(shouldPrepare(film,[],[{...progress,position:100}])).toBe(false)
  expect(shouldPrepare(series,[series],[])).toBe(true)
  expect(shouldPrepare(series,[],[progress])).toBe(false)
  const current = {...progress,...series, videoId:'ep1',season:1,episode:1}
  expect(shouldPrepare(series,[],[current])).toBe(true)
  expect(watchVideoId(series,[current])).toBe('ep1')
  expect(watchVideoId(series,[{...current,position:100}])).toBe('ep2')
})

it('shares a pending source lookup and forwards both early and final snapshots',async()=>{
  let finish!: () => void
  vi.mocked(streams).mockImplementationOnce(async (_addons,_type,_id,update)=>{
    update?.({...snapshot, pending:1})
    await new Promise<void>(resolve => {finish=resolve})
    update?.(snapshot)
    return snapshot
  })
  const cache=sourcePreloader([])
  cache.prepare('series','ep2')
  cache.prepare('series','ep2')
  await Promise.resolve()
  const notify=vi.fn()
  const result=cache.consume('series','ep2',notify)
  expect(notify).toHaveBeenCalledWith({...snapshot,pending:1})
  finish()
  expect(await result).toEqual(snapshot)
  expect(notify).toHaveBeenLastCalledWith(snapshot)
  expect(streams).toHaveBeenCalledTimes(1)
})

it('does not reuse expired or unrelated results',async()=>{
  vi.useFakeTimers()
  vi.mocked(streams).mockResolvedValue(snapshot)
  const cache=sourcePreloader([])
  cache.prepare('movie','one')
  await vi.advanceTimersByTimeAsync(60_000)
  await cache.consume('movie','one',vi.fn())
  cache.prepare('movie','one')
  await cache.consume('movie','two',vi.fn())
  expect(streams).toHaveBeenCalledTimes(4)
})

it('retains the next episode lookup through the 3m30 lead time but expires after a long pause', async () => {
  vi.useFakeTimers()
  vi.mocked(streams).mockResolvedValue(snapshot)
  const cache = sourcePreloader([])
  await cache.prepare('series', 'ep2', nextEpisodeTtl)
  await vi.advanceTimersByTimeAsync(210_000)
  await cache.consume('series', 'ep2', vi.fn())
  expect(streams).toHaveBeenCalledTimes(1)
  await cache.prepare('series', 'ep3', nextEpisodeTtl)
  await vi.advanceTimersByTimeAsync(nextEpisodeTtl)
  await cache.consume('series', 'ep3', vi.fn())
  expect(streams).toHaveBeenCalledTimes(3)
})

it('keeps the working episode provider when another addon fails, but retries an empty lookup', async () => {
  const cache = sourcePreloader([])
  vi.mocked(streams).mockResolvedValueOnce({ ...snapshot, failed: 1, providers: 2 })
    .mockResolvedValueOnce({ ...snapshot, items: [], failed: 1 })
    .mockResolvedValue(snapshot)
  await cache.prepare('series', 'ep2', nextEpisodeTtl, true)
  const result = await cache.consume('series', 'ep2', vi.fn())
  expect(result.items[0]).toBe(snapshot.items[0])
  expect(streams).toHaveBeenCalledTimes(1)
  await cache.prepare('series', 'ep3', nextEpisodeTtl, true)
  expect((await cache.consume('series', 'ep3', vi.fn())).items).toHaveLength(1)
  expect(streams).toHaveBeenCalledTimes(3)
})
