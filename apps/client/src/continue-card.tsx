import { Ellipsis, Play } from 'lucide-react'
import { episodeCode } from './cinema'
import { MediaImage } from './media-image'
import { durationLabel } from './preferences'
import { t } from './i18n'
import type { ContinueItem } from './continue-watching'
export function ContinueCard({
  item,
  onPlay,
  onDetails,
}: {
  item: ContinueItem
  onPlay: () => void
  onDetails: () => void
}) {
  return (
    <article className="continue-entry">
      <button className="continue-card" onClick={onPlay}>
        <span className="continue-cover">
          <MediaImage
            src={item.poster ?? item.meta?.poster}
            fallback={item.meta?.background}
            poster
          />
          <span className="play-disc">
            <Play />
          </span>
          <progress max={item.duration || 1} value={item.position} />
        </span>
        <strong title={item.name}>{item.name}</strong>
        <small>
          <span className="continue-episode">
            {item.type === 'movie' ? t('Film') : episodeCode(item) || t('Série')}
          </span>{' '}
          ·{' '}
          {item.duration > item.position
            ? t('{time} restantes', { time: durationLabel(item.duration - item.position) })
            : t(item.nextEpisode ? 'Épisode suivant' : 'Reprendre')}
        </small>
      </button>
      <button
        className="icon continue-more"
        aria-label={t('Détails') + ' · ' + item.name}
        onClick={onDetails}
      >
        <Ellipsis />
      </button>
    </article>
  )
}
