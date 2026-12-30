import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X, CornerDownLeft } from 'lucide-react'
import { DialogShell } from './dialog-shell'
import { MediaImage } from './media-image'
import { lookup, fields, searchIndex, type Field } from './search-index'
import { changeLocal, loadLocal } from './local-scope'
import type { PrimioPlugin } from '@primio/sdk'
import { History } from 'lucide-react'
import { discoveryPool } from './discovery'
import { groupAnimeCards } from './anime-seasons'
import { t } from './i18n'
import type { Addon, Meta } from './types'

const normalize = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function QuickSearch({ scope, plugins, addons, items, initialQuery, connecting, unavailable, retryProviders, onOpen, onClose }: {
  scope:string; plugins:PrimioPlugin[]; addons: Addon[]; items: Meta[]; onOpen: (item: Meta) => void; onClose: () => void
  initialQuery: string; connecting: boolean; unavailable: boolean; retryProviders: () => void
}) {
  const [history,setHistory]=useState<string[]>([])
  const [field,setField]=useState<Field>('Tous')
  const historyVersion=useRef(0)
  useEffect(()=>{
    const revision=++historyVersion.current
    void loadLocal<string[]>('searchHistory',scope).then(saved=>{
      if(revision===historyVersion.current&&Array.isArray(saved))setHistory(saved.filter(q=>typeof q==='string').slice(0,12))
    }).catch(()=>{})
    return()=>{historyVersion.current++}
  },[scope])
  function persist(values:string[]){
    historyVersion.current++
    setHistory(values)
    void changeLocal<string[]>('searchHistory',scope,()=>values).catch(()=>{})
  }
  function choose(m:Meta){
    if(term)persist([term,...history.filter(q=>normalize(q)!==normalize(term))].slice(0,12))
    onOpen(m)
  }
  const [query, setQuery] = useState(initialQuery)
  const [remote, setRemote] = useState<{ term: string; items: Meta[]; done: boolean; failed?: boolean }>()
  const [attempt, retry] = useState(0)
  const [index, setIndex] = useState(0)
  const term = query.trim()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    setRemote(undefined)
    if (term.length < 2 || !addons.length) return
    let current = true
    const controller=new AbortController()
    const id = setTimeout(() => {
      const publish = (items: Meta[], done: boolean) => {
        if (current) setRemote({ term, items, done })
      }
      void discoveryPool(addons, term, [], undefined, 'all', true, items => publish(items, false),undefined,controller.signal)
        .then(items => publish(items, true), () => {
          if (current) setRemote({ term, items: [], done: true, failed: true })
        })
    }, 160)
    return () => { current = false; controller.abort(); clearTimeout(id) }
  }, [term, addons, attempt])
  const current = remote?.term === term ? remote : undefined
  const catalog=useMemo(()=>searchIndex(items,plugins),[items,plugins])
  const source=useMemo(()=>current?.items?.length?searchIndex([...catalog,...current.items]):catalog,[catalog,current])
  const matches=useMemo(()=>lookup(source,term,field),[term,field,source])
  const choices=useMemo(()=>groupAnimeCards(matches.map(hit=>hit.m)).slice(0,10),[matches])
  const searching = term.length >= 2 && (connecting || (!!addons.length && !current?.done))
  const failed = term.length >= 2 && (current?.failed || unavailable)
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
          if (e.key === 'Enter') { e.preventDefault(); choose(choices[active]) }
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !document.documentElement.classList.contains('tv-mode')) {
            e.preventDefault()
            setIndex((active + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length)
          }
        }} />
      <button className="icon" aria-label={t('Fermer')} onClick={onClose}><kbd>{t('Échap')}</kbd><X /></button>
    </div>
    {(term||history.length>0)&&<div className="search-fields">{fields.map(name=>
      <button key={name} aria-pressed={field===name} onClick={()=>{setField(name);setIndex(0);document.querySelector<HTMLInputElement>('.quick-search input')?.focus()}}>{t(name)}</button>)}</div>}
    {!term&&history.length>0&&<div className="saved-query"><header>{t('Recherches récentes')}<button onClick={()=>persist([])}>{t('Tout effacer')}</button></header>
      {history.map(q=><div key={q}><button onClick={()=>{setQuery(q);setIndex(0);document.querySelector<HTMLInputElement>('.quick-search input')?.focus()}}><History size={17}/>{q}</button>
      <button aria-label={t('Supprimer')+' '+q} onClick={()=>persist(history.filter(x=>x!==q))}><X size={16}/></button></div>)}</div>}
    {term && !choices.length && (!searching && failed ?
      <div role="alert" className="quick-failure">{t('Impossible de charger les catalogues. Réessayez.')}
        <button className="secondary" onClick={()=>{if(unavailable)retryProviders();retry(n=>n+1)}}>{t('Réessayer')}</button></div>
      : <p className="muted" role="status">{t(searching ? 'Recherche…' : 'Aucun résultat')}</p>)}
    <div ref={ref} id="quick-results" role="listbox" aria-label={t('Recherche rapide')}>
      {choices.map((m, i) => <button key={m.type + ':' + m.id} role="option" id={'quick-' + i}
        onFocus={()=>setIndex(i)} tabIndex={-1} aria-selected={active === i} onClick={() => choose(m)}>
        <MediaImage src={m.poster} fallback={m.background} poster />
        <span><strong>{m.name}</strong><small>{[matches.find(hit=>hit.m.id===m.id&&hit.m.type===m.type)?.why,m.releaseInfo, t(m.type === 'movie' ? 'Film' : m.type === 'anime' ? 'Anime' : 'Série')].filter(Boolean).join(' · ')}</small></span>
        {active === i && <CornerDownLeft size={17} />}
      </button>)}
    </div>
  </DialogShell>
}
