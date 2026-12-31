import { describe, expect, it } from 'vitest'
import { collectionMetadataPlan } from './collection-metadata'
import { collectionKey } from './library-key'

const shouldPreloadCollections = (...args: Parameters<typeof collectionMetadataPlan>) => collectionMetadataPlan(...args) !== null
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
  it('limits cover repair to missing posters plus unique manual entries', () => {
    const key = collectionKey(title)
    const manual = collection({ items: [key] })
    expect(collectionMetadataPlan([title], [manual, manual], 'name')).toEqual([key])
    expect(collectionMetadataPlan([{ ...title, poster: undefined }], [], 'name')).toEqual([])
    expect(collectionMetadataPlan([title], [], 'name')).toBeNull()
    expect(collectionMetadataPlan([title], [], 'year')).toBe('all')
    expect(collectionMetadataPlan([title], [collection({rules:rules('genre')})], 'name')).toBe('all')
  })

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
