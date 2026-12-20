import { expect, it } from 'vitest'
import { featuredSelection } from './featured'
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
    { id: 'a', type: 'series', name: 'Anime', category: 'anime', country: 'JP', genres: ['Animation'] },
    { id: 's', type: 'series', name: 'Series' },
    { id: 'm', type: 'movie', name: 'Movie', genres: ['Drama'] },
    { id: 'n', type: 'movie', name: 'New movie', genres: ['Drama'] },
  ]
  expect(featuredSelection(items, [items[2]]).map((x) => x.meta.id)).toEqual(['n', 's', 'a'])
  expect(featuredSelection(items.slice(0, 1), []).map((x) => x.category)).toEqual(['anime'])
  expect(featuredSelection([], [])).toEqual([])
})
