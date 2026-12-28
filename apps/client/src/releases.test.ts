import { describe, expect, it } from 'vitest'
import { inboxEpisodes, newerVersion, releaseEntries, releasesByDay, titleWatched } from './releases'
import { recordProgress } from './progress'
import type { Meta } from './types'

const series: Meta = {
  id: 's1',
  type: 'series',
  name: 'Series',
  videos: [
    { id: 's1:1:1', title: 'One', season: 1, episode: 1, released: '2020-01-01' },
    { id: 's1:1:2', title: 'Two', season: 1, episode: 2, released: '2099-01-01' },
  ],
}
describe('Library releases', () => {
  it('limits confirmed notifications, keeps ties stable and respects both date bounds', () => {
    const [base] = releaseEntries([series])
    const entries = Array.from({length: 240}, (_,i) => ({
      ...base, at: Math.floor(i/3), videoId: String(i), unconfirmed: i%7 === 0,
    }))
    for (const [since, now] of [[0,100],[5,30],[10,10],[80,90],[0,-1],[41,40]]) {
      const expected = entries.filter(e => !e.unconfirmed && e.at<=now && e.at>=since)
        .sort((a,b)=>b.at-a.at).slice(0,100)
      expect(inboxEpisodes({entries, now, inbox:{since,read:[]}})).toEqual(expected)
    }
  })
  it('groups the selected local month only and keeps chronological order on leap day', () => {
    const entries = releaseEntries([
      {
        ...series,
        videos: [
          '2023-02-28T15:00',
          '2024-02-29T23:59',
          '2024-02-29T00:01',
          '2024-03-01T00:00',
        ].map((released, i) => ({ id: String(i), title: 'Episode', released })),
      },
    ])
    const days = releasesByDay(entries, 2024, 1)
    expect(days).toHaveLength(30)
    expect(days[28]).toEqual([])
    expect(days[29].map((e) => e.videoId)).toEqual(['2', '1'])
    expect(days.flat()).toHaveLength(2)
  })
  it('deduplicates provider metadata and excludes unusable release dates', () => {
    const result = releaseEntries([
      series,
      {
        ...series,
        videos: [...series.videos!, { id: 'unknown', title: 'Unknown', released: 'invalid' }],
      },
    ])
    expect(result.map((e) => e.videoId)).toEqual(['s1:1:1', 's1:1:2'])
  })
  it('hides a series only when all its released episodes have been watched', () => {
    const progress = recordProgress([], series, 's1:1:1', 100, 100)
    expect(titleWatched(series, progress, [])).toBe(false)
    expect(titleWatched(series, progress, [series])).toBe(true)
    expect(
      titleWatched(series, progress, [
        {
          ...series,
          videos: [...series.videos!, { id: 's1:1:3', title: 'Three', released: '2020-01-02' }],
        },
      ]),
    ).toBe(false)
  })
  it('compares version components numerically and rejects malformed versions', () => {
    expect(newerVersion('0.2.10', '0.2.9')).toBe(true)
    for (const value of ['0.2.4', '0.1.9', 'x', '0.2.5-preview', '0.-1.2'])
      expect(newerVersion(value, '0.2.4')).toBe(false)
  })
})
