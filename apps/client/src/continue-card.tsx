import { Ellipsis, Play } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { episodeCode } from './cinema'
import { hapticMedium } from './haptics'
import { usePreloadTarget } from './detail-preload-context'
import { MediaImage } from './media-image'
import { t } from './i18n'
import { isAndroid } from './platform'
import type { ContinueItem } from './continue-watching'
export function ContinueCard({
  item,
  tv=false,
  onPlay,
  onDetails,
}: {
  item: ContinueItem
  tv?:boolean
  onPlay: () => void
  onDetails: () => void
}) {
  const preload = usePreloadTarget<HTMLButtonElement>(item.meta ?? item)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const origin = useRef({ x: 0, y: 0 }),
    heldAt = useRef(0)
  const cancel = () => {
    clearTimeout(timer.current)
    timer.current = undefined
  }
  useEffect(() => cancel, [])
  return (
    <article className="continue-entry">
      <button
        className="continue-card"
        {...preload}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          cancel()
          heldAt.current = 0
          origin.current = { x: e.clientX, y: e.clientY }
          timer.current = setTimeout(() => {
            hapticMedium()
            heldAt.current = Date.now()
            onDetails()
          }, 500)
        }}
        onPointerMove={(e) => {
          if (Math.hypot(e.clientX - origin.current.x, e.clientY - origin.current.y) > 10) cancel()
        }}
        onPointerUp={cancel}
        onPointerCancel={cancel}
        onPointerLeave={cancel}
        onContextMenu={(e) => {
          e.preventDefault()
          cancel()
          if (Date.now() - heldAt.current > 800) {
            if (isAndroid()) hapticMedium()
            heldAt.current = Date.now()
            onDetails()
          }
        }}
        onClick={() => {
          cancel()
          if (Date.now() - heldAt.current < 800) {
            heldAt.current = 0
            return
          }
          onPlay()
        }}
      >
        <span className="continue-cover">
          <MediaImage
            src={tv ? item.meta?.background ?? item.poster ?? item.meta?.poster : item.poster ?? item.meta?.poster}
            fallback={tv ? item.poster ?? item.meta?.poster : item.meta?.background}
            poster={!tv}
          />
          <span className="play-disc">
            <Play />
          </span>
          {!item.nextEpisode && <progress max={item.duration || 1} value={item.position} />}
        </span>
        <strong title={item.name}>{item.name}</strong>
        <small>
          <span className="continue-episode">
            {item.type === 'movie'
              ? t('Film')
              : item.nextEpisode
                ? episodeCode(item)
                  ? `${t('Suivant')} · ${episodeCode(item)}`
                  : t('Suivant')
                : episodeCode(item) || t('Série')}
          </span>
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
