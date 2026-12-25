import { CalendarDays } from './icons'
import { MediaImage } from './media-image'
import { usePreloadTarget } from './detail-preload-context'
import { findProgress, isWatched } from './progress'
import { t } from './i18n'
import type { ReleaseEntry } from './releases'
import type { Meta, Progress } from './types'

export function todayReleases(
  entries: ReleaseEntry[],
  progress: Progress[],
  now = Date.now(),
): ReleaseEntry[] {
  const today = new Date(now)
  const matching = entries
    .filter((entry) => {
      if (entry.unconfirmed) return false
      const date = new Date(entry.at)
      if (
        date.getFullYear() !== today.getFullYear() ||
        date.getMonth() !== today.getMonth() ||
        date.getDate() !== today.getDate()
      )
        return false
      return !isWatched(findProgress(progress, entry.meta.type, entry.videoId))
    })
    .sort((a, b) => a.at - b.at)
  const seen = new Set<string>()
  return matching.filter((entry) => {
    if (seen.has(entry.id)) return false
    seen.add(entry.id)
    return true
  })
}

function TodayReleaseChip({
  entry,
  onOpen,
}: {
  entry: ReleaseEntry
  onOpen: (meta: Meta, videoId?: string) => void
}) {
  const preload = usePreloadTarget<HTMLButtonElement>(entry.meta)
  return (
    <button
      type="button"
      className="today-release-chip"
      onClick={() => onOpen(entry.meta, entry.videoId)}
      {...preload}
    >
      <MediaImage
        className="today-release-thumb"
        src={entry.meta.background || entry.meta.poster}
        fallback={entry.meta.poster}
      />
      <span className="today-release-copy">
        <strong>{entry.meta.name}</strong>
        <small>
          {t('S{season} E{episode}', { season: entry.season, episode: entry.episode })}
          {entry.title ? ' · ' + entry.title : ''}
        </small>
      </span>
    </button>
  )
}

export function TodayReleasesCard({
  entries,
  onOpen,
  onCalendar,
}: {
  entries: ReleaseEntry[]
  onOpen: (meta: Meta, videoId?: string) => void
  onCalendar: () => void
}) {
  if (!entries.length) return null
  return (
    <section className="today-releases" aria-label={t('Sorties aujourd’hui')}>
      <div className="today-releases-head">
        <span className="today-releases-pulse" aria-hidden="true" />
        <CalendarDays size={18} aria-hidden="true" />
        <h2>{t('Sorties aujourd’hui')}</h2>
        <span className="today-releases-count">{entries.length}</span>
        <button type="button" className="text-button" onClick={onCalendar}>
          {t('Calendrier')}
        </button>
      </div>
      <div className="today-releases-list">
        {entries.map((entry) => (
          <TodayReleaseChip key={entry.id} entry={entry} onOpen={onOpen} />
        ))}
      </div>
    </section>
  )
}
