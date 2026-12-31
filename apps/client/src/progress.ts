import { withoutDeleted, type ProgressDeletion } from './progress-deletions'
import { failSavedSource } from './source-preferences'
import { compareEpisodes } from './episode-order'
import type { Meta, Progress, UserState } from './types'

export function episodeProgress(meta: Meta, videoId: string) {
  const video = meta.videos?.find((v) => v.id === videoId)
  return {
    episodeThumbnail: video?.thumbnail,
    episode: video?.episode,
    season: video?.season,
    seasonCount:
      meta.seasonCount ??
      (meta.videos
        ? new Set(meta.videos.filter((v) => (v.season ?? 1) > 0).map((v) => v.season ?? 1)).size
        : undefined),
  }
}

export const progressKey = (type: string, videoId: string) => JSON.stringify([type, videoId])
export const isWatched = (item?: Progress) =>
  !!item && (item.watched ?? (item.duration > 0 && item.position / item.duration >= 0.95))
export function findProgress(items: Progress[], type: string, videoId: string) {
  return items.find(item => item.type === type && item.videoId === videoId)
}
export function viewingFraction(item?: Pick<Progress, 'position' | 'duration' | 'watched' | 'resumePercent'>) {
  if (item?.watched === true) return 1
  if(item?.resumePercent)return item.resumePercent / 100
  if (!item || !Number.isFinite(item.duration) || item.duration <= 0 || !Number.isFinite(item.position)) return 0
  return Math.max(0, Math.min(1, item.position / item.duration))
}
export function resumePosition(items: Progress[], type: string, videoId: string) {
  const item = findProgress(items, type, videoId)
  return item && item.duration > 0 && item.position < item.duration * 0.95 ? item.position : 0
}
function recent(items: Progress[], deleted?: ProgressDeletion[]) {
  const live = deleted?.length ? withoutDeleted(items, deleted) : items
  return live.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 500)
}

export function recordProgress(
  items: Progress[],
  meta: Meta,
  videoId: string,
  position: number,
  duration: number,
  updatedAt = Date.now(),
  watched?: boolean,
  deleted?: ProgressDeletion[],
): Progress[] {
  if (
    !Number.isFinite(position) ||
    !Number.isFinite(duration) ||
    !Number.isFinite(updatedAt) ||
    position < 0 ||
    duration <= 0
  )
    return items
  const previous = findProgress(items, meta.type, videoId)
  if (previous && previous.updatedAt >= updatedAt) return items
  const item: Progress = {
    id: meta.id,
    type: meta.type,
    name: meta.name,
    poster: meta.poster,
    category: meta.category,
    ...Object.fromEntries(
      Object.entries({
        episodeThumbnail: previous?.episodeThumbnail,
        episode: previous?.episode,
        season: previous?.season,
        seasonCount: previous?.seasonCount,
        ...Object.fromEntries(
          Object.entries(episodeProgress(meta, videoId)).filter(([, value]) => value !== undefined),
        ),
      }).filter(([, value]) => value !== undefined),
    ),
    videoId,
    position: Math.min(position, duration),
    duration,
    updatedAt,
    watched: watched ?? (isWatched(previous) ||
      (position / duration >= 0.95 && (!previous || previous.duration <= 0 ||
        previous.position / previous.duration < 0.95))),
  }
  const older = items.filter(p => p.type !== meta.type || p.videoId !== videoId)
  // Infer earlier episodes once when this episode passes halfway. Later manual
  // "not watched" choices must survive subsequent progress polls.
  if (!meta.shuffleEpisode && meta.type !== 'movie' && watched === undefined && position / duration > 0.5 &&
      (!previous || previous.duration <= 0 || previous.position / previous.duration <= 0.5)) {
    const current = meta.videos?.find(v => v.id === videoId) ?? item
    if (current.episode !== undefined && (current.season ?? 1) > 0) {
      const known = new Map(older.filter(p => p.type === meta.type).map(p => [p.videoId, p]))
      const inferred = new Map<string, Progress>()
      for (const video of meta.videos ?? []) {
        if (video.id === videoId || inferred.has(video.id) || (video.season ?? 1) <= 0 ||
            video.episode === undefined || compareEpisodes(video, current) >= 0) continue
        const before = known.get(video.id)
        if (isWatched(before) || (before?.updatedAt ?? 0) >= updatedAt) continue
        inferred.set(video.id, {
          id: meta.id, type: meta.type, name: meta.name, poster: meta.poster,
          category: meta.category, episodeThumbnail: video.thumbnail, episode: video.episode,
          season: video.season, seasonCount: item.seasonCount, ...before,
          videoId: video.id, position: before?.position ?? 0, duration: before?.duration || 1,
          watched: true, updatedAt,
        })
      }
      // When one inference alone fills the history, keep the episodes
      // immediately before the current one regardless of provider order.
      const prior = [...inferred.values()]
      if (prior.length > 499) prior.sort((a, b) => compareEpisodes(b, a))
      return recent([
        item, ...prior,
        ...older.filter(p => p.type !== meta.type || !inferred.has(p.videoId)),
      ], deleted)
    }
  }
  return recent([item, ...older], deleted)
}
export interface NativeProgress {
  sourceFailed?: boolean
  watchedChanges?: { videoId: string; watched: boolean; updatedAt: number; season?: number; episode?: number; position?: number; duration?: number }[]
  requestedVideoId?: string
  actionId?: string
  autoPlay?: boolean
  context: {
    sleepSession?: {count?:number;until?:number;deadline?:number;shift?:number}
    trackPreferences?: {
      audio?: import('./types').TrackPreference
      subtitle?: import('./types').TrackPreference
    }
    accountId?: string
    profileId: string
    meta: Meta
    videoId: string
    sourceFingerprint?: string
    sessionId?: string
    castConnected?: string
    sourceError?: boolean
    stalled?: boolean
    depleting?: boolean
    chapterOutro?: number
  }
  position: number
  duration: number
  updatedAt: number
  closed?: boolean
}
export function mergeNativeProgress(state: UserState, event: NativeProgress): UserState {
  if (
    !event ||
    !Number.isFinite(event.position) ||
    !Number.isFinite(event.duration) ||
    event.position < 0 ||
    event.duration < 0
  )
    return state
  const c = event.context
  if (!c?.profileId || !c.meta?.id || !c.meta.type || !c.meta.name || !c.videoId) return state
  const profile = state.profiles.find((p) => p.id === c.profileId)
  if (
    !profile ||
    !Number.isFinite(event.updatedAt) ||
    (profile.lastPlaybackAt ?? 0) >= event.updatedAt
  )
    return state
  if (event.sourceFailed) {
    const update = (settings: import('./types').Settings) =>
      failSavedSource(settings, c.meta, c.videoId, c.sourceFingerprint, event.updatedAt)
    state = {
      ...state,
      settings: c.profileId === state.activeProfileId ? update(state.settings) : state.settings,
      profiles: state.profiles.map(p => p.id === c.profileId ? { ...p, settings: update(p.settings) } : p),
    }
  }
  let manual: boolean | undefined
  if (Array.isArray(event.watchedChanges) && event.watchedChanges.length) {
    // Older players could resend an entire, unordered journal. Do not let a
    // stale, duplicated or deleted entry take a slot from a live title.
    const active = c.profileId === state.activeProfileId
    const items = active ? state.progress : profile.progress
    const deleted = active ? state.deletedProgress : profile.deletedProgress
    const known = new Map(items.filter(p => p.type === c.meta.type).map(p => [p.videoId, p]))
    const updates = new Map<string, Progress>()
    const removed = deleted?.find(p => p.type === c.meta.type && p.videoId === c.videoId)
    let markedAt = -1
    for (const change of event.watchedChanges) {
      if (!change || typeof change.videoId !== 'string' || !change.videoId ||
          typeof change.watched !== 'boolean' || !Number.isFinite(change.updatedAt) ||
          change.updatedAt < 0 || change.updatedAt > event.updatedAt) continue
      if (change.videoId === c.videoId && event.duration > 0) {
        // A manual mark does not replace the live playhead. Only a later
        // crossing of 95% supersedes an explicit "unwatched" for this title.
        if (change.updatedAt >= markedAt && change.updatedAt > (removed?.updatedAt ?? -1)) {
          markedAt = change.updatedAt
          manual = change.watched || (Number.isFinite(change.position) && (change.duration ?? 0) > 0 &&
            change.position! / change.duration! < 0.95 && event.position / event.duration >= 0.95)
        }
        continue
      }
      const previous = known.get(change.videoId)
      if ((previous?.updatedAt ?? -1) >= change.updatedAt ||
          (updates.get(change.videoId)?.updatedAt ?? -1) > change.updatedAt) continue
      updates.delete(change.videoId)
      updates.set(change.videoId, {
        id: c.meta.id, type: c.meta.type, name: c.meta.name, poster: c.meta.poster,
        category: c.meta.category, videoId: change.videoId, watched: change.watched,
        updatedAt: change.updatedAt, season: change.season ?? previous?.season,
        episode: change.episode ?? previous?.episode, episodeThumbnail: previous?.episodeThumbnail,
        seasonCount: c.meta.seasonCount ?? previous?.seasonCount,
        position: previous?.position ?? 0, duration: previous?.duration || 1,
      })
    }
    const progress = recent([
      ...[...updates.values()].reverse(),
      ...items.filter(p => p.type !== c.meta.type || !updates.has(p.videoId)),
    ], deleted)
    state = {
      ...state,
      progress: active ? progress : state.progress,
      profiles: state.profiles.map(p => p.id === c.profileId ? { ...p, progress } : p),
    }
  }
  if (c.trackPreferences) {
    const prefs = Object.fromEntries(
      Object.entries(c.trackPreferences).filter(([key])=>key==='audio'||key==='subtitle').map(([key, p]) => [
        key,
        { ...p, language: p?.language ?? '', title: p?.title ?? '' },
      ]),
    ) as NonNullable<typeof c.trackPreferences>
    const valid = [prefs.audio, prefs.subtitle]
      .filter(Boolean)
      .every(
        (p) =>
          p &&
          typeof p.language === 'string' &&
          p.language.length <= 20 &&
          typeof p.title === 'string' &&
          p.title.length <= 200 &&
          typeof p.forced === 'boolean',
      )
    if (valid && (prefs.audio||prefs.subtitle)) {
      const match=(row:{contentId:string;contentType?:string})=>row.contentId===c.meta.id&&(!row.contentType||row.contentType===c.meta.type)
      const update = (settings: import('./types').Settings) => ({
        ...settings,
        trackPreferences: [
          ...(settings.trackPreferences ?? []).filter(p=>!match(p)),
          { ...settings.trackPreferences?.find(match),contentId:c.meta.id,contentType:c.meta.type,...prefs },
        ].slice(-100),
      })
      state = {
        ...state,
        settings: c.profileId === state.activeProfileId ? update(state.settings) : state.settings,
        profiles: state.profiles.map((p) =>
          p.id === c.profileId ? { ...p, settings: update(p.settings) } : p,
        ),
      }
    }
  }
  const profiles = state.profiles.map((p) =>
    p.id === c.profileId ? { ...p, lastPlaybackAt: event.updatedAt } : p,
  )
  if (c.profileId === state.activeProfileId) {
    const progress = recordProgress(
      state.progress,
      c.meta,
      c.videoId,
      event.position,
      event.duration,
      event.updatedAt,
      manual,
      state.deletedProgress,
    )
    return { ...state, profiles, progress }
  }
  return {
    ...state,
    profiles: profiles.map((p) =>
      p.id === c.profileId
        ? {
            ...p,
            progress: recordProgress(
              p.progress,
              c.meta,
              c.videoId,
              event.position,
              event.duration,
              event.updatedAt,
              manual,
              p.deletedProgress,
            ),
          }
        : p,
    ),
  }
}
