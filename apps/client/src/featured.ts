import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { catalog } from './addons'
import { catalogTargets } from './catalog-pager'
import { isAnime, isJapaneseAnimation } from './preferences'
import { collectionKey } from './library-key'
import type { Addon, Meta } from './types'

export const featuredDuration = 15_000

export function useFeaturedClock(count: number, active: boolean) {
  const [index, select] = useState(0)
  // Only the SVG needs the 100 ms ticks. Keep the remaining time across pauses
  // and restore it if the indicator mounts again while the page is inactive.
  const remaining = useRef(featuredDuration)
  const circle = useRef<SVGCircleElement | null>(null)
  const paint = useCallback((node: SVGCircleElement | null) => {
    circle.current = node
    if (node) node.style.strokeDashoffset = String(1 - remaining.current / featuredDuration)
  }, [])
  const [paused, setPaused] = useState(false)
  const [visible, setVisible] = useState(() => !document.hidden)
  const running = active && visible && !paused && count > 1
  useEffect(() => {
    const visibility = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', visibility)
    return () => document.removeEventListener('visibilitychange', visibility)
  }, [])
  useEffect(() => {
    if (!running) return
    let previous = performance.now()
    const timer = setInterval(() => {
      const now = performance.now(),
        elapsed = now - previous
      previous = now
      remaining.current -= elapsed
      if (remaining.current <= 0) {
        remaining.current = featuredDuration
        select((current) => (current + 1) % count)
      }
      paint(circle.current)
    }, 100)
    return () => clearInterval(timer)
  }, [running, count, paint])
  const setIndex = (value: number) => {
    remaining.current = featuredDuration
    paint(circle.current)
    const size = Math.max(1, count)
    select(((value % size) + size) % size)
  }
  return { index, setIndex, paused, setPaused, clockRef: paint }
}

export function useFeaturedSwipe(index: number, count: number, select: (index: number) => void) {
  const gesture = useRef<{ id: number; x: number; y: number; horizontal: boolean } | null>(null)
  const cancel = () => {
    gesture.current = null
  }
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (!e.isPrimary || gesture.current || e.button !== 0) {
        cancel()
        return
      }
      if ((e.target as Element).closest('button,a,input')) return
      gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, horizontal: false }
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const g = gesture.current
      if (!g || g.id !== e.pointerId) return
      const dx = e.clientX - g.x,
        dy = e.clientY - g.y
      if (!g.horizontal && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
        cancel()
        return
      }
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        g.horizontal = true
        e.currentTarget.setPointerCapture(e.pointerId)
      }
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const g = gesture.current
      cancel()
      if (g?.id === e.pointerId && g.horizontal && Math.abs(e.clientX - g.x) >= 56 && count > 1)
        select(index + (e.clientX < g.x ? 1 : -1))
      if (e.currentTarget.hasPointerCapture(e.pointerId))
        e.currentTarget.releasePointerCapture(e.pointerId)
    },
    onPointerCancel: cancel,
    onLostPointerCapture: (e: PointerEvent<HTMLElement>) => {
      // Transferring implicit capture from a title to the hero also bubbles this event.
      if (e.target === e.currentTarget && gesture.current?.id === e.pointerId) cancel()
    },
  }
}

function rankTitles(library: Meta[]) {
  const saved = new Set(library.map(collectionKey))
  const genres = new Map<string, Set<string>>()
  for (const meta of library) {
    const category = isAnime(meta) ? 'anime' : meta.type
    const favorite = genres.get(category) ?? new Set<string>()
    for (const genre of meta.genres ?? []) favorite.add(genre)
    genres.set(category, favorite)
  }
  return (meta: Meta) => {
    const category = isAnime(meta) ? 'anime' : meta.type
    if (category === 'anime' && !isJapaneseAnimation(meta)) return
    const favorite = genres.get(category)
    let score = saved.has(collectionKey(meta)) ? -100 : 0
    for (const genre of meta.genres ?? []) if (favorite?.has(genre)) score++
    return { meta, category, score }
  }
}

export function featuredSelection(items: Meta[], library: Meta[]) {
  const best = new Map<string, { meta: Meta; score: number }>()
  const rank = rankTitles(library)
  for (const meta of items) {
    const item = rank(meta)
    if (item && item.score > (best.get(item.category)?.score ?? -Infinity))
      best.set(item.category, item)
  }
  return ['movie', 'series', 'anime'].flatMap((category) => {
    const meta = best.get(category)?.meta
    return meta ? [{ category, meta }] : []
  })
}

// The presence of catalog results doesn't mean any of them can be featured.
// Give each selected shelf a turn, even when several share the same type.
export function bannerSelection(
  groups: Meta[][],
  automatic: Meta[],
  library: Meta[],
  dismissed: string[],
  resume?: Meta,
) {
  const excluded = new Set(dismissed)
  const allowed = (m: Meta) => !excluded.has(m.type + ':' + m.id)
  if (groups.length) {
    const rank = rankTitles(library)
    const queues = groups.map((group) =>
      group
        .filter(allowed)
        .map(rank)
        .filter((item) => item !== undefined)
        .sort((a, b) => b.score - a.score),
    )
    const seen = new Set<string>()
    const chosen: { category: string; meta: Meta }[] = []
    const limit = Math.max(4, groups.length)
    let previous = -1
    while (chosen.length < limit && previous !== chosen.length) {
      previous = chosen.length
      for (const queue of queues) {
        while (queue.length) {
          const { meta, category } = queue.shift()!
          const key = collectionKey(meta)
          if (seen.has(key)) continue
          seen.add(key)
          chosen.push({ meta, category: category === 'continue' ? 'other' : category })
          break
        }
        if (chosen.length === limit) break
      }
    }
    if (chosen.length) return chosen
  }
  const defaults = featuredSelection(automatic.filter(allowed), library)
  return resume && allowed(resume)
    ? [
        { category: 'continue', meta: resume },
        ...defaults.filter((entry) => collectionKey(entry.meta) !== collectionKey(resume)),
      ]
    : defaults
}

export function useFeatured(
  addons: Addon[],
  movies: Meta[],
  library: Meta[],
  active: boolean,
  dismissed: string[] = [],
  resume?: Meta,
  banner: Meta[][] = [],
) {
  const [others, setOthers] = useState<Meta[]>([])
  useEffect(() => {
    let cancelled = false
    const targets = [
      ...catalogTargets(addons, 'series', 'all', '').slice(0, 2),
      ...catalogTargets(addons, 'series', 'all', '', true).slice(0, 2),
    ]
    void Promise.allSettled(
      targets.map(async (target) => {
        const items = await catalog(target.addon, target.catalog.type, target.catalog.id)
        return target.anime ? items.map((m) => ({ ...m, category: 'anime' as const })) : items
      }),
    ).then((results) => {
      if (!cancelled && results.some((r) => r.status === 'fulfilled'))
        setOthers(results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])))
    })
    return () => {
      cancelled = true
    }
  }, [addons])
  const items = useMemo(
    () => bannerSelection(banner, [...movies, ...others], library, dismissed, resume),
    [movies, others, library, banner, resume, JSON.stringify(dismissed)],
  )
  const clock = useFeaturedClock(items.length, active)
  const index = clock.index % Math.max(1, items.length)
  const pageStart = Math.floor(index / 4) * 4
  return { current: items[index], items, ...clock, index, pageStart }
}
