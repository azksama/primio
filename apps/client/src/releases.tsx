import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Bell, RefreshCw } from './icons'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { version } from '../package.json'
import { metadata } from './addons'
import { usePreloadTarget } from './detail-preload-context'
import { readSecure, writeSecure, api, openLink } from './platform'
import { isWatched, findProgress } from './progress'
import { Toggle } from './components'
import { t, locale } from './i18n'
import type { Addon, Meta, Settings, UserState, Progress } from './types'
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
    () => JSON.stringify([state.library, state.settings.uiLanguage, addons.map(a => [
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
function Entry({ entry, onSelect }: { entry: ReleaseEntry; onSelect: (meta: Meta) => void }) {
  const preload = usePreloadTarget<HTMLButtonElement>(entry.meta)
  return (
    <button className="release-item glass" onClick={() => onSelect(entry.meta)} {...preload}>
      {(entry.meta.background || entry.meta.poster) && <img referrerPolicy="no-referrer" src={entry.meta.background || entry.meta.poster} alt="" loading="lazy" />}
      <span>
        <strong>{entry.meta.name}</strong>
        <span>{entry.title}</span>
        <small>
          {t('S')}
          {entry.season} {t('· E')}
          {entry.episode} ·{' '}
          {new Date(entry.at).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })}
          {entry.unconfirmed && ' · ' + t('Date à confirmer')}
        </small>
      </span>
    </button>
  )
}
export function ReleaseCalendar({
  releases,
  onSelect,
}: {
  releases: Releases
  onSelect: (meta: Meta) => void
}) {
  const [month, setMonth] = useState(
      () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
    ),
    [day, setDay] = useState(new Date().getDate())
  const year = month.getFullYear(),
    m = month.getMonth(),
    days = new Date(year, m + 1, 0).getDate(),
    offset = (month.getDay() + 6) % 7
  const byDay = useMemo(() => releasesByDay(releases.entries, year, m), [releases.entries, year, m])
  const [agenda, setAgenda] = useState(true)
  const [expanded, setExpanded] = useState(false)
  const weekStart = Math.max(1, Math.min(day - 2, days - 6))
  const visible = agenda ? Array.from({length: days - day + 1}, (_, i) => byDay[day + i]).flat().slice(0, 60) : byDay[day]
  const select = (d: number) => { setDay(d); setAgenda(false) }
  const change = (delta: number) => {
    setMonth(new Date(year, m + delta, 1))
    setDay(1)
    setAgenda(true)
  }
  return (
    <div className="release-layout">
      <section className="month-card">
      <div className="release-month">
        <button className="icon" aria-label={t('Mois précédent')} onClick={() => change(-1)}>
          <ChevronLeft />
        </button>
        <h2>{month.toLocaleDateString(locale(), { month: 'long', year: 'numeric' })}</h2>
        <button className="icon" aria-label={t('Mois suivant')} onClick={() => change(1)}>
          <ChevronRight />
        </button>
      </div>
      <div className="calendar-grid week-grid" data-expanded={expanded}>
        {Array.from({ length: 7 }, (_, i) => weekStart + i).map(d =>
          <button key={d} aria-pressed={day === d} className={(day === d ? 'selected ' : '') + (byDay[d].length ? 'has-release' : '')} onClick={() => select(d)}>
            <small>{new Date(year,m,d).toLocaleDateString(locale(), { weekday: 'short' })}</small>
            <span>{d}</span>
          </button>)}
      </div>
      <div className="calendar-grid month-grid" data-expanded={expanded}>
        {Array.from({ length: 7 }, (_, i) => (
          <span key={'weekday' + i}>
            {new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'short' })}
          </span>
        ))}
        {Array.from({ length: offset }, (_, i) => (
          <span key={'blank' + i} />
        ))}
        {Array.from({ length: days }, (_, i) => i + 1).map((d) => (
          <button
            key={d}
            aria-pressed={day === d}
            className={(day === d ? 'selected ' : '') + (byDay[d].length ? 'has-release' : '')}
            onClick={() => select(d)}
          >
            <span>{d}</span>
            {byDay[d].length > 0 && (
              <span
                className="release-count"
                aria-label={t('{n} sorties', {
                  n: byDay[d].length,
                })}
              >
                {byDay[d].length}
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="calendar-actions">
        <button className="text-button expand-calendar" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{t(expanded ? 'Semaine' : 'Mois')}</button>
        <button className="text-button" onClick={() => {
          const now = new Date()
          setMonth(new Date(now.getFullYear(), now.getMonth(), 1))
          setDay(now.getDate())
          setAgenda(true)
        }}>{t('Aujourd’hui')}</button>
      </div>
      </section>
      <div className="release-list">
        {visible.map((e, i) => (
          <div key={e.id}>
            {(!i || new Date(visible[i - 1].at).getDate() !== new Date(e.at).getDate()) &&
              <h3>{new Date(e.at).toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' })}</h3>}
            <Entry entry={e} onSelect={onSelect} />
          </div>
        ))}
        {releases.loading && <p role="status">{t('Chargement…')}</p>}
        {!visible.length && !releases.loading && (
          <p className="muted">{t('Aucune sortie ce jour.')}</p>
        )}
        {releases.failed && <p className="muted">{t('Certains catalogues sont indisponibles.')}</p>}
        <button className="secondary" disabled={releases.loading} onClick={releases.refresh}>
          <RefreshCw />
          {t('Actualiser')}
        </button>
      </div>
    </div>
  )
}
export function NotificationCenter({
  hasEvenings,
  releases,
  settings,
  onSettings,
  onSelect,
}: {
  hasEvenings?: boolean
  releases: Releases
  settings: Settings
  onSettings: (s: Settings) => void
  onSelect: (meta: Meta) => void
}) {
  const [permission, setPermission] = useState<boolean | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!isTauri()) return
    const check = () =>
      invoke<{ enabled: boolean }>('notification_permission', { request: false })
        .then((r) => setPermission(r.enabled))
        .catch(() => setPermission(false))
    void check()
    const timer = setInterval(check, 1500)
    window.addEventListener('focus', check)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', check)
    }
  }, [])
  const episodes = inboxEpisodes(releases)
  return (
    <>
      <Toggle
        label={t('Sorties des épisodes')}
        checked={settings.episodeNotifications}
        onChange={(v) => onSettings({ ...settings, episodeNotifications: v })}
      />
      <Toggle
        label={t('Mises à jour de Primio')}
        checked={settings.updateNotifications}
        onChange={(v) => onSettings({ ...settings, updateNotifications: v })}
      />
      {isTauri() && permission !== true && (
        <button
          className="secondary"
          onClick={() =>
            void invoke<{ enabled: boolean }>('notification_permission', { request: true })
              .then((r) => setPermission(r.enabled))
              .catch(() => setError(t('Notifications indisponibles.')))
          }
        >
          <Bell />
          {t('Autoriser les notifications')}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="release-list">
        {releases.update && (
          <button
            className="release-item glass"
            onClick={() => {
              releases.markRead('update:' + releases.update!.version)
              if (isTauri()) {
                window.dispatchEvent(new Event('primio-check-update'))
                return
              }
              void openLink(releases.update!.url).catch(() =>
                setError(t('Impossible d’ouvrir le lien.')),
              )
            }}
          >
            <RefreshCw />
            <span>
              <strong>{t('Mise à jour disponible')}</strong>
              <small>Primio {releases.update.version}</small>
            </span>
          </button>
        )}
        {episodes.map((e) => (
          <div
            key={e.id}
            className={
              releases.inbox.read.includes(e.id) ? 'notification-read' : 'notification-new'
            }
          >
            <Entry
              entry={e}
              onSelect={(m) => {
                releases.markRead(e.id)
                onSelect(m)
              }}
            />
          </div>
        ))}
        {!hasEvenings && !episodes.length && !releases.update && (
          <p className="muted">{t('Aucune nouvelle notification.')}</p>
        )}
        <button className="secondary" disabled={releases.loading} onClick={releases.refresh}>
          <RefreshCw />
          {t('Actualiser')}
        </button>
      </div>
    </>
  )
}
