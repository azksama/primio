import { describe, expect, it } from 'vitest'
import { detailShareUrl, parseDeepLink } from './deeplinks'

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
