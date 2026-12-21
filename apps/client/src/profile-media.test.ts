import { describe, expect, it, vi } from 'vitest'
import type { Addon, Meta } from './types'
import { createState, switchProfile, snapshotState } from './preferences'
import { numberEpisodes } from './screen-credits'
import { homeRows, moveShelf } from './home-layout'
import { ratedTitles, rate, eligibleEpisodes } from './profile-media'
import { recordProgress } from './progress'
import { forShuffle } from './anime-seasons'
import { playerOptions } from './downloads'

vi.mock('./subtitle-fonts', () => ({ customFontOptions: async () => ({}) }))

const show: Meta = {
  id: 'kitsu:42',
  name: 'Orbit',
  type: 'anime',
  videos: Array.from({ length: 26 }, (_, i) => ({
    id: 'kitsu:42:' + (i + 1),
    season: 1,
    episode: i + 1,
    title: 'T' + (i + 1),
  })),
}
const seasons = [
  { season_number: 0, episode_count: 3 },
  { season_number: 1, episode_count: 24 },
  { season_number: 2, episode_count: 2 },
]
describe('profile tools', () => {
  it('renumbers absolute episodes but resolves streams and history by the original video id', () => {
    const result = numberEpisodes(show, seasons)
    expect(result.videos?.[24]).toMatchObject({ season: 2, episode: 1, id: 'kitsu:42:25' })
    expect(show.videos?.[24].episode).toBe(25)
    expect(recordProgress([], result, 'kitsu:42:25', 1, 60)[0]).toMatchObject({
      season: 2,
      episode: 1,
      videoId: 'kitsu:42:25',
    })
  })
  it('declines missing episodes, conflicting air dates, and already split seasons', () => {
    const gap = { ...show, videos: show.videos?.slice(1) }
    expect(numberEpisodes(gap, seasons)).toBe(gap)
    const dated = { ...show, videos: show.videos?.map((v) => ({ ...v, released: '2026-01-01' })) }
    expect(
      numberEpisodes(
        dated,
        seasons.map((s) => ({ ...s, air_date: '2022-01-10' })),
      ),
    ).toBe(dated)
    const split = numberEpisodes(show, seasons)
    expect(numberEpisodes(split, seasons)).toBe(split)
  })
  it('excludes unavailable episodes and leaves all previous watch flags untouched on shuffle', () => {
    const videos = show.videos!.slice(0, 4)
    const meta = {
      ...show,
      videos: [...videos, { ...videos[0], season: 0 }, { ...videos[0], released: '2099-12-01' }],
    }
    const items = recordProgress([], forShuffle(meta), videos[3].id, 59, 60)
    expect(items.map((i) => i.videoId)).toEqual([videos[3].id])
    expect(eligibleEpisodes(meta, items, true)).toHaveLength(3)
    expect(eligibleEpisodes(meta, items, false)).toHaveLength(4)
  })
  it('keeps series and episode scores independent and supports removing a rating', () => {
    let state = rate(rate(createState(), show, 8, 'e1'), show, 10, 'e2')
    expect(ratedTitles(state.settings.ratings)[0].score).toBe(9)
    state = rate(state, show, 4)
    expect(ratedTitles(state.settings.ratings)[0].score).toBe(4)
    expect(rate(state, show, 0).settings.ratings).toHaveLength(2)
    const first = state.activeProfileId
    const saved = snapshotState({
      ...state,
      profiles: [...state.profiles, { ...createState().profiles[0], id: 'other' }],
    })
    const other = switchProfile(saved, 'other')
    expect(other.settings.ratings).toBeUndefined()
    expect(switchProfile(other, first).settings.ratings).toHaveLength(3)
  })
  it('restores order and visibility without storing addon URLs or offering required-search catalogs', () => {
    const addon: Addon = {
      enabled: true,
      url: 'https://example.invalid/configured',
      manifest: {
        id: 'app',
        name: 'App',
        version: '1',
        types: ['movie'],
        resources: ['catalog'],
        catalogs: [
          { type: 'movie', id: 'latest' },
          { type: 'movie', id: 'search', extra: [{ name: 'search', isRequired: true }] },
        ],
      },
    }
    const targets = homeRows([addon], []).filter((r) => r.source)
    expect(targets.length).toBe(1)
    expect(targets[0].hidden).toBe(true)
    expect(targets[0].id).not.toContain('configured')
    const row = { id: targets[0].id, title: 'Films', hidden: false, banner: true }
    expect(homeRows([addon], [row, row])[0]).toMatchObject(row)
    expect(homeRows([addon], [row, row])).toHaveLength(7)
  })
  it('uses the same player options for downloads and streaming', async () => {
    expect(
      await playerOptions({
        ...createState().settings,
        nightAudio: true,
        syncCues: false,
        skipIntro: true,
        skipRecaps: false,
      }),
    ).toMatchObject({
      nightAudio: true,
      syncCues: false,
      chapterIntros: true,
      chapterRecaps: false,
    })
  })
})

it('orders visible sections by number while preserving hidden and banner-only entries', () => {
  const rows = homeRows([], []).map((row, i) => ({
    ...row,
    hidden: i === 0 || i === 3,
    banner: i === 3,
  }))
  const top = moveShelf(rows, 'plugins', 1)
  expect(top.filter((row) => !row.hidden).map((row) => row.id)).toEqual([
    'plugins',
    'discover',
    'movie',
    'anime',
  ])
  expect(top.filter((row) => row.hidden)).toEqual([rows[0], rows[3]])
  expect(
    moveShelf(top, 'plugins', 999)
      .filter((row) => !row.hidden)
      .at(-1)?.id,
  ).toBe('plugins')
  expect(moveShelf(top, 'plugins', 1.2)).toBe(top)
  expect(moveShelf(top, 'series', 2)).toBe(top)
})
