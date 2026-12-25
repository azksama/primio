import { describe, it, expect } from 'vitest'
import { episodeQueue, playbackMeta, watchVideoId } from './episodes'
const meta = {
  id: 'series',
  name: 'Series',
  type: 'series',
  videos: [
    { id: 's2e1', title: 'Next season', season: 2, episode: 1 },
    { id: 's1e2', title: 'Second', season: 1, episode: 2 },
    { id: 'special', title: 'Special', season: 0, episode: 1 },
    { id: 's1e1', title: 'First', season: 1, episode: 1 },
    { id: 'future', title: 'Future', season: 3, episode: 1, released: '2100-01-01' },
  ],
}
describe('episode queue', () => {
  it('keeps real numbers, cross-season order and first matching progress in a long series', () => {
    const videos = Array.from({ length: 2400 }, (_, i) => ({
      id: 'long-' + i, episode: 1 + (i % 40), season: Math.floor(i / 40) + 1,
      title: 'Episode ' + i, thumbnail: 'https://example.org/' + i,
    }))
    const series = { ...meta, videos: [...videos].reverse() }
    const progress = videos.slice(0, 2040).map((v, i) => ({
      type: meta.type, id: meta.id, name: meta.name, videoId: v.id,
      duration: 100, position: 100, updatedAt: i + 1,
    }))
    const last = progress[2039]!
    const entries = [{ ...last, type: 'anime', position: 1 }, { ...last, position: 50 }, ...progress]
    const queue = episodeQueue(series, last.videoId, Date.now(), true, entries)
    const journal = playbackMeta(series, last.videoId)
    expect(journal.seasonCount).toBe(60)
    expect(journal.videos).toEqual([{ ...videos[2039], title: '' }])
    expect(JSON.stringify(journal).length).toBeLessThan(512)
    expect(queue.episodes).toHaveLength(2400)
    expect(queue.episodes[2039]).toMatchObject({ season: 51, episode: 40, current: true, position: 50, thumbnail: '' })
    expect(queue.episodes[2040]).toMatchObject({ season: 52, episode: 1, thumbnail: '' })
    expect(queue.nextVideoId).toBe('long-2040')
    expect(watchVideoId(series, progress)).toBe('long-2040')
  })
  it('transfers measured progress even when a manual watched status overrides it', () => {
    const saved = { id: meta.id, name: meta.name, type: meta.type, videoId: 's1e1', position: 45, duration: 100, updatedAt: 1, watched: false }
    expect(episodeQueue(meta, 's1e1', Date.now(), false, [saved]).episodes.find(v => v.id === 's1e1'))
      .toMatchObject({ progress: .45, position: 45, duration: 100, watched: false })
    expect(episodeQueue(meta, 's1e1', Date.now(), false, [{ ...saved, watched: true }]).episodes.find(v => v.id === 's1e1'))
      .toMatchObject({ progress: 1, position: 45, duration: 100, watched: true })
    expect(episodeQueue(meta, 's1e1').episodes.find(v => v.id === 's1e1'))
      .toMatchObject({ progress: 0, position: 0, duration: 0 })
  })
  it('transfers artwork and synopsis and conceals spoilers for unwatched episodes', () => {
    const rich = { ...meta, videos: [{ id: 's1e1', title: 'Long episode title', season: 1, episode: 1,
      thumbnail: 'https://example.org/episode.jpg', overview: 'Episode synopsis' }] }
    expect(episodeQueue(rich, 's1e1').episodes[0]).toMatchObject({ thumbnail: 'https://example.org/episode.jpg', description: 'Episode synopsis' })
    expect(episodeQueue(rich, 's1e1', Date.now(), true).episodes[0]).toMatchObject({ thumbnail: '', description: '' })
    expect(episodeQueue(rich, 's1e1', Date.now(), true).episodes[0].title).not.toBe('Long episode title')
  })
  it('falls back from an empty thumbnail to background and exposes a fallback thumbnail', () => {
    const artwork = { ...meta, background: 'https://example.org/background.jpg', poster: 'https://example.org/poster.jpg', videos: [{ id: 's1e1', title: 'First', season: 1, episode: 1, thumbnail: '' }] }
    expect(episodeQueue(artwork, 's1e1').episodes[0]).toMatchObject({
      thumbnail: 'https://example.org/background.jpg',
      fallbackThumbnail: 'https://example.org/background.jpg',
    })
    expect(episodeQueue(artwork, 's1e1', Date.now(), true).episodes[0]).toMatchObject({
      thumbnail: 'https://example.org/background.jpg',
      fallbackThumbnail: 'https://example.org/background.jpg',
    })
    const posterOnly = { ...meta, poster: 'https://example.org/poster.jpg', videos: [{ id: 's1e1', title: 'First', season: 1, episode: 1 }] }
    expect(episodeQueue(posterOnly, 's1e1').episodes[0]).toMatchObject({
      thumbnail: 'https://example.org/poster.jpg',
      fallbackThumbnail: 'https://example.org/poster.jpg',
    })
  })
  it('does not select a future or unconfirmed first episode', () => {
    expect(watchVideoId({ ...meta, videos: [meta.videos[4]] }, [])).toBeUndefined()
    expect(watchVideoId({ ...meta, videos: [{ ...meta.videos[3], releaseUnconfirmed: true }] }, [])).toBeUndefined()
  })
  it('sorts episodes and crosses season boundaries', () => {
    expect(episodeQueue(meta, 's1e1').nextVideoId).toBe('s1e2')
    expect(episodeQueue(meta, 's1e2').nextVideoId).toBe('s2e1')
  })
  it('does not autoplay future episodes or invent a successor', () => {
    expect(episodeQueue(meta, 's2e1').nextVideoId).toBe('')
    expect(episodeQueue(meta, 'missing').nextVideoId).toBe('')
    expect(episodeQueue(meta, 's1e1').episodes.some((v) => v.id === 'future')).toBe(true)
  })
  it('supports single-season anime without season metadata', () => {
    const anime = {
      id: 'mal:1',
      name: 'Anime',
      type: 'anime',
      videos: [
        { id: 'a1', title: 'One', episode: 1 },
        { id: 'a2', title: 'Two', episode: 2 },
      ],
    }
    expect(episodeQueue(anime, 'a1').nextVideoId).toBe('a2')
    expect(new Set(episodeQueue(anime, 'a1').episodes.map((v) => v.season)).size).toBe(1)
  })
})
