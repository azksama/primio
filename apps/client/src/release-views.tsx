import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Bell, RefreshCw } from './icons'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { usePreloadTarget } from './detail-preload-context'
import { openLink } from './platform'
import { Toggle } from './components'
import { t, locale } from './i18n'
import type { Meta, Settings } from './types'
import { inboxEpisodes, releasesByDay, type Releases, type ReleaseEntry } from './releases'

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
