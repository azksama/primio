import { describe, expect, it } from 'vitest'
import { collectionShareUrl } from './collection-share'
import { detailShareUrl, parseDeepLink } from './deeplinks'
import type { Collection, Meta } from './types'

describe('Title deep links', () => {
  it('builds and parses title links across the supported content types', () => {
    expect(detailShareUrl({ type: 'series', id: 'tt123' })).toBe(
      'https://primio.azks.fr/watch#detail/series/tt123',
    )
    expect(parseDeepLink('https://primio.azks.fr/watch#detail/series/tt123')).toEqual({
      kind: 'meta',
      type: 'series',
      id: 'tt123',
    })
    expect(detailShareUrl({ type: 'anime', id: 'kitsu:1/2' })).toBe(
      'https://primio.azks.fr/watch#detail/anime/kitsu%3A1%2F2',
    )
    expect(parseDeepLink('https://primio.azks.fr/watch#detail/anime/kitsu%3A1%2F2')).toEqual({
      kind: 'meta',
      type: 'anime',
      id: 'kitsu:1/2',
    })
  })

  it('rejects malformed title links and invalid share targets', () => {
    for (const value of [
      'https://primio.azks.fr/watch',
      'https://primio.azks.fr/watch#detail',
      'https://primio.azks.fr/watch#detail/unknown/tt123',
      'https://primio.azks.fr/watch#detail/movie/',
      'https://primio.azks.fr/watch#detail/movie/tt123/extra',
      'https://primio.azks.fr/watch?x=1#detail/movie/tt123',
      'http://primio.azks.fr/watch#detail/movie/tt123',
      'https://user:secret@primio.azks.fr/watch#detail/movie/tt123',
      'https://primio.azks.fr:444/watch#detail/movie/tt123',
      'https://primio.azks.fr/watch#detail/movie/%E0%A4%A',
      'primio://detail/movie/%E0%A4%A',
      'primio://detail/movie/' + 'a'.repeat(257),
    ])
      expect(() => parseDeepLink(value)).toThrow()
    expect(() => parseDeepLink('primio://detail/movie/%E0%A4%A')).toThrow('Invalid title details.')
    expect(() => detailShareUrl({ type: 'unknown', id: 'tt123' })).toThrow(
      'Invalid title details.',
    )
    expect(() => detailShareUrl({ type: 'movie', id: '' })).toThrow('Invalid title details.')
    expect(() => detailShareUrl({ type: 'movie', id: 'a'.repeat(257) })).toThrow(
      'Invalid title details.',
    )
  })
})

describe('Collection deep links', () => {
  const library: Meta[] = [
    { id: 'tt1', type: 'movie', name: 'Film' },
    { id: 'tt2', type: 'series', name: 'Série' },
  ]
  const collection: Collection = {
    id: 'c1',
    name: 'Ma sélection',
    icon: 'star',
    items: [JSON.stringify(['movie', 'tt1']), JSON.stringify(['series', 'tt2'])],
    sortRules: [{ key: 'recent', direction: 'desc' }],
  }
  const expected = {
    v: 1,
    name: 'Ma sélection',
    icon: 'star',
    items: [
      { id: 'tt1', type: 'movie', name: 'Film' },
      { id: 'tt2', type: 'series', name: 'Série' },
    ],
    sortRules: [{ key: 'recent', direction: 'desc' }],
  } as const

  it('builds and parses collection links on the web and app schemes', () => {
    const url = collectionShareUrl(collection, library)
    expect(url.startsWith('https://primio.azks.fr/watch#collection/')).toBe(true)
    expect(parseDeepLink(url)).toEqual({ kind: 'collection', collection: expected })
    const payload = url.slice(url.indexOf('#collection/') + '#collection/'.length)
    expect(parseDeepLink('primio://collection/' + payload)).toEqual({
      kind: 'collection',
      collection: expected,
    })
  })

  it('rejects malformed and oversized collection links', () => {
    for (const value of [
      'https://primio.azks.fr/watch#collection',
      'https://primio.azks.fr/watch#collection/',
      'https://primio.azks.fr/watch#collection/not*valid',
      'https://primio.azks.fr/watch#collection/aaaaaaaa',
      'https://primio.azks.fr/watch#collection/..',
      'https://primio.azks.fr/watch?x=1#collection/abcdefgh',
      'https://evil.test/watch#collection/abcdefgh',
      'primio://collection/',
      'primio://collection/not*valid',
      'primio://collection/abcdefgh?token=private',
      'primio://collection/abcdefgh#extra',
      'https://primio.azks.fr/watch#collection/' + 'a'.repeat(8200),
    ])
      expect(() => parseDeepLink(value)).toThrow()
    expect(() => parseDeepLink('https://primio.azks.fr/watch#collection/not*valid')).toThrow(
      /Collection partagée invalide|Invalid shared collection/,
    )
  })
})
