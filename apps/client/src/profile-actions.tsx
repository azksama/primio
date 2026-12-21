import { useState } from 'react'
import { Dialog } from './app-ui'
import { Shuffle, Star } from './icons'
import { t } from './i18n'
import { eligibleEpisodes } from './profile-media'
import type { Meta, Progress } from './types'

export function RateButton({ value, onRate }: { value?: number; onRate: (n: number) => void }) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const choose = (n: number) => {
    onRate(n)
    close()
  }
  return (
    <>
      <button className="personal-score" data-rated={!!value} onClick={() => setOpen(true)}>
        <Star size={17} />
        {value ? value + '/10' : t('Noter')}
      </button>
      {open && (
        <Dialog title={t('Ma note')} onClose={close} className="rating-dialog">
          <div className="score-values">
            {Array.from({ length: 10 }, (_, i) => (
              <button key={i} aria-pressed={i + 1 === value} onClick={() => choose(i + 1)}>
                {i + 1}
              </button>
            ))}
          </div>
          {value && (
            <button className="secondary" onClick={() => choose(0)}>
              {t('Retirer ma note')}
            </button>
          )}
        </Dialog>
      )}
    </>
  )
}

export function RandomEpisode({
  meta,
  progress,
  play,
}: {
  meta: Meta
  progress: Progress[]
  play: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [unseen, setUnseen] = useState(true)
  const choices = eligibleEpisodes(meta, progress, unseen)
  return (
    <>
      <button
        className="icon shuffle-episode"
        aria-label={t('Épisode aléatoire')}
        title={t('Épisode aléatoire')}
        onClick={() => setOpen(true)}
      >
        <Shuffle size={20} />
      </button>
      {open && (
        <Dialog
          title={t('Épisode aléatoire')}
          onClose={() => setOpen(false)}
          className="shuffle-dialog"
        >
          <label className="relay-option">
            <input type="checkbox" checked={unseen} onChange={(e) => setUnseen(e.target.checked)} />
            {t('Épisodes non vus uniquement')}
          </label>
          <p className="muted">{t('Épisodes disponibles · {n}', { n: choices.length })}</p>
          <button
            className="primary"
            disabled={!choices.length}
            onClick={() => {
              const item = choices[Math.floor(Math.random() * choices.length)]
              if (item) {
                setOpen(false)
                play(item.id)
              }
            }}
          >
            <Shuffle size={18} />
            {t('Regarder')}
          </button>
        </Dialog>
      )}
    </>
  )
}
