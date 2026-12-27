import { RateButton, RandomEpisode } from './profile-actions'
import { EllipsisVertical } from 'lucide-react'
import { durationLabel } from './preferences'
import { cleanDescription } from './content'
import { DialogShell } from './dialog-shell'
import { t, locale } from './i18n'
import { SeasonMenu, EpisodeBrowser } from './episode-browser'
import { findProgress, isWatched, viewingFraction } from './progress'
import { MediaImage } from './media-image'
import { useEffect, useState } from 'react'
import { Check, Play, Info, X } from './icons'
import type { Meta, Progress } from './types'
import { seasons } from './preferences'
import { NextAir } from './components'

import { identifyFillers, FillerGuide, FillerChoice, type Guides } from './fillers'
export function Episodes({
  meta,
  currentId,
  score,
  onRate,
  random,
  guides,
  online,
  spoilers,
  progress,
  onToggleWatched,
  onPlay,
}: {
  meta: Meta
  currentId?: string
  online?: boolean
  guides?: Guides
  score?: (id: string) => number | undefined
  onRate?: (id: string, n: number) => void
  random?: (id: string) => void
  spoilers: boolean
  progress: Progress[]
  onToggleWatched: (id: string) => void
  onPlay: (id: string) => void
}) {
  const [actions, setActions] = useState<string>()
  const fillers = guides ? identifyFillers(meta, guides.get(meta)) : undefined
  const [revealed, setRevealed] = useState<string[]>([])
  const available = seasons(meta),
    [season, setSeason] = useState(
      meta.videos?.find((v) => v.id === currentId)?.season ??
        available.find((s) => s > 0) ??
        available[0],
    )
  const focusedSeason = meta.videos?.find((v) => v.id === currentId)?.season
  useEffect(() => {
    if (focusedSeason !== undefined) setSeason(focusedSeason)
  }, [focusedSeason])
  const active = available.includes(season) ? season : available[0]
  const entries = (meta.videos ?? [])
    .filter((v) => (v.season ?? 1) === active)
    .sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0))
  const watched = new Set(
    progress.filter((p) => p.type === meta.type && isWatched(p)).map((p) => p.videoId),
  )
  return (
    <section className="episodes">
      <div className="episodes-heading">
        <SeasonMenu
          seasons={available}
          current={active}
          meta={meta}
          progress={progress}
          onPick={setSeason}
        />
        <small>
          {t('{n} sur {total} terminés', {
            n: entries.filter((v) => watched.has(v.id)).length,
            total: entries.length,
          })}
        </small>
        <NextAir meta={meta} />
        {random && <RandomEpisode meta={meta} progress={progress} play={random} />}
      </div>
      {guides && fillers && (
        <FillerGuide m={meta} guides={guides} ids={fillers} online={!!online} />
      )}
      <EpisodeBrowser
        key={meta.id + ':' + active}
        currentId={currentId}
        items={entries}
        renderItem={(v) => {
          const date = v.released ? new Date(v.released) : null,
            validDate = date && !Number.isNaN(date.getTime()),
            future = validDate && date.getTime() > Date.now()
          const history = findProgress(progress, meta.type, v.id)
          const watched = isWatched(history)
          const visible = spoilers || watched || revealed.includes(v.id)
          const runtime =
            v.runtime ||
            (v.duration
              ? `${Math.ceil(v.duration / 60)} min`
              : meta.runtime
                ? `≈ ${meta.runtime}`
                : undefined)
          const remaining =
            history && !watched
              ? history.duration > history.position
                ? t('{time} restantes', {
                    time: durationLabel(history.duration - history.position),
                  })
                : t('{n} min regardées', { n: Math.floor(history.position / 60) })
              : undefined
          const fraction = watched ? 1 : viewingFraction(history)
          const airDate =
            validDate && (future || !runtime)
              ? `${future ? t('Prévu le ') : ''}${date.toLocaleDateString(locale(), {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  timeZone: 'UTC',
                })}`
              : undefined
          const modalMeta = [
            runtime,
            airDate,
            v.releaseUnconfirmed ? t('Date à confirmer') : null,
            remaining || null,
          ]
            .filter(Boolean)
            .join(' · ')
          const title = visible
            ? v.title || v.name || t('Épisode')
            : t('Épisode {n}', { n: v.episode ?? 0 })
          return (
            <div
              className="episode-entry"
              key={v.id}
              data-current={v.id === currentId && !watched}
              data-watched={watched}
            >
              <button className="episode-card" onClick={() => onPlay(v.id)}>
                <div className="episode-image">
                  <MediaImage
                    src={visible ? v.thumbnail : undefined}
                    fallback={meta.background ?? meta.poster}
                  />
                  {watched && (
                    <span className="episode-complete">
                      <Check />
                      {t('Vu')}
                    </span>
                  )}
                  {fillers?.has(v.id) && <span className="filler-badge">{t('Filler')}</span>}
                  <span className="episode-play">
                    <Play size={18} />
                  </span>
                  {(remaining || runtime) && (
                    <span className="episode-time">{remaining || runtime}</span>
                  )}
                  <span
                    className="episode-progress"
                    role="progressbar"
                    aria-label={t('Progression du visionnage')}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(fraction * 100)}
                  >
                    <span style={{ width: `${fraction * 100}%` }} />
                  </span>
                </div>
                <div className="episode-copy">
                  <strong>
                    {v.episode ? `${v.episode}. ` : ''}
                    {title}
                  </strong>
                  {visible && (v.overview || v.description) && (
                    <p className="episode-synopsis">
                      {cleanDescription(v.overview || v.description || '')}
                    </p>
                  )}
                  <small
                    className={
                      runtime && !future && !v.releaseUnconfirmed && !score?.(v.id)
                        ? 'episode-duration'
                        : undefined
                    }
                  >
                    {score?.(v.id) && <span className="episode-rating">★ {score(v.id)}/10 · </span>}
                    {[
                      runtime,
                      validDate && (future || !runtime)
                        ? `${future ? t('Prévu le ') : ''}${date.toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`
                        : null,
                      v.releaseUnconfirmed ? t('Date à confirmer') : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                  {remaining && <small className="episode-status">{remaining}</small>}
                </div>
              </button>
              <button
                className="icon episode-options"
                aria-label={t('Options') + ' · ' + title}
                onClick={() => setActions(v.id)}
              >
                <EllipsisVertical />
              </button>
              {actions === v.id && (
                <DialogShell
                  className="episode-detail-dialog"
                  title={title}
                  onClose={() => setActions(undefined)}
                >
                  <div className="episode-modal-hero">
                    <MediaImage
                      eager
                      src={visible ? v.thumbnail : undefined}
                      fallback={meta.background ?? meta.poster}
                    />
                    <button
                      type="button"
                      className="icon episode-modal-close"
                      aria-label={t('Fermer')}
                      onClick={() => setActions(undefined)}
                    >
                      <X />
                    </button>
                  </div>
                  <div className="episode-modal-body">
                    <h2>
                      {v.episode ? `${v.episode}. ` : ''}
                      {title}
                    </h2>
                    {modalMeta && <p className="episode-modal-meta">{modalMeta}</p>}
                    {visible && (v.overview || v.description) && (
                      <p className="episode-modal-description">
                        {cleanDescription(v.overview || v.description || '')}
                      </p>
                    )}
                    {guides && (
                      <FillerChoice
                        m={meta}
                        video={v}
                        guides={guides}
                        active={!!fillers?.has(v.id)}
                      />
                    )}
                    <div className="episode-modal-cta">
                      {onRate && (
                        <RateButton
                          value={score?.(v.id)}
                          onRate={(n) => {
                            onRate(v.id, n)
                            setActions(undefined)
                          }}
                        />
                      )}
                      <button
                        type="button"
                        className="primary episode-modal-play"
                        onClick={() => {
                          setActions(undefined)
                          onPlay(v.id)
                        }}
                      >
                        <Play size={18} />
                        {t('Regarder')}
                      </button>
                    </div>
                    <div className="episode-actions" onClick={() => setActions(undefined)}>
                      {!spoilers && !watched && (
                        <button
                          className="icon glass"
                          aria-label={t(visible ? 'Masquer les spoilers' : 'Dévoiler cet épisode')}
                          onClick={() =>
                            setRevealed((ids) =>
                              visible ? ids.filter((id) => id !== v.id) : [...ids, v.id],
                            )
                          }
                        >
                          <Info size={18} />
                          {t(visible ? 'Masquer les spoilers' : 'Dévoiler cet épisode')}
                        </button>
                      )}
                      <button
                        className={'episode-watched icon ' + (watched ? 'selected' : '')}
                        aria-label={
                          (watched ? t('Marquer non vu : ') : t('Marquer comme vu : ')) + title
                        }
                        aria-pressed={watched}
                        onClick={() => onToggleWatched(v.id)}
                      >
                        <Check size={18} />
                        {t(watched ? 'Marquer non vu' : 'Marquer comme vu')}
                      </button>
                    </div>
                  </div>
                </DialogShell>
              )}
            </div>
          )
        }}
      />
    </section>
  )
}
