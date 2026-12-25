import { describe, expect, it } from 'vitest'
import { shouldPreloadCollections } from './collection-metadata'
import type { Collection, CollectionCondition, CollectionRules, Meta } from './types'

const title: Meta = {
  id: 'tt1',
  type: 'movie',
  name: 'Title',
  poster: 'https://example.org/poster.jpg',
}
const collection = (value: Partial<Collection>): Collection => ({
  id: 'collection',
  name: 'Collection',
  items: [],
  ...value,
})
const rules = (...fields: CollectionCondition['field'][]): CollectionRules => ({
  version: 1,
  match: 'all',
  groups: [
    {
      id: 'group',
      match: 'all',
      conditions: fields.map((field) => ({
        id: field,
        field,
        operator: 'is',
        value: field === 'rating' ? '8' : 'movie',
      })),
    },
  ],
})

describe('Collection metadata preloading', () => {
  it('preloads missing covers and metadata-backed library sorts', () => {
    expect(shouldPreloadCollections([title], undefined, 'name')).toBe(false)
    expect(shouldPreloadCollections([{ ...title, poster: undefined }], undefined, 'name')).toBe(
      true,
    )
    for (const sort of ['rating', 'year', 'runtime'])
      expect(shouldPreloadCollections([title], [], sort)).toBe(true)
  })

  it('preloads metadata for collections with rules, numeric sorts or manual items', () => {
    expect(shouldPreloadCollections([title], [collection({ rules: rules('rating') })], 'name')).toBe(
      true,
    )
    expect(
      shouldPreloadCollections(
        [title],
        [collection({ sortRules: [{ key: 'year', direction: 'desc' }] })],
        'name',
      ),
    ).toBe(true)
    expect(shouldPreloadCollections([title], [collection({ items: ['tt1'] })], 'name')).toBe(true)
    expect(shouldPreloadCollections([title], [collection({ rules: rules('type') })], 'name')).toBe(
      false,
    )
  })
})
