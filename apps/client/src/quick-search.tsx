import { useEffect, useRef, useState } from 'react'
import { Search, X, CornerDownLeft } from 'lucide-react'
import { DialogShell } from './dialog-shell'
import { MediaImage } from './media-image'
import { discoveryPool, fuzzyScore } from './discovery'
import { groupAnimeCards } from './anime-seasons'
import { t } from './i18n'
import type { Addon, Meta } from './types'

const normalize = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function QuickSearch({ addons, items, onOpen, onClose }: {
  addons: Addon[]; items: Meta[]; onOpen: (item: Meta) => void; onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [remote, setRemote] = useState<{ term: string; items: Meta[] }>()
  const [index, setIndex] = useState(0)
  const term = query.trim()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (term.length < 2) return
    let current = true
    const id = setTimeout(() => {
      void discoveryPool(addons, term).then(items => {
        if (current) setRemote({ term, items: items.filter(m => fuzzyScore(m.name,term)>0) })
      }, () => { if (current) setRemote({ term, items: [] }) })
    }, 250)
    return () => { current = false; clearTimeout(id) }
  }, [term, addons])
  const local = term ? items.filter(m => normalize(m.name).includes(normalize(term))) : []
  const all = [...local, ...(remote?.term === term ? remote.items : [])]
    .sort((a,b) => term ? fuzzyScore(b.name,term) - fuzzyScore(a.name,term) : 0)
  const choices = groupAnimeCards([...new Map(all.map(m => [m.type + ':' + m.id, m])).values()]).slice(0, 10)
  const active = Math.max(0, Math.min(index, choices.length - 1))
  useEffect(() => {
    ref.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active, term])
  return <DialogShell title={t('Recherche rapide')} className="quick-search" onClose={onClose}>
    <div className="quick-input">
      <Search size={20} />
      <input role="combobox" autoFocus autoComplete="off" aria-label={t('Recherche rapide')} aria-expanded={!!term} aria-controls="quick-results"
        aria-activedescendant={choices.length ? 'quick-' + active : undefined}
        value={query} placeholder={innerWidth<390?t('Rechercher'):t('Rechercher un film, une série, un anime…')} maxLength={150}
        onChange={e => { setQuery(e.target.value); setIndex(0) }}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing || !choices.length) return
          if (e.key === 'Enter') { e.preventDefault(); onOpen(choices[active]) }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setIndex((active + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length)
          }
        }} />
      <button className="icon" aria-label={t('Fermer')} onClick={onClose}><kbd>{t('Échap')}</kbd><X /></button>
    </div>
    {term && !choices.length && <p className="muted" role="status">{t(term.length >= 2 && remote?.term !== term ? 'Chargement…' : 'Aucun résultat')}</p>}
    <div ref={ref} id="quick-results" role="listbox" aria-label={t('Recherche rapide')}>
      {choices.map((m, i) => <button key={m.type + ':' + m.id} role="option" id={'quick-' + i}
        tabIndex={-1} aria-selected={active === i} onClick={() => onOpen(m)}>
        <MediaImage src={m.poster} poster />
        <span><strong>{m.name}</strong><small>{[m.releaseInfo, t(m.type === 'movie' ? 'Film' : m.type === 'anime' ? 'Anime' : 'Série')].filter(Boolean).join(' · ')}</small></span>
        {active === i && <CornerDownLeft size={17} />}
      </button>)}
    </div>
  </DialogShell>
}
