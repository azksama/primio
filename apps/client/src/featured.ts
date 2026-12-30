import { hiddenByProfile } from './taste'
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { canonicalGenre, distinctGenres } from './genres'
import { ratedTitles, type PersonalRating } from './profile-media'
import { catalog } from './addons'
import { catalogTargets } from './catalog-pager'
import { isAnime, isJapaneseAnimation } from './preferences'
import { collectionKey } from './library-key'
import type { Addon, Meta } from './types'

export const featuredDuration = 15_000

export function useFeaturedClock(count: number, active: boolean, onCycle?: () => void) {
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
        if (index + 1 >= count) onCycle?.()
        select((current) => (current + 1) % count)
      }
      paint(circle.current)
    }, 100)
    return () => clearInterval(timer)
  }, [running, count, paint, index, onCycle])
  const setIndex = (value: number) => {
    remaining.current = featuredDuration
    paint(circle.current)
    const size = Math.max(1, count)
    select(((value % size) + size) % size)
  }
  return { index, setIndex, paused, setPaused, clockRef: paint }
}

export function useFeaturedSwipe(index: number, count: number, select: (index: number) => void, openLeft?: () => void) {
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
      if (g?.id === e.pointerId && g.horizontal && Math.abs(e.clientX - g.x) >= 56) {
        if (openLeft && e.clientX > g.x) openLeft()
        else if (count > 1) select(index + (e.clientX < g.x ? 1 : -1))
      }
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

const categories = ['movie', 'series', 'anime']
const kind = (m: Meta) => (isAnime(m) ? 'anime' : m.type)
export function imdbScore(meta: Meta) {
  const value = Number(
    meta.imdbRating?.replace(',', '.') ??
      (meta.ratingSource?.toLowerCase() === 'imdb' ? meta.rating : undefined),
  )
  return value > 0 && value <= 10 ? value : 0
}

function premiere(m: Meta) {
  const date = Date.parse(m.released || '')
  return Number.isFinite(date)
    ? date
    : Date.parse(m.releaseInfo?.match(/\d{4}(?:-\d{2}-\d{2})?/)?.[0] ?? '') || 0
}

function candidates(
  items: Meta[],
  library: Meta[],
  ratings: PersonalRating[] = [],
  history: Meta[] = [],
) {
  const saved = new Set(library.map(collectionKey))
  const scores = new Map(ratedTitles(ratings).map((r) => [collectionKey(r.meta), r.score]))
  const known = new Map(items.map((m) => [collectionKey(m), m]))
  const genres = new Map<string, Map<string, number>>()
  const preferences = new Map(
    [...ratedTitles(ratings).map((r) => r.meta), ...history, ...library].map((m) => [
      collectionKey(m),
      m,
    ]),
  )
  for (const [id, meta] of preferences) {
    const source = meta.genres?.length ? meta : (known.get(id) ?? meta)
    const category = kind(source)
    const counts = genres.get(category) ?? new Map<string, number>()
    const score = scores.get(id) ?? 6
    if (score < 5) continue
    for (const g of distinctGenres(source.genres ?? []).map(canonicalGenre)) {
      if (category === 'anime' && g === 'Animation') continue
      counts.set(g, (counts.get(g) ?? 0) + (score >= 7 ? 3 : 1))
    }
    genres.set(category, counts)
  }
  const now = Date.now()
  const seen = new Set<string>()
  return items.flatMap((meta) => {
    const id = collectionKey(meta),
      category = kind(meta),
      date = premiere(meta)
    if (
      seen.has(id) ||
      date > now ||
      (scores.get(id) ?? 5) < 5 ||
      (category === 'anime' && !isJapaneseAnimation(meta))
    )
      return []
    seen.add(id)
    const weights = genres.get(category)
    const affinity = distinctGenres(meta.genres ?? []).reduce(
      (sum, g) => sum + (weights?.get(canonicalGenre(g)) ?? 0),
      0,
    )
    return [
      {
        meta,
        category,
        affinity,
        saved: saved.has(id),
        date,
        year: date ? new Date(date).getUTCFullYear() : 0,
        score: imdbScore(meta),
      },
    ]
  })
}

type Ranked = ReturnType<typeof candidates>[number]
const byTaste = (a: Ranked, b: Ranked) =>
  Number(a.saved) - Number(b.saved) || b.affinity - a.affinity || b.score - a.score
const pick = ({ meta, category }: Ranked) => ({ meta, category })

export function featuredSelection(items: Meta[], library: Meta[]) {
  const pool = candidates(items, library)
  return categories.flatMap((category) =>
    pool
      .filter((m) => m.category === category)
      .sort(byTaste)
      .slice(0, 1)
      .map(pick),
  )
}

export function bannerSelection(
  groups: Meta[][],
  automatic: Meta[],
  library: Meta[],
  dismissed: string[],
  continuing: Meta[] = [],
  ratings: PersonalRating[] = [],
  history: Meta[] = [],
  turn = 0,
) {
  const excluded = new Set(dismissed)
  const watching = new Set(continuing.map(collectionKey))
  const allowed = (m: Meta) => !hiddenByProfile(m,excluded) && !watching.has(collectionKey(m))
  const custom = groups.flat().filter(allowed)
  const pool = candidates([...custom, ...automatic.filter(allowed)], library, ratings, history)
  const pinned = new Set(custom.map(collectionKey))
  const sources = groups.map((group) => new Set(group.map(collectionKey)))
  const represented = new Set<number>()
  const byRecent = (a: Ranked, b: Ranked) =>
    b.year - a.year || b.score - a.score || b.date - a.date || byTaste(a, b)
  const used = new Set<string>()
  function choose(category: string, compare: typeof byTaste) {
    const list = pool.filter((x) => x.category === category && !used.has(collectionKey(x.meta)))
    const pinnedList = list.filter((x) => pinned.has(collectionKey(x.meta)))
    const source = sources.findIndex(
      (ids, i) => !represented.has(i) && pinnedList.some((x) => ids.has(collectionKey(x.meta))),
    )
    const eligible =
      source < 0 ? pinnedList : pinnedList.filter((x) => sources[source].has(collectionKey(x.meta)))
    // Keep source priority, then prefer actual backdrops over enlarged posters.
    const options = eligible.length ? eligible : list
    const illustrated = options.filter(x => !!x.meta.background && x.meta.background !== x.meta.poster)
    const ranked = (illustrated.length ? illustrated : options).sort(compare)
    // Rotate within a shortlist so a permanent IMDb leader cannot monopolize a slot.
    const best = ranked.length ? ranked[turn % Math.min(8, ranked.length)] : undefined
    if (source >= 0) represented.add(source)
    if (!best) return []
    used.add(collectionKey(best.meta))
    return [pick(best)]
  }
  const top = categories.flatMap((category) => choose(category, byRecent))
  const personal = categories.flatMap((category) => choose(category, byTaste))
  const result = [...top, ...personal]
  // Keep the user's custom banner in front, even with only one eligible category.
  if (pinned.size)
    result.sort(
      (a, b) =>
        Number(pinned.has(collectionKey(b.meta))) - Number(pinned.has(collectionKey(a.meta))),
    )
  // Fill remaining space only from explicitly selected catalogs.
  for (const entry of pool.filter((x) => pinned.has(collectionKey(x.meta))).sort(byTaste)) {
    if (result.length >= 6) break
    if (!used.has(collectionKey(entry.meta))) result.push(pick(entry))
  }
  return result
}

const noRatings: PersonalRating[] = []
export function useFeatured(
  addons: Addon[],
  movies: Meta[],
  library: Meta[],
  active: boolean,
  dismissed: string[] = [],
  continuing: Meta[] = [],
  banner: Meta[][] = [],
  anime: Meta[] = [],
  ratings: PersonalRating[] = noRatings,
  history: Meta[] = [],
) {
  const [series, setSeries] = useState<Meta[]>([])
  useEffect(() => {
    let cancelled = false
    setSeries([])
    const targets = catalogTargets(addons, 'series', 'all', '')
      .filter((t) => !t.anime)
      .slice(0, 2)
    void Promise.allSettled(
      targets.map((t) => catalog(t.addon, t.catalog.type, t.catalog.id, undefined, true)),
    ).then((results) => {
      if (!cancelled) setSeries(results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])))
    })
    return () => {
      cancelled = true
    }
  }, [addons])
  // 840 is divisible by every shortlist length from one to eight.
  const [turn, setTurn] = useState(() => Math.floor(Math.random() * 840))
  const nextTurn = useCallback(() => setTurn(n => n + 1), [])
  const watching = JSON.stringify(continuing.map(collectionKey))
  const items = useMemo(
    () =>
      bannerSelection(
        banner,
        [...movies, ...series, ...anime],
        library,
        dismissed,
        continuing,
        ratings,
        history,
        turn,
      ),
    [movies, series, anime, library, banner, watching, JSON.stringify(dismissed), ratings, history, turn],
  )
  const clock = useFeaturedClock(items.length, active, nextTurn)
  const index = clock.index % Math.max(1, items.length)
  return { current: items[index], items, ...clock, index }
}
