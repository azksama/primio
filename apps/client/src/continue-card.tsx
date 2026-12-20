import { Ellipsis, Play } from 'lucide-react'
import { episodeCode } from './cinema'
import { useEffect, useState } from 'react'
import { metadata } from './addons'
import { MediaImage } from './media-image'
import { episodeProgress } from './progress'
import { durationLabel } from './preferences'
import { t } from './i18n'
import type { Addon } from './types'
import type { ContinueItem } from './continue-watching'
export function ContinueCard({
  item,
  addons,
  onPlay, onDetails,
  hideSpoilers = false,
}: {
  item: ContinueItem
  addons: Addon[]
  onPlay: () => void
  onDetails: () => void
  hideSpoilers?: boolean
}) {
  const [enrichment, setEnrichment] = useState<Partial<ReturnType<typeof episodeProgress>>>({})
  const episode = {
    ...enrichment,
    ...Object.fromEntries(
      Object.entries({
        episodeThumbnail: item.episodeThumbnail,
        episode: item.episode,
        season: item.season,
        seasonCount: item.seasonCount,
      }).filter(([, value]) => value !== undefined),
    ),
  }
  useEffect(() => {
    let active = true
    if (
      item.type !== 'movie' &&
      addons.length &&
      (!item.episodeThumbnail || item.seasonCount === undefined)
    )
      void metadata(addons, item)
        .then((meta) => {
          if (active) setEnrichment(episodeProgress(meta, item.videoId))
        })
        .catch(() => {})
    return () => {
      active = false
    }
  }, [item.id, item.videoId, item.episodeThumbnail, item.seasonCount, addons])
  return (
    <article className="continue-entry">
    <button className="continue-card" onClick={onPlay}>
      <span className="continue-cover">
      <MediaImage src={hideSpoilers ? item.poster : episode.episodeThumbnail ?? (item.type === 'movie' ? item.meta?.background : undefined)} fallback={item.poster} />
      <span className="play-disc"><Play /></span>
      <progress max={item.duration || 1} value={item.position} />
      </span>
      <strong title={item.name}>{item.name}</strong>
      <small>
        <span className="continue-episode">{item.type === 'movie' ? t('Film') : episodeCode(episode) || t('Série')}</span> · {' '}
        {item.duration > item.position
          ? t('{time} restantes', { time: durationLabel(item.duration - item.position) })
          : t(item.nextEpisode ? 'Épisode suivant' : 'Reprendre')}
      </small>
    </button>
    <button className="icon continue-more" aria-label={t('Détails') + ' · ' + item.name} onClick={onDetails}><Ellipsis /></button>
    </article>
  )
}
