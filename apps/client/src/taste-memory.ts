import { useEffect, useRef } from 'react'
import { changeLocal, loadLocal } from './local-scope'
import { collectionKey } from './library-key'
import type { Meta } from './types'
export type Signal = {
  key: string
  at: number
  impressions?: number
  skippedUntil?: number
  finished?: number
  video?: string
  repeat?: number
  abandoned?: boolean
  hour?: number
  weekend?: boolean
}
export type TasteContext = { signals?: Signal[]; minutes?: number; now?: number }
type Change = (last: Signal) => Partial<Signal>
function apply(signals: Signal[] | undefined, key: string, change: Change): Signal[] {
  const valid = Array.isArray(signals) ? signals : []
  const at = Date.now(),
    last = valid.find((x) => x.key === key) ?? { key, at }
  return [
    { ...last, ...change(last), at },
    ...valid.filter((x) => x.key !== key && at - x.at < 366 * 86400000),
  ].slice(0, 320)
}
export function rememberViewing(
  scope: string,
  meta: Meta,
  videoId: string,
  position: number,
  duration: number,
) {
  if (!(duration > 0) || position < 30) return
  const completed = position / duration >= 0.9,
    now = new Date()
  void changeLocal<Signal[]>('tasteMemory', scope, (rows) =>
    apply(rows, collectionKey(meta), (prev) => ({
      hour: now.getHours(),
      weekend: [0, 6].includes(now.getDay()),
      abandoned: position / duration < 0.22,
      video: completed ? videoId : prev.video,
      finished: (prev.finished ?? 0) + Number(completed),
      repeat: (prev.repeat ?? 0) + Number(completed && prev.video === videoId),
    })),
  ).catch(() => {})
}
export function readTaste(scope: string) {
  return loadLocal<Signal[]>('tasteMemory', scope)
    .then((rows) => (Array.isArray(rows) ? rows : []))
    .catch(() => [])
}
export function later(scope: string, key: string, delay: number) {
  return changeLocal<Signal[]>('tasteMemory', scope, (rows) =>
    apply(rows, key, () => ({ skippedUntil: delay ? Date.now() + delay : 0 })),
  )
}
// Observe genuine dwell, not renders. Batch visible items into one native write.
// Freeze weights for this visit to keep the cards stationary beneath the pointer.
export function useExposure(scope: string, signature: string) {
  const root = useRef<HTMLDivElement>(null)
  const seen = useRef(new Set<string>())
  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === 'undefined') return
    const visible = new Map<Element, number>()
    let timer: number | undefined
    const flush = () => {
      timer = undefined
      const keys: string[] = []
      for (const [element, since] of visible) {
        const key = element.getAttribute('data-taste-key')
        if (!document.hidden && key && !seen.current.has(key) && Date.now() - since >= 1400) {
          keys.push(key)
          seen.current.add(key)
        }
      }
      if (keys.length)
        void changeLocal<Signal[]>('tasteMemory', scope, (rows) =>
          keys.reduce(
            (list, key) =>
              apply(list, key, (last) => ({
                impressions: Math.min(16, (last.impressions ?? 0) + 1),
              })),
            rows ?? [],
          ),
        ).catch(() => {})
      if (
        [...visible.keys()].some(
          (n) => !seen.current.has(n.getAttribute('data-taste-key') ?? ''),
        ) &&
        !document.hidden
      )
        timer = window.setTimeout(flush, 1500)
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.intersectionRatio >= 0.65) visible.set(entry.target, Date.now())
          else visible.delete(entry.target)
        }
        if (!timer) timer = window.setTimeout(flush, 1500)
      },
      { threshold: 0.65 },
    )
    const update = () => {
      clearTimeout(timer)
      timer = undefined
      visible.forEach((_, n) => visible.set(n, Date.now()))
      if (!document.hidden) timer = window.setTimeout(flush, 1500)
    }
    document.addEventListener('visibilitychange', update)
    root.current.querySelectorAll('[data-taste-key]').forEach((n) => observer.observe(n))
    return () => {
      observer.disconnect()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [scope, signature])
  return root
}
