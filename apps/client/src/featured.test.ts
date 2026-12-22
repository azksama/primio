import { expect, it } from 'vitest'
import { distinctGenres } from './genres'
import { bannerSelection, featuredSelection, imdbScore } from './featured'
import type { Meta } from './types'

it('preserves provider order on a tie, genre affinity and type-specific saved IDs', () => {
  const movie = { id: 'same', type: 'movie', name: 'Film', genres: ['Drama'] }
  const show = { ...movie, type: 'series', name: 'Show' }
  const preferred = { ...movie, id: 'first' }
  const items = [
    movie,
    show,
    { ...movie, genres: [], id: 'other' },
    preferred,
    { ...preferred, id: 'second' },
    { ...show, id: 'alternate' },
  ]
  expect(featuredSelection(items, [movie]).map((x) => x.meta)).toEqual([preferred, show])
})

it('rotates one movie, one series and one anime without classifying anime as series', () => {
  const items: Meta[] = [
    {
      id: 'a',
      type: 'series',
      name: 'Anime',
      category: 'anime',
      country: 'JP',
      genres: ['Animation'],
    },
    { id: 's', type: 'series', name: 'Series' },
    { id: 'm', type: 'movie', name: 'Movie', genres: ['Drama'] },
    { id: 'n', type: 'movie', name: 'New movie', genres: ['Drama'] },
  ]
  expect(featuredSelection(items, [items[2]]).map((x) => x.meta.id)).toEqual(['n', 's', 'a'])
  expect(featuredSelection(items.slice(0, 1), []).map((x) => x.category)).toEqual(['anime'])
  expect(featuredSelection([], [])).toEqual([])
})

const film = { type: 'movie', id: 'movie', name: 'Film' }
const series = { type: 'series', id: 'show', name: 'Show' }
const missing = { type: 'anime', id: 'anime', name: 'Unknown' }
it('never injects resume into automatic or custom banners', () => {
  for (const source of [
    [],
    [missing],
    [{ ...missing, genres: ['Animation'], country: 'US' }],
    [{ ...missing, genres: ['Drama'], country: 'JP' }],
    [{ ...series, id: 'hidden' }],
  ]) {
    const picks = bannerSelection([source], [film], [], ['series:hidden'], [series])
    expect(picks.map((item) => item.meta)).toEqual([film])
  }
  const valid = { ...missing, country: 'JP', genres: ['Animation'] }
  expect(bannerSelection([[missing, valid]], [film], [], [], [series])).toEqual([
    { meta: valid, category: 'anime' },
    { meta: film, category: 'movie' },
  ])
})
it('rotates multiple catalogs of the same type without repeating or resurrecting dismissed titles', () => {
  const b = { ...film, id: 'second' },
    c = { ...film, id: 'third' },
    d = { ...film, id: 'fourth' }
  const picks = bannerSelection(
    [
      [film, b],
      [film, c, d],
    ],
    [],
    [],
    ['movie:third'],
  )
  expect(picks.map((item) => item.meta.id)).toEqual(['movie', 'fourth', 'second'])
})

it('picks a recent leader and a distinct genre match per category, excluding future and in-progress titles', () => {
  const base = [film, series, { ...missing, country: 'JP' }]
  const make = (key: string, releaseInfo: string, imdbRating: string, genre: string) =>
    base.map((m) => ({
      ...m,
      id: key + m.type,
      releaseInfo,
      imdbRating,
      genres: m.type === 'anime' ? ['Animation', genre] : [genre],
    }))
  const watching = make('resume', '2025', '10', 'Drama')
  const latest = make('top', '2025', '8,9', 'Action')
  const matches = make('taste', '2023', '7', 'Drama')
  const inputs = [
    ...make('old', '2001', '9.7', 'Romance'),
    ...make('future', '2999', '10', 'Drama'),
    ...make('runner', '2025', '7.5', 'Adventure'),
    ...watching,
    ...latest,
    ...matches,
    ...latest,
  ]
  const picks = bannerSelection([], inputs, make('saved', '2015', '5', 'Drame'), [], watching)
  expect(picks.map((x) => x.meta)).toEqual([...latest, ...matches])
  expect(imdbScore(latest[0])).toBe(8.9)
  expect(imdbScore({ ...film, rating: 9, ratingSource: 'TMDB' })).toBe(0)
})
it('merges translated and compound genre aliases without losing original provider keys', () => {
  expect(
    distinctGenres([
      'Animation',
      'Drama',
      'Sci-Fi & Fantasy',
      'Mystery',
      'Drame',
      'Science-Fiction & Fantastique',
      'Mystère',
      'Science-fiction',
      'Fantastique',
      'Thriller',
      'thriller',
      'anime',
    ]),
  ).toEqual(['Animation', 'Drama', 'Sci-Fi & Fantasy', 'Mystery', 'Thriller'])
})
