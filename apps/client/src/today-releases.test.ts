import { describe, expect, it } from 'vitest'
import { todayReleases } from './today-releases'
import type { ReleaseEntry } from './releases'
import type { Meta, Progress } from './types'

const meta: Meta = { id: 's1', type: 'series', name: 'Série' }
const movie: Meta = { id: 'm1', type: 'movie', name: 'Film' }
const now = new Date(2026, 11, 26, 15, 0, 0).getTime()
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0, 0).getTime()
const entry = (
  id: string,
  titleMeta: Meta,
  videoId: string,
  releasedAt: number,
  extra: Partial<ReleaseEntry> = {},
): ReleaseEntry => ({
  id,
  meta: titleMeta,
  videoId,
  title: 'Épisode ' + videoId,
  at: releasedAt,
  season: 1,
  episode: 1,
  ...extra,
})

describe('Today releases', () => {
  it('keeps available unwatched releases from the local day, sorted and deduplicated', () => {
    const entries = [
      entry('b', meta, 's1:2', at(26, 12), { episode: 2 }),
      entry('a', meta, 's1:1', at(26, 9)),
      entry('a', meta, 's1:1', at(26, 10)),
      entry('watched', meta, 's1:3', at(26, 8)),
      entry('unconfirmed', meta, 's1:4', at(26, 11), { unconfirmed: true }),
      entry('yesterday', meta, 's1:5', at(25, 20)),
      entry('tomorrow', meta, 's1:6', at(27, 1)),
      entry('movie', movie, 'm1', at(26, 14)),
    ]
    const progress: Progress[] = [
      { id: 's1', type: 'series', name: 'Série', videoId: 's1:3', position: 100, duration: 100, updatedAt: 1, watched: true },
    ]
    expect(todayReleases(entries, progress, now).map((item) => item.id)).toEqual([
      'a',
      'b',
      'movie',
    ])
    expect(todayReleases(entries, [], now).map((item) => item.id)).toEqual([
      'watched',
      'a',
      'b',
      'movie',
    ])
  })

  it('excludes completed episodes detected from position ratio', () => {
    const entries = [entry('done', meta, 's1:1', at(26, 9)), entry('open', meta, 's1:2', at(26, 10))]
    const progress = [
      { id: 's1', type: 'series', name: 'Série', videoId: 's1:1', position: 95, duration: 100, updatedAt: 1 },
    ]
    expect(todayReleases(entries, progress, now).map((item) => item.id)).toEqual(['open'])
  })
})
