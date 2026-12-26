import { useCallback, useEffect, useMemo, useState } from 'react'
import { inspectAddon } from './addons'
import type { Addon, UserState } from './types'

export function useInstalledAddons(installed: UserState['addons'], ready: boolean, online: boolean) {
  // Sync can replace the array with an identical one. Only probe changed configurations.
  const key = JSON.stringify(installed.map(a => [a.url, a.enabled]))
  const [manifests, setManifests] = useState<Map<string, Addon>>(new Map())
  const [failed, setFailed] = useState<string[]>([])
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const addons = useMemo(() => installed.flatMap(({ url, enabled }) => {
    const addon = manifests.get(url)
    return addon ? [{ ...addon, enabled }] : []
  }), [key, manifests])

  useEffect(() => {
    if (!ready) return
    let cancelled = false
    let timer: number | undefined
    const enabled = installed.filter(a => a.enabled)
    setFailed([])
    setLoading(online && enabled.length > 0)
    // Keep known manifests in memory on a transient failure, never across removal.
    setManifests(previous => {
      const retained = new Map([...previous].filter(([url]) => installed.some(a => a.url === url)))
      return retained.size === previous.size ? previous : retained
    })
    // Let search and details use the first manifest immediately. Coalesce the
    // rest so a large installation doesn't repeatedly restart every shelf.
    const pending = new Map<string, Addon>()
    let flushTimer: number | undefined
    let first = true
    function flush() {
      window.clearTimeout(flushTimer)
      flushTimer = undefined
      if (cancelled || !pending.size) return
      const updates = [...pending]
      pending.clear()
      setManifests(previous => {
        const changed = updates.filter(([url, a]) =>
          JSON.stringify(previous.get(url)?.manifest) !== JSON.stringify(a.manifest))
        return changed.length ? new Map([...previous, ...changed]) : previous
      })
    }
    async function probe(urls: string[], retry: boolean) {
      const results = await Promise.allSettled(urls.map(async url => {
        const addon = await inspectAddon(url)
        if (cancelled) return
        pending.set(url, addon)
        if (first) { first = false; flush() }
        else flushTimer ??= window.setTimeout(flush, 120)
      }))
      if (cancelled) return
      flush()
      const missing = urls.filter((_, index) => results[index].status === 'rejected')
      // Healthy sources are usable immediately. Retry only failed reads.
      if (retry && missing.length) {
        timer = window.setTimeout(() => void probe(missing, false), 1200)
      } else setFailed(missing)
      if (!retry || missing.length < urls.length) setLoading(false)
    }
    if (online && enabled.length) void probe(enabled.map(a => a.url), true)
    return () => { cancelled = true; window.clearTimeout(timer); window.clearTimeout(flushTimer) }
  }, [key, ready, online, attempt])

  // Reuse a successful manual/periodic health check without another network request.
  const recovered = useCallback((available: Addon[]) => {
    setManifests(previous => {
      const updated = available.filter(({ url, manifest }) =>
        JSON.stringify(previous.get(url)?.manifest) !== JSON.stringify(manifest))
      if (!updated.length) return previous
      const next = new Map(previous)
      for (const addon of updated) next.set(addon.url, addon)
      return next
    })
  }, [])
  const unavailable = online ? failed.filter(url =>
    !manifests.has(url) && installed.some(a => a.enabled && a.url === url),
  ) : []
  return {
    addons, loading, recovered, unavailable,
    retry: () => setAttempt(value => value + 1),
    dismiss: () => setFailed([]),
  }
}
