import { useEffect, useRef, useState } from 'react'
import { api } from './platform'
import { Dialog } from './app-ui'
import { Shuffle } from './icons'
import { Star } from 'lucide-react'
import { t } from './i18n'
import { eligibleEpisodes } from './profile-media'
import type { Meta, Progress } from './types'

type Totals = { average: number | null; votes: number; reviews?: number }

export function useTitleVotes(meta: Meta | null | undefined, token: string, scope: string, notify: (message: string) => void) {
  const identity = meta && token ? JSON.stringify([scope, meta.type, meta.id]) : ''
  const [result, setResult] = useState<(Totals & { identity: string })>()
  const sequence = useRef(0)
  async function request(score?: number) {
    if (!meta || !identity) return
    const id = ++sequence.current
    try {
      const totals = await api<Totals>('/account/reviews', 'POST', {
        action: score == null ? 'score' : 'vote', type: meta.type, id: meta.id, score, includeReviews: true,
      }, token)
      if (sequence.current === id) setResult({ ...totals, identity })
    } catch {
      if (sequence.current === id && score != null)
        notify(t('Vote non confirmé. Votre note reste enregistrée dans ce profil.'))
    }
  }
  useEffect(() => {
    setResult(undefined)
    void request()
    return () => { sequence.current++ }
  }, [identity, token])
  const totals = result?.identity === identity ? result : undefined
  return {
    vote: request, totals,
    updateCount: (reviews:number) => setResult(prev => prev?.identity===identity ? {...prev,reviews} : prev),
    badge: totals?.votes && totals.average != null ? <span className="primio-average"
      title={'Primio · '+totals.average+'/10 · '+totals.votes+' '+t(totals.votes === 1 ? 'vote' : 'votes')}>
      <Star size={16} aria-hidden="true" fill="currentColor"/>{totals.average.toLocaleString(document.documentElement.lang || undefined, { maximumFractionDigits: 1 })}
    </span> : null,
  }
}

export function RateButton({ value, onRate, community }: { value?: number; onRate: (n: number) => void; community?: boolean }) {
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<number>()
  const score = preview ?? value ?? 0
  const close = () => {setOpen(false);setPreview(undefined)}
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
          <div className="score-display" aria-live="polite">
            <span>{score || '–'}</span><small> / 10</small>
          </div>
          {community && <p className="muted vote-hint">{t('Votre note compte dans la moyenne Primio. Un vote par compte et par titre.')}</p>}
          <div className="score-values" role="group" aria-label={t('Ma note')} onMouseLeave={()=>setPreview(undefined)}>
            {Array.from({ length: 10 }, (_, i) => (
              <button key={i} aria-pressed={i + 1 === value} aria-label={(i+1)+'/10'} data-lit={i < score}
                onFocus={()=>setPreview(i+1)} onBlur={()=>setPreview(undefined)}
                onMouseEnter={()=>setPreview(i+1)} onClick={() => choose(i + 1)}>
                <Star size={20}/><span>{i + 1}</span>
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
