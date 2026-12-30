import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  SlidersHorizontal,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { DialogShell } from './dialog-shell'
import { t } from './i18n'

// Render outside the scrolling poster rail. DialogShell owns native Back,
// Escape, light dismissal and focus containment on all three platforms.
export function RecommendationMenu({
  anchor,
  title,
  onClose,
  children,
  panel = 'actions',
}: {
  anchor: HTMLButtonElement
  title: string
  onClose: () => void
  children: ReactNode
  panel?: 'actions' | 'mood' | 'duration'
}) {
  const ref = useRef<HTMLDivElement>(null)
  // DialogShell opens Android's native dialog in an effect. Measure after
  // showModal(), when its width and height are available on the first frame.
  useEffect(() => {
    const body = ref.current!
    const menu = body.closest('dialog')!
    const position = () => {
      const rect = anchor.getBoundingClientRect()
      const margin = 12
      const top =
        (document.querySelector('.window-bar')?.getBoundingClientRect().bottom ?? 0) + margin
      const above = rect.top - top - 6
      const below = innerHeight - rect.bottom - margin - 6
      const up = below < body.scrollHeight + 18 && above > below
      menu.style.maxHeight = Math.max(100, up ? above : below) + 'px'
      const poster = anchor.closest('.recommendation-item')
      const left =
        poster?.getBoundingClientRect().left ??
        (innerWidth < 600 ? rect.right - menu.offsetWidth : rect.left)
      menu.style.left =
        Math.max(margin, Math.min(left, innerWidth - menu.offsetWidth - margin)) + 'px'
      menu.style.top = Math.max(top, up ? rect.top - 6 - menu.offsetHeight : rect.bottom + 6) + 'px'
    }
    const observer = new ResizeObserver(position)
    observer.observe(body)
    observer.observe(anchor)
    position()
    window.addEventListener('resize', position)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', position)
    }
  }, [anchor, panel])
  useEffect(() => {
    const body = ref.current!
    const selected =
      body.querySelector<HTMLButtonElement>('button[aria-pressed=true]') ??
      body.querySelector<HTMLButtonElement>('button')
    selected?.focus({ preventScroll: true })
    selected?.scrollIntoView({ block: 'nearest' })
  }, [panel])
  return createPortal(
    <DialogShell title={title} className="recommendation-menu" onClose={onClose}>
      <div
        ref={ref}
        onKeyDown={(event) => {
          if (
            !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) ||
            document.documentElement.classList.contains('tv-mode')
          )
            return
          const options = Array.from(event.currentTarget.querySelectorAll('button'))
          const index = options.indexOf(event.target as HTMLButtonElement)
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? options.length - 1
                : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
          event.preventDefault()
          options[next]?.focus()
        }}
      >
        {children}
      </div>
    </DialogShell>,
    document.body,
  )
}

const moods = [
  ['similar', 'Même ambiance'],
  ['darker', 'Plus sombre'],
  ['funnier', 'Plus drôle'],
  ['shorter', 'Plus court'],
  ['explore', 'Hors de mes habitudes'],
  ['cast', 'Acteurs en commun'],
] as const
const durations = [0, 25, 45, 60, 90, 120, 150]
const durationLabel = (minutes: number) => (minutes ? minutes + ' min' : t('Sans limite'))

export function RecommendationFilters({
  mood,
  setMood,
  sharedCast,
  minutes,
  setMinutes,
}: {
  mood: string
  setMood: (mood: string) => void
  sharedCast: boolean
  minutes: number
  setMinutes: (minutes: number) => void
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement>()
  const [duration, setDuration] = useState(false)
  const label = t(moods.find(([value]) => value === mood)![1])
  const active = Number(mood !== 'similar') + Number(minutes > 0)
  const close = () => {
    setAnchor(undefined)
    setDuration(false)
  }
  const filters = t('Filtres')
  const description = [filters, label, minutes && durationLabel(minutes)]
    .filter(Boolean)
    .join(' · ')
  return (
    <>
      <button
        className="recommendation-filters"
        aria-label={description}
        title={description}
        aria-haspopup="dialog"
        aria-expanded={!!anchor}
        data-active={active > 0}
        data-compact={label.length > 15 || minutes > 0}
        onClick={(e) => setAnchor(e.currentTarget)}
      >
        <SlidersHorizontal size={17} />
        <span className="mood-label">
          {label}
          {minutes > 0 && ' · ' + durationLabel(minutes)}
        </span>
        <span className="compact-filters">
          {filters}
          {active > 0 && ' · ' + active}
        </span>
        <ChevronDown size={16} />
      </button>
      {anchor && (
        <RecommendationMenu
          anchor={anchor}
          title={duration ? t('Temps disponible') : filters}
          panel={duration ? 'duration' : 'mood'}
          onClose={close}
        >
          {duration ? (
            <>
              <button className="duration-back" onClick={() => setDuration(false)}>
                <ChevronLeft />
                {t('Temps disponible')}
              </button>
              {durations.map((n) => (
                <button
                  key={n}
                  aria-pressed={minutes === n}
                  onClick={() => {
                    setMinutes(n)
                    close()
                  }}
                >
                  {durationLabel(n)}
                  {n === minutes && <Check />}
                </button>
              ))}
            </>
          ) : (
            <>
              {moods.map(
                ([value, name]) =>
                  (value !== 'cast' || sharedCast) && (
                    <button
                      key={value}
                      aria-pressed={mood === value}
                      onClick={() => {
                        setMood(value)
                        close()
                      }}
                    >
                      {t(name)}
                      {value === mood && <Check />}
                    </button>
                  ),
              )}
              <button className="duration-choice" onClick={() => setDuration(true)}>
                <Clock3 />
                {t('Durée max.')}
                <span>{durationLabel(minutes)}</span>
                <ChevronRight />
              </button>
            </>
          )}
        </RecommendationMenu>
      )}
    </>
  )
}
