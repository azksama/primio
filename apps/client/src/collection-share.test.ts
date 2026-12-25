import { describe, expect, it } from 'vitest'
import {
  collectionShareUrl,
  decodeSharedCollection,
  encodeSharedCollection,
} from './collection-share'
import { collectionKey } from './library-key'
import type { Collection, CollectionRules, Meta } from './types'

const movie: Meta = { id: 'm1', type: 'movie', name: 'Film' }
const series: Meta = { id: 's1', type: 'series', name: 'Série' }
const anime: Meta = { id: 'a1', type: 'series', name: 'Anime', category: 'anime' }
const library = [movie, series, anime]
const rawEncode = (value: unknown) =>
  Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')

describe('Shared collections', () => {
  it('round-trips a manual collection with unicode and recent sorting', () => {
    const collection: Collection = {
      id: 'c1',
      name: '  Soirée été 🌙  ',
      icon: 'star',
      items: [collectionKey(movie), collectionKey(series), collectionKey(anime)],
      sortRules: [{ key: 'recent', direction: 'desc' }],
    }
    const encoded = encodeSharedCollection(collection, library)
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(encoded).not.toContain('=')
    const url = collectionShareUrl(collection, library)
    expect(url).toBe('https://primio.azks.fr/watch#collection/' + encoded)
    expect(url.length).toBeLessThanOrEqual(7500)
    expect(decodeSharedCollection(encoded)).toEqual({
      v: 1,
      name: 'Soirée été 🌙',
      icon: 'star',
      items: [
        { id: 'm1', type: 'movie', name: 'Film' },
        { id: 's1', type: 'series', name: 'Série' },
        { id: 'a1', type: 'anime', name: 'Anime' },
      ],
      sortRules: [{ key: 'recent', direction: 'desc' }],
    })
  })

  it('round-trips automatic rules and keeps manual extras', () => {
    const rules: CollectionRules = {
      version: 1,
      match: 'all',
      groups: [
        {
          id: 'g1',
          match: 'all',
          conditions: [
            { id: 'c1', field: 'type', operator: 'is', value: 'anime' },
            { id: 'c2', field: 'rating', operator: 'gte', value: '7.5' },
          ],
        },
      ],
    }
    const collection: Collection = {
      id: 'c2',
      name: 'Animes bien notés',
      icon: 'anime',
      items: [collectionKey(movie)],
      rules,
    }
    const decoded = decodeSharedCollection(encodeSharedCollection(collection, library))
    expect(decoded).toEqual({
      v: 1,
      name: 'Animes bien notés',
      icon: 'anime',
      items: [{ id: 'm1', type: 'movie', name: 'Film' }],
      rules,
    })
    const automatic: Collection = { id: 'c3', name: 'Auto', items: [], rules }
    expect(decodeSharedCollection(encodeSharedCollection(automatic, library))).toEqual({
      v: 1,
      name: 'Auto',
      rules,
    })
  })

  it('trims shared items so the URL stays under the deep link limit', () => {
    const many = Array.from({ length: 200 }, (_, index) => ({
      id: 'id-' + index + '-' + 'x'.repeat(80),
      type: 'movie' as const,
      name: 'Title ' + index + ' ' + 'y'.repeat(140),
    }))
    const collection: Collection = {
      id: 'big',
      name: 'Grande collection',
      items: many.map(collectionKey),
      sortRules: [{ key: 'name', direction: 'asc' }],
    }
    const url = collectionShareUrl(collection, many)
    expect(url.length).toBeLessThanOrEqual(7500)
    const decoded = decodeSharedCollection(url.slice(url.indexOf('#collection/') + '#collection/'.length))
    expect(decoded.items?.length).toBeGreaterThan(0)
    expect(decoded.items?.length).toBeLessThanOrEqual(120)
    expect(decoded.name).toBe('Grande collection')
  })

  it('rejects malformed, oversized and invalid payloads', () => {
    const rejects = (
      value: string,
      message = /Collection partagée invalide|Invalid shared collection/,
    ) => expect(() => decodeSharedCollection(value)).toThrow(message)
    rejects('!'.repeat(20))
    rejects('a'.repeat(20))
    rejects('A'.repeat(7501))
    rejects(Buffer.from('{', 'utf8').toString('base64url'))
    rejects(Buffer.from('not json', 'utf8').toString('base64url'))
    rejects(rawEncode({ v: 2, name: 'Test', items: [{ id: 'm1', type: 'movie' }] }))
    rejects(rawEncode({ v: 1, name: '   ', items: [{ id: 'm1', type: 'movie' }] }))
    rejects(rawEncode({ v: 1, name: 'x'.repeat(61), items: [{ id: 'm1', type: 'movie' }] }))
    rejects(rawEncode({ v: 1, name: 'ok', icon: 'unknown', items: [{ id: 'm1', type: 'movie' }] }))
    rejects(rawEncode({ v: 1, name: 'ok', items: 'bad' }))
    rejects(rawEncode({ v: 1, name: 'ok', items: [{ id: 'm1', type: 'book' }] }))
    rejects(rawEncode({ v: 1, name: 'ok', items: [{ id: '', type: 'movie' }] }))
    rejects(rawEncode({ v: 1, name: 'ok', items: [{ id: 'x'.repeat(257), type: 'movie' }] }))
    rejects(rawEncode({ v: 1, name: 'ok', items: [{ id: 'm1', type: 'movie', name: 'x'.repeat(201) }] }))
    rejects(
      rawEncode({
        v: 1,
        name: 'ok',
        items: Array.from({ length: 121 }, (_, i) => ({ id: 'm' + i, type: 'movie' })),
      }),
    )
    rejects(rawEncode({ v: 1, name: 'ok', items: [] }))
    rejects(rawEncode({ v: 1, name: 'ok', rules: { version: 1, match: 'all', groups: [] } }))
    rejects(
      rawEncode({
        v: 1,
        name: 'ok',
        rules: {
          version: 1,
          match: 'all',
          groups: [
            { id: 'g', match: 'all', conditions: [{ id: 'c', field: 'unknown', operator: 'is', value: 'x' }] },
          ],
        },
      }),
    )
    rejects(
      rawEncode({ v: 1, name: 'ok', items: [{ id: 'm1', type: 'movie' }], sortRules: [{ key: 'bad', direction: 'asc' }] }),
    )
    rejects(
      rawEncode({ v: 1, name: 'ok', items: [{ id: 'm1', type: 'movie' }], sortRules: [{ key: 'name', direction: 'up' }] }),
    )
  })

  it('refuses to share an empty or invalid collection', () => {
    expect(() =>
      encodeSharedCollection({ id: 'empty', name: 'Vide', items: [] }, library),
    ).toThrow(/Collection partagée invalide|Invalid shared collection/)
    expect(() =>
      encodeSharedCollection(
        {
          id: 'bad',
          name: 'Bad',
          items: [],
          rules: { version: 1, match: 'all', groups: [] },
        },
        library,
      ),
    ).toThrow(/Collection partagée invalide|Invalid shared collection/)
  })
})
