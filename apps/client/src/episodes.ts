import { isGrouped } from './anime-seasons'
import { t } from './i18n'
import { isWatched, viewingFraction } from './progress'
import { compareEpisodes, isEpisodeAvailable } from './episode-order'
import { cleanDescription } from './content'
import type { Meta, Progress } from './types'
// Preserve the first match, as findProgress does, without rescanning a profile
// for every field of every episode in a large catalogue.
function episodeProgressIndex(items: Progress[], type: string) {
  const index = new Map<string, Progress>()
  for (const item of items) {
    if (item.type === type && !index.has(item.videoId)) index.set(item.videoId, item)
  }
  return index
}

export function episodeQueue(
  meta: Meta,
  currentId: string,
  now = Date.now(),
  hideSpoilers = false,
  progress: Progress[] = [],
  skip?: ReadonlySet<string>,
) {
  const episodes = (meta.type === 'movie' ? [] : (meta.videos ?? []))
    .slice()
    .sort(compareEpisodes)
  const saved = episodeProgressIndex(progress, meta.type)
  const index = episodes.findIndex((v) => v.id === currentId)
  const current = episodes[index]
  const next =
    index >= 0
      ? episodes
          .slice(index + 1)
          .find((v) => isEpisodeAvailable(v, now) && !skip?.has(v.id))
      : undefined
  return {
    episodes: episodes.map((v) => {
      const row = saved.get(v.id)
      const watched = isWatched(row)
      const hidden = hideSpoilers && !watched
      return {
        id: v.id,
        title: hidden
          ? t('Épisode {n}', { n: v.episode ?? 0 })
          : v.title || v.name || t('Épisode'),
        thumbnail: hidden
          ? meta.background || meta.poster || ''
          : v.thumbnail || meta.background || meta.poster || '',
        fallbackThumbnail: meta.background || meta.poster || '',
        description: hidden ? '' : cleanDescription(v.overview || v.description || ''),
        season: v.season ?? 1,
        episode: v.episode ?? 0,
        watched,
        progress: viewingFraction(row),
        position: row?.position ?? 0,
        duration: row?.duration ?? 0,
        current: v.id === currentId,
      }
    }),
    nextVideoId: current && next ? next.id : '',
    currentVideoId: currentId,
    logo: meta.logo ?? '',
  }
}

// The complete catalogue is passed separately to the native gallery. The progress
// journal is re-emitted during playback and only needs the playing episode.
// Both native players report inferred and manual changes with their own numbering.
export function playbackMeta(meta: Meta, videoId: string): Meta {
  const { id, type, name, poster, category, shuffleEpisode, videos } = meta
  const playing = videos?.find(v => v.id === videoId)
  return {
    id, type, name, poster, category, shuffleEpisode,
    ...(meta.ageRating||meta.certification?{ageRating:meta.ageRating??meta.certification}:{}),
    seasonCount: meta.seasonCount ?? (videos
      ? new Set(videos.filter(v => (v.season ?? 1) > 0).map(v => v.season ?? 1)).size
      : undefined),
    videos: playing ? [{ id: playing.id, title: '', season: playing.season,
      episode: playing.episode, thumbnail: playing.thumbnail }] : undefined,
  }
}

export function playbackTitle(meta: Meta, id: string) {
  const video = meta.videos?.find((v) => v.id === id)
  if (meta.type === 'movie' || !video?.episode) return meta.name
  const multiple = new Set(meta.videos?.map((v) => v.season ?? 1).filter((s) => s > 0)).size > 1
  return (
    meta.name +
    ' - ' +
    t('Épisode {n}', { n: video.episode }) +
    (multiple ? ' (' + t('Saison {n}', { n: video.season ?? 1 }) + ')' : '')
  )
}

export function watchVideoId(meta: Meta, progress: Progress[], now = Date.now(), skip?:ReadonlySet<string>) {
  if (meta.type === 'movie' || (meta.type !== 'series' && meta.type !== 'anime' && !meta.videos?.length)) return meta.id
  const videos = [...(meta.videos ?? [])].sort(compareEpisodes)
  const saved = episodeProgressIndex(progress, meta.type)
  const groupIds = isGrouped(meta) ? new Set(videos.map(v => v.id)) : undefined
  const latest = progress.filter(p => (p.id === meta.id || groupIds?.has(p.videoId)) && p.type === meta.type &&
    p.videoId !== meta.id && (p.position > 0 || isWatched(p)),
  ).sort((a, b) => b.updatedAt - a.updatedAt)[0]
  if (latest) {
    if (!isWatched(latest)) return latest.videoId
    const index = videos.findIndex(v => v.id === latest.videoId)
    const following = index >= 0 ? videos.slice(index + 1) : videos.filter(v =>
      latest.season !== undefined && latest.episode !== undefined &&
      ((v.season ?? 1) > latest.season || ((v.season ?? 1) === latest.season && (v.episode ?? 0) > latest.episode)),
    )
    const next = following.find(v => isEpisodeAvailable(v, now) && !skip?.has(v.id) && !isWatched(saved.get(v.id)))
    if (next) return next.id
    return latest.videoId
  }
  if (!videos.length) return undefined
  return videos.find(v => isEpisodeAvailable(v, now) && !skip?.has(v.id) && !isWatched(saved.get(v.id)))?.id
}
