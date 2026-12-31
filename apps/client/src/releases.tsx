import { useEffect, useMemo, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { version } from '../package.json'
import { metadata } from './addons'
import { readSecure, writeSecure, api } from './platform'
import { isWatched, findProgress } from './progress'
import type { Addon, Meta, UserState, Progress } from './types'
export interface ReleaseEntry {
  id: string
  meta: Meta
  videoId: string
  title: string
  at: number
  season: number
  episode: number
  unconfirmed?: boolean
}
function collectEntries(unique: Map<string, ReleaseEntry>, meta: Meta) {
  for (const video of meta.videos ?? []) {
    const at = Date.parse(video.released ?? '')
    if (!Number.isFinite(at)) continue
    const id = meta.type + ':' + meta.id + ':' + video.id
    unique.set(id, {
      id, meta, videoId: video.id, title: video.title || video.name || '', at,
      season: video.season ?? 1, episode: video.episode ?? 0,
      unconfirmed: video.releaseUnconfirmed,
    })
  }
}
function chronological(unique: Map<string, ReleaseEntry>) {
  return [...unique.values()].sort((a, b) => a.at - b.at)
}
export function releaseEntries(metas: Meta[]): ReleaseEntry[] {
  const unique = new Map<string, ReleaseEntry>()
  for (const meta of metas) collectEntries(unique, meta)
  return chronological(unique)
}
export function releasesByDay(entries: ReleaseEntry[], year: number, month: number) {
  const days = new Date(year, month + 1, 0).getDate()
  const groups = Array.from({ length: days + 1 }, (): ReleaseEntry[] => [])
  for (const entry of entries) {
    const date = new Date(entry.at)
    if (date.getFullYear() === year && date.getMonth() === month) groups[date.getDate()].push(entry)
  }
  return groups
}
export function titleWatched(meta: Meta, progress: Progress[], metas: Meta[]) {
  if (isWatched(findProgress(progress, meta.type, meta.id))) return true
  if (meta.type === 'movie') return false
  const full = metas.find((m) => m.id === meta.id && m.type === meta.type)
  const released =
    full?.videos?.filter(
      (v) => (v.season ?? 1) > 0 && (!v.released || Date.parse(v.released) <= Date.now()),
    ) ?? []
  return (
    released.length > 0 && released.every((v) => isWatched(findProgress(progress, meta.type, v.id)))
  )
}
export function newerVersion(candidate: string, current: string) {
  const a = candidate.split('.').map(Number),
    b = current.split('.').map(Number)
  if (a.length !== 3 || a.some((n) => !Number.isInteger(n) || n < 0)) return false
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i]
  }
  return false
}
// One library in the current account, profile, language and provider context.
// Replacing the map also detaches workers that are still awaiting a provider.
const releaseCacheLimit = 2000
let cache = new Map<string, { time: number; meta: Meta }>()
export function clearReleaseCache() {
  cache = new Map()
}
interface InboxRecord {
  since: number
  read: string[]
}
export function useReleases(state: UserState, addons: Addon[], ready: boolean, account: string) {
  const [{metas, entries}, setCalendar] = useState<{metas:Meta[]; entries:ReleaseEntry[]}>({metas:[],entries:[]}),
    [loading, setLoading] = useState(false),
    [refresh, setRefresh] = useState(0),
    [now, setNow] = useState(Date.now())
  const [inbox, setInbox] = useState<InboxRecord>({ since: Date.now(), read: [] }),
    [inboxScope, setInboxScope] = useState('')
  const [catalogLoadedKey, setCatalogLoadedKey] = useState('')
  const [update, setUpdate] = useState<{ version: string; url: string } | null>(null),
    [failed, setFailed] = useState(false)
  const scope = account + ':' + state.activeProfileId
  const appliedRefresh = useRef(0)
  const signature = useMemo(
    // Movie-only edits (including cover repair) do not change the episode queue.
    () => JSON.stringify([state.library.filter(m => m.type !== 'movie'), state.settings.uiLanguage, addons.map(a => [
      a.url, a.enabled, a.manifest.id, a.manifest.version, a.manifest.types, a.manifest.resources, a.manifest.idPrefixes,
    ])]),
    [state.library, addons, state.settings.uiLanguage],
  )
  const inboxReady = inboxScope === scope
  const catalogKey = scope + signature
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    let active = true
    setInboxScope('')
    setUpdate(null)
    if (isTauri())
      void invoke('notification_config', {
        data: JSON.stringify({ scope, episodes: false, updates: false, entries: [] }),
      }).catch(() => {})
    void readSecure('notifications')
      .then((raw) => {
        const records = raw ? JSON.parse(raw) : {}
        if (active) {
          setInbox(records[scope] ?? { since: Date.now(), read: [] })
          setInboxScope(scope)
        }
      })
      .catch(() => {
        if (active) {
          setInbox({ since: Date.now(), read: [] })
          setInboxScope(scope)
        }
      })
    return () => {
      active = false
    }
  }, [scope])
  useEffect(() => {
    if (!inboxReady) return
    let active = true
    void readSecure('notifications')
      .then((raw) => {
        if (!active) return
        const all = raw ? JSON.parse(raw) : {}
        all[scope] = inbox
        return writeSecure('notifications', JSON.stringify(all))
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [scope, inbox, inboxReady])
  useEffect(() => {
    if (!ready) return
    let active = true
    setCalendar(old => old.metas.length ? {metas:[],entries:[]} : old)
    setLoading(true)
    setFailed(false)
    const controller = new AbortController()
    const queue = state.library.filter((m) => m.type !== 'movie')
    const current = cache
    const force = refresh !== appliedRefresh.current
    appliedRefresh.current = refresh
    const found: Meta[] = []
    // Parse each episode once for this scan. Earlier batches can contain
    // thousands of episodes and must not be reparsed for each new provider.
    const byId = new Map<string, ReleaseEntry>()
    // Keep the first result immediate. Publish bursts together, including the
    // last partial batch even if the remaining providers are slow or fail.
    let pending: ReturnType<typeof setTimeout> | undefined
    const publish = () => {
      pending = undefined
      if (active) setCalendar({metas: [...found], entries: chronological(byId)})
    }
    let cursor = 0
    async function work() {
      while (active && current === cache && cursor < queue.length) {
        const m = queue[cursor++]
        const key = JSON.stringify([m.type, m.id])
        const stored = cache.get(key)
        try {
          const fresh = stored && Date.now() - stored.time < 6 * 3600000
          const hit = fresh && !force
          const full = hit ? stored.meta : await metadata(addons, m, { refresh: force, lane:'calendar', signal:controller.signal })
          if (!active || current !== cache) return
          const failed = full.metadataStatus === 'unavailable'
          if (failed) setFailed(true)
          const display = failed && fresh ? stored.meta : full
          if (display.videos) {
            if (!hit && !failed) {
              cache.delete(key)
              cache.set(key, { time: Date.now(), meta: full })
              if (cache.size > releaseCacheLimit) cache.delete(cache.keys().next().value!)
            }
            found.push(display)
            collectEntries(byId, display)
            if (found.length === 1) publish()
            else pending ??= setTimeout(publish, 100)
          } else setFailed(true)
        } catch {
          if (active) setFailed(true)
        }
      }
    }
    // Submit background scans after visible catalogues have entered the queue.
    void Promise.resolve().then(()=>Promise.all(Array.from({ length: 3 }, work))).finally(() => {
      if (active) {
        if (pending !== undefined) {
          clearTimeout(pending)
          publish()
        }
        setLoading(false)
        setCatalogLoadedKey(catalogKey)
      }
      byId.clear()
    })
    return () => {
      active = false
      controller.abort()
      clearTimeout(pending)
    }
  }, [signature, ready, scope, refresh])
  // Changing the library should not poll for a new application version.
  useEffect(() => {
    if (!ready) return
    let active = true
    setUpdate(null)
    void readSecure('updateChannel')
      .then(channel => api<{ version: string; url: string }>(
        channel === 'preview' ? '/app-release?channel=preview' : '/app-release',
      ))
      .then((r) => {
        if (
          active && !!r &&
          newerVersion(r.version, version) &&
          /^https:\/\/github.com\/azksama\/primio\/releases\//.test(r.url)
        )
          setUpdate(r)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [ready, scope, refresh])
  useEffect(() => {
    if (!ready || !inboxReady || loading || catalogLoadedKey !== catalogKey || !isTauri()) return
    const future = entries
      .filter((e) => !e.unconfirmed && e.at >= inbox.since && e.at > now - 7 * 86400000)
      .slice(0, 1000)
      .map((e) => ({
        id: e.id,
        title: e.meta.name,
        body: [e.title, `S${e.season} · E${e.episode}`].filter(Boolean).join(' · '),
        at: e.at,
      }))
    void invoke('notification_config', {
      data: JSON.stringify({
        scope,
        locale: state.settings.uiLanguage,
        episodes: state.settings.episodeNotifications,
        updates: state.settings.updateNotifications,
        entries: future,
        since: inbox.since,
      }),
    }).catch(() => {})
  }, [
    loading,
    catalogLoadedKey,
    catalogKey,
    ready,
    signature,
    scope,
    inboxReady,
    state.settings.episodeNotifications,
    state.settings.updateNotifications,
    state.settings.uiLanguage,
    entries,
  ])
  return {
    metas,
    entries,
    loading,
    failed,
    update,
    now,
    inbox,
    refresh: () => setRefresh((n) => n + 1),
    markRead: (id: string) =>
      setInbox((s) => ({ ...s, read: [...new Set([...s.read, id])].slice(-1000) })),
  }
}
export type Releases = ReturnType<typeof useReleases>
export function inboxEpisodes({ entries, now, inbox }: Pick<Releases, 'entries'|'now'|'inbox'>) {
  // Entries arrive in chronological order. Find the last eligible group then
  // walk back in time, retaining provider order for simultaneous releases.
  let low = 0, end = entries.length
  while (low < end) {
    const middle = (low + end) >>> 1
    if (entries[middle].at <= now) low = middle + 1
    else end = middle
  }
  const result: ReleaseEntry[] = []
  while (end && result.length < 100) {
    const at = entries[end-1].at
    if (at < inbox.since) break
    let start = end - 1
    while (start && entries[start-1].at === at) start--
    for (let i=start; i<end && result.length<100; i++)
      if (!entries[i].unconfirmed) result.push(entries[i])
    end = start
  }
  return result
}
