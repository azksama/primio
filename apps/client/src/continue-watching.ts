import { useEffect, useMemo, useRef, useState } from 'react'
import { resolveNumbering } from './screen-credits'
import { metadata } from './addons'
import { expandSeasons } from './anime-seasons'
import { compareEpisodes, isEpisodeAvailable } from './episode-order'
import { episodeProgress, findProgress, isWatched } from './progress'
import type { Addon, Meta, Progress } from './types'

export interface ContinueItem extends Progress {
  meta?: Meta
  nextEpisode?: boolean
}

export function continueWatching(progress: Progress[], metas: Meta[], now = Date.now()): ContinueItem[] {
  const groups = new Map<string, Progress[]>()
  for (const item of [...progress].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (item.position <= 0 && !item.resumePercent && !isWatched(item)) continue
    const key = JSON.stringify([item.type, item.id])
    const list=groups.get(key)
    if(list)list.push(item)
    else groups.set(key,[item])
  }
  return [...groups.values()].flatMap(items => {
    const latest = items[0]
    const meta = metas.find(m => m.id === latest.id && m.type === latest.type)
    if (!isWatched(latest)) {
      const current = meta && latest.episode === undefined
        ? meta.videos?.find(video => video.id === latest.videoId)
        : undefined
      return [{ ...latest, meta, ...(current ? {
        episode: current.episode, season: latest.season ?? current.season,
      } : {}) }]
    }
    if (latest.type === 'movie' || !meta || !meta.videos?.length) return []
    const videos = meta.videos
    const position = (item: Progress): { season?: number; episode?: number } | undefined => {
      const video = videos.find(v => v.id === item.videoId)
      if (video?.episode !== undefined) return video
      if (item.episode !== undefined) return item
      const match = /:(\d+):(\d+)$/.exec(item.videoId)
      return match ? { season: Number(match[1]), episode: Number(match[2]) } : undefined
    }
    const current = position(latest)
    if (current?.episode === undefined) return []
    let highest = current
    for (const item of items) {
      if (!isWatched(item)) continue
      const candidate = position(item)
      if (candidate?.episode !== undefined && compareEpisodes(candidate, highest) > 0)
        highest = candidate
    }
    const next = [...videos].sort(compareEpisodes).find(v =>
      compareEpisodes(v, highest) > 0 && isEpisodeAvailable(v, now) &&
      !isWatched(findProgress(progress, meta.type, v.id)),
    )
    if (!next) return []
    const saved = findProgress(progress, meta.type, next.id)
    return [{
      ...latest, ...episodeProgress(meta, next.id), ...saved,
      videoId: next.id, watched: false, position: saved?.position ?? 0, duration: saved?.duration ?? 0,
      updatedAt: latest.updatedAt, meta, nextEpisode: !saved?.position,
    }]
  }).sort((a, b) => b.updatedAt - a.updatedAt)
}

export function useContinueWatching(
  progress: Progress[],
  addons: Addon[],
  scope: string,
  ready: boolean,
  account?: string,
  knownMetas: Meta[] = [],
) {
  const [catalog, setCatalog] = useState<{ key: string; metas: Meta[] }>({ key: '', metas: [] })
  const [now, setNow] = useState(Date.now())
  const known = useRef(knownMetas)
  known.current = knownMetas
  const titles = useMemo(() => [...new Map(progress.filter(p => p.type !== 'movie' && (p.position > 0 || p.resumePercent || isWatched(p)))
    .map(p => [JSON.stringify([p.type, p.id]), p])).values()], [progress])
  const signature = JSON.stringify([scope, titles.map(p => [p.type, p.id]).sort(), addons.map(a => [a.url, a.enabled])])
  // Recheck while open, on return to the app, and after restart. A future episode
  // is derived from metadata, never written as fabricated playback progress.
  useEffect(() => {
    const update = () => setNow(Date.now())
    const timer = setInterval(update, 60000)
    window.addEventListener('focus', update)
    window.addEventListener('online', update)
    return () => { clearInterval(timer); window.removeEventListener('focus', update); window.removeEventListener('online', update) }
  }, [])
  const refresh = Math.floor(now / 300000)
  useEffect(() => {
    if (!ready) return
    let active = true
    const queue = [...titles], metas: Meta[] = []
    const work = async () => {
      while (active && queue.length) {
        const title = queue.shift()!
        try {
          let meta = await metadata(addons, title)
          const expanded = await expandSeasons(addons, title, meta, known.current, () => active)
          if (!active) return
          if (expanded) meta = expanded
          if(account&&active)meta=await resolveNumbering(meta,account,()=>active)
          if (!active) return
          metas.push(meta)
          setCatalog(previous => ({ key: signature, metas: previous.key === signature
            ? [...previous.metas.filter(m => m.id !== meta.id || m.type !== meta.type), meta]
            : [...metas] }))
        } catch { /* Preserve resumable history when a provider is offline. */ }
      }
    }
    void Promise.all(Array.from({ length: Math.min(3, queue.length) }, work))
    return () => { active = false }
  }, [signature, ready, refresh])
  return useMemo(() => {
    const fetched = catalog.key === signature ? catalog.metas : []
    const merged = new Map<string, Meta>()
    for (const meta of knownMetas) merged.set(JSON.stringify([meta.type, meta.id]), meta)
    for (const meta of fetched) merged.set(JSON.stringify([meta.type, meta.id]), meta)
    return continueWatching(progress, [...merged.values()], now)
  }, [catalog, signature, knownMetas, progress, now])
}
