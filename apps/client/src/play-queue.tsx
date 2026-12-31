import { createContext, useContext, useMemo, useState } from 'react'
import { DialogShell } from './dialog-shell'
import { Play, Trash2, ArrowUp, ArrowDown, X } from './icons'
import { t } from './i18n'
import type { Meta } from './types'
export type MovieQueue = { scope: string; items: Meta[] }
export const QueueContext = createContext<((items: Meta[]) => void) | null>(null)
export function queueMovies(items: Meta[]) {
  return [
    ...new Map(
      items.filter((m) => m.type === 'movie' && m.id && m.name).map((m) => [m.id, m]),
    ).values(),
  ]
}
export function QueueButton({ items, close }: { items: Meta[]; close?: () => void }) {
  const start = useContext(QueueContext)
  const [queue, set] = useState<Meta[]>()
  const movies = useMemo(() => queueMovies(items), [items])
  if (!start) return null
  if (movies.length < 2) return null
  function move(index: number, to: number) {
    if (!queue || to < 0 || to >= queue.length) return
    const next = queue.slice()
    next.splice(to, 0, ...next.splice(index, 1))
    set(next)
  }
  return (
    <>
      <button type="button" className="secondary queue-start" aria-haspopup="dialog" aria-label={t('Lire à la suite')} title={t('Lire à la suite')} onClick={() => set(movies)}>
        <Play size={16} />
        <span>{t('Lire à la suite')}</span>
      </button>
      {queue && (
        <DialogShell
          className="movie-queue"
          title={t('Lire à la suite')}
          onClose={() => set(undefined)}
        >
          <header className="media-dialog-head">
            <h2>{t('Lire à la suite')}</h2>
            <button className="icon" aria-label={t('Fermer')} onClick={() => set(undefined)}>
              <X />
            </button>
          </header>
          <ol>
            {queue.map((m, i) => (
              <li key={m.id}>
                <small>{String(i + 1).padStart(2, '0')}</small>
                <strong>{m.name}</strong>
                <button
                  aria-label={t('Monter') + ' · ' + m.name}
                  disabled={!i}
                  onClick={() => move(i, i - 1)}
                >
                  <ArrowUp size={18} />
                </button>
                <button
                  aria-label={t('Descendre') + ' · ' + m.name}
                  disabled={i === queue.length - 1}
                  onClick={() => move(i, i + 1)}
                >
                  <ArrowDown size={18} />
                </button>
                <button
                  aria-label={t('Retirer') + ' · ' + m.name}
                  disabled={queue.length === 1}
                  onClick={() => set(queue.filter((x) => x !== m))}
                >
                  <Trash2 size={17} />
                </button>
              </li>
            ))}
          </ol>
          <button
            className="primary"
            onClick={() => {
              set(undefined)
              close?.()
              start(queue)
            }}
          >
            <Play size={18} />
            {t(queue.length === 1 ? 'Lire le film' : 'Lire les {n} films', { n: queue.length })}
          </button>
        </DialogShell>
      )}
    </>
  )
}
