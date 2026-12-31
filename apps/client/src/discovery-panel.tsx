import { createPortal } from 'react-dom'
import { groupAnimeCards } from './anime-seasons'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Addon, Collection, Meta } from './types'
import {
  affinity,
  discoveryPool,
  enrichDiscovery,
  fuzzyScore,
  matchesDiscovery,
  parseDiscoveryQuery,
  type DiscoveryFilters,
} from './discovery'
import { matchesCategory } from './preferences'
import { genreLabel } from './genres'
import { t, locale } from './i18n'
import { discoveryService } from './random-discovery'
import { Choice } from './components'
import { tmdbToken } from './metadata-provider'
import { Search, X, Shuffle, SlidersHorizontal, ChevronDown, ArrowRight, LoaderCircle, Mic } from './icons'

export function DiscoveryControls({
  value,
  onChange,
}: {
  value: DiscoveryFilters
  onChange: (v: DiscoveryFilters) => void
}) {
  const [draft, setDraft] = useState<{ key: string; text: string }>()
  const numeric = (
    key: 'from' | 'to' | 'rating' | 'minutes',
    label: string,
    min: number,
    max: number,
    step = 1,
  ) => (
    <label>
      {t(label)}
      <input
        type={key === 'rating' ? 'text' : 'number'}
        inputMode={key === 'rating' ? 'decimal' : 'numeric'}
        role="spinbutton"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value[key]}
        min={min}
        max={max}
        step={step}
        value={draft?.key === key ? draft.text : value[key] ?? ''}
        placeholder="—"
        onChange={(e) => {
          const text = e.currentTarget.value
          if (!(key === 'rating' ? /^\d{0,2}([.,]\d*)?$/ : /^\d*$/).test(text)) return
          setDraft({ key, text })
          const n = Number(text.replace(',', '.'))
          if (!text || (n >= min && n <= max)) onChange({ ...value, [key]: text ? n : undefined })
        }}
        onBlur={(e) => {
          const text = e.currentTarget.value
          const n = Number(text.replace(',', '.'))
          setDraft(undefined)
          if (text && Number.isFinite(n) && (n < min || n > max))
            onChange({ ...value, [key]: Math.max(min, Math.min(max, n)) })
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') e.currentTarget.blur()
          if (key === 'rating' && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault()
            setDraft(undefined)
            const n = (value[key] ?? min) + (e.key === 'ArrowUp' ? step : -step)
            onChange({ ...value, [key]: Math.max(min, Math.min(max, n)) })
          }
        }}
      />
    </label>
  )
  return (
    <div className="discovery-controls">
      {numeric('from', 'Année minimum', 1900, 2100)}
      {numeric('to', 'Année maximum', 1900, 2100)}
      {numeric('rating', 'Note minimale', 0, 10, 0.5)}
      {numeric('minutes', 'Durée maximum (min)', 1, 600)}
      <Choice searchable separateLabel label={t('Pays')} value={value.country ?? ''}
        onChange={country => onChange({ ...value, country })}
        options={[
            ['', 'Tous'],
            ['JP', 'Japon'],
            ['KR', 'Corée du Sud'],
            ['CN', 'Chine'],
            ['US', 'États-Unis'],
            ['FR', 'France'],
            ['GB', 'Royaume-Uni'],
            ['DE', 'Allemagne'],
            ['ES', 'Espagne'],
          ].map(([v, l]) => [v, t(l)] as [string, string])} />
      <button className="secondary" onClick={() => onChange({})}>
        {t('Réinitialiser')}
      </button>
      {value.from && value.to && value.from > value.to ? (
        <p role="alert">{t('La première année doit précéder la dernière.')}</p>
      ) : null}
    </div>
  )
}

export function AdvancedFilters({ value, onChange, open, onToggle }: {
  value: DiscoveryFilters; onChange: (v: DiscoveryFilters) => void; open?: boolean; onToggle?: (open: boolean) => void
}) {
  const count = Object.values(value).filter(v => v !== undefined && v !== '').length
  if (open !== undefined) return open ? <section className="advanced-filter-panel search-filter-panel" id="advanced-search-filters" aria-label={t('Filtres avancés')}><DiscoveryControls value={value} onChange={onChange} /></section> : null
  return <details className="advanced-discover" onToggle={event => onToggle?.(event.currentTarget.open)}>
    <summary><SlidersHorizontal size={18} /><span>{t('Filtres avancés')}</span>
      {count > 0 && <span className="filter-count">{count}</span>}<ChevronDown className="dropdown-chevron" size={17} strokeWidth={2.25} />
    </summary>
    <div className="advanced-filter-panel"><DiscoveryControls value={value} onChange={onChange} /></div>
  </details>
}

export function RandomPick({ onOpen, onConfigure, accountId, filters, slot }: {
  onOpen: (m: Meta) => void; onConfigure: () => void; accountId: string
  filters: DiscoveryFilters; slot: HTMLElement | null
}) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Meta | null>(null)
  const [message, setMessage] = useState('')
  const [configured, setConfigured] = useState<boolean | null>(null)
  const recent = useRef<string[]>([])
  const invalidYears = !!(filters.from && filters.to && filters.from > filters.to)
  const draw = async () => {
    if (busy || invalidYears) return
    setBusy(true); setMessage(''); setResult(null)
    try {
      const body = Object.fromEntries(Object.entries(filters).filter(([,v]) => v !== '' && v !== undefined))
      const token = await tmdbToken(accountId)
      setConfigured(!!token)
      const data = await discoveryService(token)({
        ...body, language: locale(), exclude: recent.current.slice(-20),
      })
      setResult(data.item)
      if (data.item) recent.current = [...recent.current, data.item.id].slice(-20)
      else setMessage(t('Aucun titre ne correspond. Essayez des critères plus larges.'))
    } catch (error) {
      const code = (error as { code?: string }).code
      setMessage(t(code === 'TMDB_NOT_CONFIGURED'
        ? 'Ajoutez votre jeton TMDB pour découvrir des films et des séries.'
        : code === 'TMDB_INVALID_TOKEN'
          ? 'Votre jeton TMDB a expiré ou est invalide. Remplacez-le dans les paramètres.'
        : code === 'PROVIDER_BUSY'
          ? 'La recherche est très sollicitée. Réessayez dans un instant.'
          : 'Impossible de trouver une suggestion. Réessayez.'))
    } finally { setBusy(false) }
  }
  const drawLabel = t(busy ? 'Recherche…' : result ? 'Une autre idée' : 'Surprenez-moi')
  return <>
      <button className="random-draw" title={drawLabel} aria-label={drawLabel} disabled={busy || invalidYears} onClick={() => void draw()}>
        {busy ? <LoaderCircle className="spin" size={21} /> : <Shuffle size={21} />}
      </button>
    {slot && (message || result) && createPortal(<section className="random-pick" aria-live="polite">
    {message && <p className="discovery-message" role="status">{message}</p>}
    {configured === false && <div className="random-provider"><span>{t('Animes via AniList. Films et séries avec votre jeton TMDB.')}</span><button onClick={onConfigure}>{t('Configurer TMDB')}<ArrowRight size={15} /></button></div>}
    {result && <button className="random-result" onClick={() => onOpen(result)}>
      {result.poster && <img src={result.poster} alt="" />}
      <span><strong>{result.name}</strong>
        <small>{[result.releaseInfo, result.runtime,
          result.rating && `${result.ratingSource} ${result.rating}/10`].filter(Boolean).join(' · ')}</small>
        <span className="random-open">{t('Voir la fiche')} <ArrowRight size={16} /></span>
      </span>
    </button>}
    </section>, slot)}
  </>
}

export function SearchSuggestions({
  choice,
  category,
  filters = {},
  query,
  addons,
  library,
  collections,
  onSelect,
  onCollection,
  onOpen,
}: {
  choice: string
  category?: string
  filters?: DiscoveryFilters
  query: string
  addons: Addon[]
  library: Meta[]
  collections: Collection[]
  onSelect: (s: string) => void
  onCollection: (id: string) => void
  onOpen: (m: Meta) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(true)
  const [highlight, setHighlight] = useState(-1)
  const signature = JSON.stringify({ ...filters, ...(category ? { type: category } : {}) })
  // Compare the identity at render time. Aborting obsolete requests alone still
  // leaves the previous provider's choices on screen during the debounce.
  const request = useMemo(() => ({
    criteria: JSON.parse(signature) as DiscoveryFilters,
    suggest: query.trim().length >= 2 && !Object.keys(parseDiscoveryQuery(query).filters).length,
    query, choice, category, addons, library,
  }), [signature, query, choice, category, addons, library])
  const [result, setResult] = useState<{ request: typeof request; items: Meta[] }>()
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (!input.current?.closest('.search-completion')?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])
  useEffect(() => {
    setHighlight(-1)
    if (!request.suggest || !open) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      const publish = (items: Meta[]) => {
        if (controller.signal.aborted) return
        setResult({
          request,
          items: items
            .filter(m => fuzzyScore(m.name, request.query) > 0 && matchesDiscovery(m, request.criteria))
            .sort((a,b) => fuzzyScore(b.name, request.query) - fuzzyScore(a.name, request.query))
            .slice(0,6),
        })
      }
      void discoveryPool(request.addons, request.query, request.choice === 'all' ? request.library : [], request.category,
        request.choice, false, publish, undefined, controller.signal, 'search', request.criteria.genre)
        .then(publish, () => publish([]))
    }, 300)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [request, open])
  const choices = useMemo(() => {
    if (!open || !request.suggest) return []
    const items = result?.request === request ? result.items : []
    const source = request.choice === 'all' ? library : []
    const local = source.filter(m => fuzzyScore(m.name, query) > 0 && matchesDiscovery(m, request.criteria))
    const titles = groupAnimeCards([...new Map([...local,...items].map(m => [m.type+':'+m.id,m])).values()]).slice(0,6)
    const people = [...new Set([...source,...items].flatMap(m => [...(m.cast ?? []), ...(m.director ?? [])]))]
      .filter(p => fuzzyScore(p,query) > 0).slice(0,3)
    const lists = request.choice !== 'all' ? [] : collections.filter(c => fuzzyScore(c.name,query) > 0).slice(0,3)
    return [
      ...titles.map(m => ({ id:'title-'+m.type+'-'+m.id, name:m.name,
        label:t(matchesCategory(m, 'anime') ? 'Anime' : m.type === 'movie' ? 'Film' : 'Série'),
        choose: () => { onSelect(m.name); onOpen(m) } })),
      ...people.map(name => ({ id:'person-'+name, name, label:t('Acteurs et réalisateurs'), choose:() => onSelect(name) })),
      ...lists.map(c => ({ id:'list-'+c.id, name:c.name, label:t('Collection'), choose:() => onCollection(c.id) })),
    ]
  }, [request, result, open, library, query, collections, onSelect, onOpen, onCollection])
  const active = highlight < choices.length ? highlight : -1
  const listId = 'explorer-suggestions'
  useEffect(() => {
    if (active >= 0) root.current?.querySelectorAll('[role=option]')[active]?.scrollIntoView({block:'nearest'})
  }, [active, request])
  const change = (text: string) => {
    setHighlight(-1)
    setOpen(true)
    onSelect(text)
  }
  const choose = (index: number) => {
    setOpen(false)
    choices[index].choose()
  }
  return <>
    <div className="search-box">
      <Search />
      <input ref={input} role="combobox" autoComplete="off" aria-autocomplete="list"
        placeholder={t('Films, séries, envies…')} value={query} aria-label={t('Rechercher un titre')}
        aria-expanded={!!choices.length} aria-controls={choices.length ? listId : undefined}
        aria-activedescendant={active >= 0 ? listId + '-' + active : undefined}
        onChange={e => change(e.target.value)}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === 'Escape' && open && request.suggest) {
            e.preventDefault()
            e.stopPropagation()
            setOpen(false)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            if (active >= 0) choose(active)
            else setOpen(false)
          } else if (['ArrowDown', 'ArrowUp'].includes(e.key) && !document.documentElement.classList.contains('tv-mode')) {
            if (!open) { setOpen(true); return }
            if (!choices.length) return
            e.preventDefault()
            setHighlight(e.key === 'ArrowDown' ? (active+1)%choices.length : (active < 1 ? choices.length-1 : active-1))
          }
        }}
      />
      {query && <button className="icon" aria-label={t('Effacer la recherche')} onClick={() => change('')}><X /></button>}
      <VoiceSearch onResult={change} />
    </div>
    {choices.length > 0 && <div ref={root} className="search-suggestions"
      onKeyDown={e => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.stopPropagation()
          setOpen(false)
          input.current?.focus({preventScroll:true})
        }
      }}>
      <div id={listId} role="listbox" aria-label={t('Suggestions de recherche')}>
        {choices.map((item, index) => <button key={item.id} id={listId+'-'+index} role="option"
          aria-selected={active === index} onClick={() => choose(index)}>
          {item.name}<small>{item.label}</small>
        </button>)}
      </div>
      <button onClick={() => setOpen(false)}>{t('Fermer les suggestions')}</button>
    </div>}
  </>
}

export function UniversalSearch({
  query,
  addons,
  library,
  filters,
  renderItem,
  choice = 'all',
}: {
  query: string
  addons: Addon[]
  library: Meta[]
  filters: DiscoveryFilters
  choice?: string
  renderItem: (m: Meta) => ReactNode
}) {
  const [matches, setMatches] = useState<Meta[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false)
  const parsed = parseDiscoveryQuery(query),
    combined = {
      ...parsed.filters,
      ...Object.fromEntries(Object.entries(filters).filter(([key, value]) =>
        value !== undefined && value !== '' && (key !== 'type' || value !== 'all'),
      )),
    }
  const signature = JSON.stringify(combined)
  const items = useMemo(
    () => groupAnimeCards(matches.filter(m => matchesDiscovery(m, combined))),
    [matches, signature],
  )
  useEffect(() => {
    let active = true
    setBusy(true)
    setError(false)
    setMatches([])
    const controller=new AbortController()
    void (async () => {
      const local = choice === 'all' ? library : []
      const preview = (items: Meta[]) => {
        if (!active || parsed.similar) return
        const titles = [...new Map([...local, ...items].map(m => [m.type+':'+m.id,m])).values()]
          .filter(m => !parsed.query || fuzzyScore(m.name, parsed.query) > 0)
        if (titles.length) setMatches(titles)
      }
      preview([])
      let pool = await discoveryPool(addons, parsed.query, local, combined.type, choice, true, preview, undefined, controller.signal, 'search', combined.genre)
      if (!active) return
      const seeds = pool.filter((m) => fuzzyScore(m.name, parsed.query) > 0).slice(0, 3)
      if (parsed.similar || (parsed.query && !pool.some((m) => fuzzyScore(m.name, parsed.query) > 0)))
        pool = [...pool, ...(await discoveryPool(addons, '', [], combined.type, choice, false, undefined, undefined, controller.signal, 'search', combined.genre))]
      if (!active) return
      preview(pool)
      pool = await enrichDiscovery(addons, pool, 36, () => active, false, controller.signal, preview)
      if (!active) return
      const unique = [...new Map(pool.map((m) => [m.type + ':' + m.id, m])).values()]
      const fullSeeds = unique.filter((m) => seeds.some((s) => s.id === m.id))
      const filtered = unique.filter(
        (m) =>
          (!parsed.query || parsed.similar
            ? !parsed.similar ||
              (!seeds.some((s) => s.id === m.id) && affinity(m, fullSeeds).score > 0)
            : fuzzyScore(m.name, parsed.query) > 0 ||
              [...(m.cast ?? []), ...(m.director ?? []),...(m.characters??[]),m.universe??''].some(
                (p) => fuzzyScore(p, parsed.query) > 0,
              )),
      )
      filtered.sort((a, b) =>
        parsed.similar
          ? affinity(b, fullSeeds).score - affinity(a, fullSeeds).score
          : fuzzyScore(b.name, parsed.query) - fuzzyScore(a.name, parsed.query),
      )
      if (active) setMatches(filtered)
    })()
      .catch(() => {
        if (active) setError(true)
      })
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false;controller.abort()
    }
  }, [query, addons, library, combined.type, combined.genre, choice])
  return (
    <>
      <p className="muted">
        {t('Recherche dans les catalogues installés et les métadonnées disponibles.')}
      </p>
      {Object.keys(combined).length > 0 && (
        <p className="search-criteria">
          {[
            combined.type && t(combined.type === 'movie' ? 'Films' : combined.type === 'series' ? 'Séries' : 'Animes'),
            combined.genre && genreLabel(combined.genre),
            combined.country,
            (combined.from || combined.to) && `${combined.from ?? '…'}–${combined.to ?? '…'}`,
            combined.rating && `≥ ${combined.rating}`,
            combined.minutes && `≤ ${combined.minutes} min`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {busy && !items.length ? (
        <p role="status">{t('Recherche…')}</p>
      ) : error && !items.length ? (
        <p role="alert">{t('Impossible de charger les catalogues. Réessayez.')}</p>
      ) : items.length ? (
        (['movie', 'series', 'anime'] as const).map((type) => {
          const section = items.filter((m) => matchesCategory(m, type))
          return section.length ? (
            <section className="search-section" key={type}>
              <h2>
                {t(type === 'movie' ? 'Films' : type === 'anime' ? 'Animes' : 'Séries')}{' '}
                <small>{section.length}</small>
              </h2>
              <div className="poster-grid">{section.map(renderItem)}</div>
            </section>
          ) : null
        })
      ) : (
        <p>{t('Aucun résultat')}</p>
      )}
    </>
  )
}

export function VoiceSearch({ onResult }: { onResult: (value: string) => void }) {
  const [listening, setListening] = useState(false),
    [error, setError] = useState(''),
    current = useRef<any>(null)
  useEffect(() => () => current.current?.abort(), [])
  const start = async () => {
    if (isTauri()) {
      if (listening) return
      setListening(true)
      setError('')
      try {
        const text = await invoke<string>('voice_search', {
          language: document.documentElement.lang || 'en',
        })
        if (text) onResult(text)
      } catch {
        setError(t('Microphone indisponible ou autorisation refusée.'))
      } finally {
        setListening(false)
      }
      return
    }
    if (listening) {
      current.current?.stop()
      return
    }
    const Recognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition
    if (!Recognition) {
      setError(
        t(
          'La reconnaissance vocale n’est pas disponible sur cet appareil. Utilisez le microphone du clavier.',
        ),
      )
      return
    }
    const recognition = new Recognition()
    current.current = recognition
    recognition.lang = document.documentElement.lang || 'en'
    recognition.interimResults = false
    recognition.maxAlternatives = 1
    recognition.onresult = (e: any) => onResult(e.results[0][0].transcript)
    recognition.onend = () => setListening(false)
    recognition.onerror = () => {
      setListening(false)
      setError(t('Microphone indisponible ou autorisation refusée.'))
    }
    setError('')
    try {
      recognition.start()
      setListening(true)
    } catch {
      setListening(false)
    }
  }
  return (
    <div className="voice-search inline-voice-search">
      <button
        className="icon search-microphone"
        type="button"
        aria-label={t(listening ? 'Écoute en cours…' : 'Recherche vocale')}
        title={t(listening ? 'Écoute en cours…' : 'Recherche vocale')}
        aria-pressed={listening}
        disabled={isTauri() && listening}
        onClick={() => void start()}
      >
        {listening ? <LoaderCircle size={20} className="spin" /> : <Mic size={20} />}
      </button>
      {error && <p role="status">{error}</p>}
    </div>
  )
}
