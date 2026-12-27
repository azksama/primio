import { invoke, isTauri } from '@tauri-apps/api/core'
import { useEffect, useMemo, useRef, useState } from 'react'
import { changeLocal, loadLocal } from './local-scope'
import { sourceInfo } from './sources'
import type { Stream } from './types'

export type Outcome = 'ok' | 'stall' | 'error'
type Sample = { key: string; at: number; outcome: Outcome }
export type Probe = { status: 'ready' | 'slow' | 'failed' | 'unknown'; ms: number }
export type SourceStatus = { percent?: number; failed: boolean; probe?: Probe }
const ttl = 45 * 86400000
// Only origins and the technical rendition. No signed URLs, paths, query strings,
// authorization headers, display titles or media identifiers reach this journal.
export function healthKey(s: Stream) {
  if (!s.url) return ''
  try {
    const origin = new URL(s.url)
    const provider = s.addonKey?.startsWith('https://') ? new URL(s.addonKey).hostname : ''
    if (!['http:', 'https:'].includes(origin.protocol)) return ''
    const info = sourceInfo(s)
    return JSON.stringify([provider, origin.hostname, info.quality, info.format])
  } catch {
    return ''
  }
}
export function measurable(s: Stream) {
  if (!s.url || s.url.length > 2048 || s.behaviorHints?.proxyHeaders?.request || s.infoHash)
    return false
  try {
    const url = new URL(s.url)
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.search &&
      !url.hash &&
      /\.(?:mp4|webm|mov|mkv|m4v|avi)$/i.test(url.pathname)
    )
  } catch {
    return false
  }
}
export function reliability(events: Sample[], now = Date.now()) {
  const data = new Map<string, { sum: number; weight: number; count: number }>()
  for (const sample of events) {
    if (sample.at < now - ttl || sample.at > now || !sample.key) continue
    const weight = Math.pow(2, -(now - sample.at) / (14 * 86400000))
    const row = data.get(sample.key) ?? { sum: 0, weight: 0, count: 0 }
    row.count++
    row.sum += weight * (sample.outcome === 'ok' ? 1 : sample.outcome === 'stall' ? 0.45 : 0)
    row.weight += weight
    data.set(sample.key, row)
  }
  return (key: string, probe?: Probe): SourceStatus => {
    const row = data.get(key)
    const percent =
      row && row.count >= 2 && row.weight > 0.5
        ? Math.round(((row.sum + 0.75) / (row.weight + 1)) * 100)
        : undefined
    return {
      percent,
      probe,
      failed: probe?.status === 'failed' || (percent !== undefined && percent < 44),
    }
  }
}
export function rankHealth(items: Stream[], score: (item: Stream) => SourceStatus) {
  return items
    .map((item, index) => {
      const health = score(item)
      const rating = health.failed
        ? -100
        : health.probe?.status === 'slow'
          ? -30
          : health.percent === undefined
            ? 0
            : health.percent - 75
      return { item, rating, index }
    })
    .sort((a, b) => b.rating - a.rating || a.index - b.index)
    .map((s) => s.item)
}
export function useSourceHealth(scope: string, items: Stream[], enabled: boolean, ready: boolean) {
  const [book, setBook] = useState<{ scope: string; entries: Sample[] }>()
  const status = useRef(new WeakMap<Stream, Probe>())
  const probing = useRef(new WeakMap<Stream, Promise<Probe | undefined>>())
  const [, redraw] = useState(0)
  const current = useRef(scope)
  useEffect(() => {
    if (!ready) return
    current.current = scope
    let live = true
    status.current = new WeakMap()
    probing.current = new WeakMap()
    void loadLocal<Sample[]>('sourceHealth', scope)
      .then((value) => {
        if (live) setBook({ scope, entries: Array.isArray(value) ? value : [] })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [scope, ready])
  const score = useMemo(() => reliability(scope === book?.scope ? book.entries : []), [book, scope])
  function inspect(item: Stream) {
    return score(healthKey(item), status.current.get(item))
  }
  function probe(item: Stream) {
    const hits = status.current,
      flight = probing.current
    if (hits.has(item)) return Promise.resolve(hits.get(item))
    const ongoing = flight.get(item)
    if (ongoing) return ongoing
    const read = invoke<Probe>('probe_stream', { url: item.url })
      .then((data) => {
        if (!data?.status || hits !== status.current) return
        hits.set(item, data)
        redraw((n) => n + 1)
        return data
      })
      .catch(() => undefined)
      .finally(() => flight.delete(item))
    flight.set(item, read)
    return read
  }
  async function mayAutoplay(item: Stream) {
    if (inspect(item).failed) return false
    if (!measurable(item) || !isTauri() || !navigator.onLine) return true
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      const data = await Promise.race([
        probe(item),
        new Promise<Probe>((resolve) => {
          timeout = setTimeout(() => resolve({ status: 'slow', ms: 1100 }), 1100)
        }),
      ])
      // A refused HEAD is inconclusive. Failed/slow sources stay available manually.
      return scope === current.current && data?.status !== 'failed' && data?.status !== 'slow'
    } finally {
      clearTimeout(timeout)
    }
  }
  async function record(item: Stream, outcome: Outcome) {
    const key = healthKey(item)
    if (!key) return
    const at = Date.now()
    let fresh: Sample[] = []
    await changeLocal<Sample[]>(
      'sourceHealth',
      scope,
      (old) =>
        (fresh = [{ key, outcome, at }, ...(old ?? []).filter((s) => s.at >= at - ttl)].slice(
          0,
          320,
        )),
    )
    if (scope === current.current) setBook({ scope, entries: fresh })
  }
  useEffect(() => {
    if (!enabled || !items.length || !isTauri() || !navigator.onLine) return
    const pending = items.filter(measurable).slice(0, 4)
    if (!pending.length) return
    let active = true
    async function worker() {
      while (active && pending.length) {
        const stream = pending.shift()!
        if (status.current.has(stream)) continue
        await probe(stream)
      }
    }
    const timer = setTimeout(() => {
      void worker()
      void worker()
    }, 220)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [scope, enabled, items])
  return { inspect, record, mayAutoplay, rank: (list: Stream[]) => rankHealth(list, inspect) }
}
