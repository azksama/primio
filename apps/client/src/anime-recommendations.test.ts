import { describe, expect, it } from 'vitest'
import { isJapaneseAnimation, isRelatedAnime } from './preferences'

describe('Japanese animation recommendations', () => {
  it('requires both an explicit Japanese origin and the Animation tag', () => {
    const animation = { genres: ['Animation', 'Action'] }
    for (const country of ['JP', 'Japan', 'Japon', '日本', 'USA, JPN'])
      expect(isJapaneseAnimation({ ...animation, country })).toBe(true)
    expect(isJapaneseAnimation({ ...animation, production_countries: [{ iso_3166_1: 'JP', name: 'Japan' }] })).toBe(true)
    expect(isJapaneseAnimation({ genres: [' animation '], origin_country: ['JP'] })).toBe(true)
    for (const country of ['US', 'China', 'Corée du Sud', ''])
      expect(isJapaneseAnimation({ ...animation, country, category: 'anime', original_language: 'ja' })).toBe(false)
    for (const genres of [[], ['Anime'], ['Action'], ['Animation Studio']])
      expect(isJapaneseAnimation({ country: 'Japan', genres, id: 'kitsu:1' })).toBe(false)
  })
})

it('limits related anime to Japan alone or with China or Korea', () => {
  const title = {genres:['Animation']}
  for (const country of ['JP','Japon/Chine','中国, 日本','South Korea | Japan','JP;KR','JPN,Japan'])
    expect(isRelatedAnime({...title,country}), country).toBe(true)
  for (const country of ['Japan, USA','China','KR','China, Korea, Japan','France / JP',''])
    expect(isRelatedAnime({...title,country}), country).toBe(false)
  expect(isRelatedAnime({country:'JP',genres:['Anime']})).toBe(false)
})
