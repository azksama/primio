import type { Meta, Progress, UserState, Settings } from './types'
import { isEpisodeAvailable } from './episode-order'
import { findProgress, isWatched } from './progress'
import { isAnime } from './preferences'
import { collectionKey } from './library-key'

export interface PersonalRating {
  id: string
  title: Pick<Meta, 'type' | 'id' | 'name' | 'category'>
  score: number
  episode: boolean
  updatedAt: number
}
export const ratingKey = (m: Meta, video?: string) => JSON.stringify([m.type, m.id, video ?? null])
export function rate(state: UserState, m: Meta, score: number, video?: string) {
  const id = ratingKey(m, video)
  const ratings = (state.settings.ratings ?? []).filter((r) => r.id !== id)
  const title = {
    type: m.type,
    id: m.id,
    name: m.name.slice(0, 240),
    category: isAnime(m) ? ('anime' as const) : m.category,
  }
  if (score >= 1 && score <= 10 && Number.isInteger(score))
    ratings.push({ id, score, episode: video !== undefined, title, updatedAt: Date.now() })
  return { ...state, settings: { ...state.settings, ratings: ratings.slice(-2000) } }
}

// A title's explicit score takes precedence over its episode average.
export function ratedTitles(ratings: Settings['ratings']) {
  const grouped = new Map<string, { meta: Meta; score: number; count: number; direct: boolean }>()
  for (const r of ratings ?? []) {
    const key = collectionKey(r.title),
      old = grouped.get(key)
    if (!r.episode || !old)
      grouped.set(key, { meta: r.title, score: r.score, count: 1, direct: !r.episode })
    else if (!old.direct) {
      old.score += r.score
      old.count++
    }
  }
  return [...grouped.values()]
    .map((v) => ({ meta: v.meta, score: v.score / v.count }))
    .sort((a, b) => b.score - a.score)
}

export function eligibleEpisodes(
  meta: Meta,
  progress: Progress[],
  unseen: boolean,
  now = Date.now(),
) {
  return (meta.videos ?? []).filter(
    (v) =>
      isEpisodeAvailable(v, now) &&
      (!unseen || !isWatched(findProgress(progress, meta.type, v.id))),
  )
}
