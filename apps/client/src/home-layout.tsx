import { useState, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { catalog, metadata, mergeMetadata } from './addons'
import { catalogTargets, type CatalogTarget } from './catalog-pager'
import { groupAnimeCards } from './anime-seasons'
import { isAnime, isJapaneseAnimation, needsAnimeMetadata } from './preferences'
import { AddonIcon } from './components'
import { ArrowDown, ArrowUp, Plus, Search, SlidersHorizontal } from 'lucide-react'
import { ArrowLeft, Check, ChevronRight, CircleMinus, CirclePlay, Clapperboard, Compass, GripVertical, House, Layers, LayoutGrid, PanelTop, Pencil, RotateCcw, Sparkles, Tv } from 'lucide-react'
import { MediaImage } from './media-image'
import { Dialog } from './app-ui'
import { t } from './i18n'
import type { Addon, Meta, Settings } from './types'

export type RowChoice = { id: string; title?: string; hidden: boolean; banner: boolean }
type Row = RowChoice & { label: string; source?: CatalogTarget }

// Only an opaque catalog identifier is synced, never an install URL or its configuration.
function catalogId(target: CatalogTarget) {
  const { addon, catalog } = target
  let code = 2166136261
  for (const c of JSON.stringify([addon.manifest.id, catalog.type, catalog.id]))
    code = Math.imul(code ^ c.charCodeAt(0), 16777619)
  return 'catalog-' + (code >>> 0).toString(36)
}
function catalogKind({ catalog, anime }: CatalogTarget) {
  if (anime) return t('Animes')
  if (catalog.type === 'movie') return t('Films')
  if (catalog.type === 'series') return t('Séries')
  return catalog.type
}

export function homeRows(addons: Addon[], saved: Settings['homeRows']): Row[] {
  const choices = new Map<string, Row>()
  for (const [id, label] of [
    ['resume', t('Continuer à regarder')],
    ['discover', t('À découvrir')],
    ['movie', t('Films pour vous')],
    ['series', t('Séries pour vous')],
    ['anime', t('Animes pour vous')],
    ['plugins', t('Vos espaces')],
  ])
    choices.set(id, { id, label, hidden: false, banner: false })
  for (const source of catalogTargets(addons, 'all', 'all', '')) {
    const id = catalogId(source)
    if (choices.has(id)) continue
    const { catalog: c, addon } = source
    const kind = catalogKind(source)
    choices.set(id, {
      id,
      label: [c.name || c.id, kind, addon.manifest.name].join(' · '),
      source,
      hidden: true,
      banner: false,
    })
  }
  const rows: Row[] = []
  for (const choice of saved ?? []) {
    const row = choices.get(choice.id)
    if (!row) continue
    rows.push({
      ...row,
      title: choice.title,
      banner: !!row.source && choice.banner,
      hidden: choice.hidden,
    })
    choices.delete(row.id)
  }
  return [...rows, ...choices.values()]
}

export function useHomeRows(
  addons: Addon[],
  prefs: Settings['homeRows'],
  enabled: boolean,
  language: string,
) {
  const rows = useMemo(() => homeRows(addons, prefs), [addons, prefs, language])
  const [results, setResults] = useState<Map<string, Meta[]>>(new Map())
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let active = true
    const queue = rows
      .filter((r) => r.source && (!r.hidden || r.banner))
      .sort((a, b) => Number(b.banner) - Number(a.banner))
    setResults(new Map())
    async function worker() {
      while (active && queue.length) {
        const { id, source, banner } = queue.shift()!
        if (!source) continue
        const { addon, catalog: c, anime } = source
        const items = await catalog(addon, c.type, c.id, undefined, !!anime).catch(() => [])
        if (!active) return
        const list = items
          .slice(0, 30)
          .map((m) => (anime ? { ...m, category: 'anime' as const } : m))
        setResults((prev) => new Map(prev).set(id, list))
        if (banner && !list.some((m) => !isAnime(m) || isJapaneseAnimation(m)))
          await enrich(id, list)
      }
    }
    // Some catalog previews lack the origin or genres provided by /meta.
    // Keep the shelf usable and never block the automatic banner on a slow provider.
    async function enrich(id: string, list: Meta[]) {
      let verified = 0
      for (const candidate of list.filter(needsAnimeMetadata).slice(0, 6)) {
        if (!active) return
        const detail = await metadata(addons, candidate, { verifyOrigin: true }).catch(
          () => undefined,
        )
        if (!active) return
        if (!detail) continue
        const full = mergeMetadata(
          { ...detail, id: candidate.id, type: candidate.type, category: 'anime' },
          candidate,
        )
        if (!isJapaneseAnimation(full)) continue
        setResults((prev) =>
          new Map(prev).set(
            id,
            (prev.get(id) ?? list).map((item) => (item === candidate ? full : item)),
          ),
        )
        if (++verified === 4) break
      }
    }
    for (let i = 0; i < 3; i++) void worker()
    return () => {
      active = false
    }
  }, [rows, enabled, retry])
  const featured = useMemo(
    () => rows.filter((r) => r.banner).map((r) => results.get(r.id) ?? []),
    [rows, results],
  )
  return { rows, results, featured, retry: () => setRetry((n) => n + 1) }
}

export function CatalogShelf({
  title,
  items,
  poster,
  more,
  retry,
}: {
  title: string
  items?: Meta[]
  poster: (m: Meta) => ReactNode
  more: () => void
  retry: () => void
}) {
  return (
    <section className="shelf">
      <div className="section-head">
        <h2>{title}</h2>
        <button onClick={more}>{t('Tout voir')}</button>
      </div>
      {!items ? (
        <p className="muted">{t('Chargement…')}</p>
      ) : items.length ? (
        <div className="poster-rail">
          {groupAnimeCards([...new Map(items.map((m) => [m.type + ':' + m.id, m])).values()])
            .slice(0, 12)
            .map(poster)}
        </div>
      ) : (
        <button className="secondary" onClick={retry}>
          {t('Réessayer')}
        </button>
      )}
    </section>
  )
}

const activeRow = (row: Row) => !row.hidden || row.banner

// A position counts visible shelves only. Banner-only and inactive catalogs
// don't consume a position, even for a profile saved by an older client.
export function moveShelf(rows: Row[], id: string, position: number) {
  const visible = rows.filter((r) => !r.hidden)
  const from = visible.findIndex((r) => r.id === id)
  if (from < 0 || !Number.isInteger(position)) return rows
  const to = Math.max(0, Math.min(visible.length - 1, position - 1))
  if (from === to) return rows
  visible.splice(to, 0, ...visible.splice(from, 1))
  return [...visible, ...rows.filter((r) => r.hidden)]
}

function ShelfPosition({
  row,
  number,
  count,
  move,
}: {
  row: Row
  number: number
  count: number
  move: (position: number) => void
}) {
  const [text, setText] = useState<string>()
  return (
    <input
      className="home-position"
      type="number"
      min={1}
      max={count}
      inputMode="numeric"
      aria-label={t('Position') + ' · ' + (row.title || row.label)}
      value={text ?? number}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text?.trim()) move(Number(text))
        setText(undefined)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        }
        if (e.key === 'Escape' && text !== undefined) {
          e.preventDefault()
          e.stopPropagation()
          setText(undefined)
        }
      }}
    />
  )
}

function AddSection({
  rows,
  add,
  close,
}: {
  rows: Row[]
  add: (row: Row) => void
  close: () => void
}) {
  const [query, setQuery] = useState('')
  const groups = new Map<Addon | undefined, Row[]>()
  const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const match = normalize(query.trim())
  for (const row of rows) {
    if (activeRow(row)) continue
    const addon = row.source?.addon
    if (
      !normalize([row.title, row.label, addon?.manifest.name ?? 'Primio'].join(' ')).includes(match)
    )
      continue
    if (!groups.has(addon)) groups.set(addon, [])
    groups.get(addon)!.push(row)
  }
  const sorted = [...groups].sort(([a], [b]) =>
    !a ? -1 : !b ? 1 : a.manifest.name.localeCompare(b.manifest.name),
  )
  return (
    <Dialog title={t('Ajouter une section')} className="home-editor home-picker" onClose={close}>
      <label className="home-search">
        <Search size={18} />
        <input
          type="search"
          aria-label={t('Rechercher')}
          placeholder={t('Section ou addon')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="home-order">
        {!sorted.length && <p className="muted">{t('Aucun résultat')}</p>}
        {sorted.map(([addon, entries]) => (
          <section className="home-group" key={entries[0].id}>
            <h3>
              {addon ? (
                <AddonIcon key={addon.manifest.logo} logo={addon.manifest.logo} />
              ) : (
                <img src="/brand/mark.svg" alt="" width="26" height="26" />
              )}
              {addon?.manifest.name ?? 'Primio'}
            </h3>
            {entries.map((row) => (
              <button type="button" className="home-add-row" key={row.id} onClick={() => add(row)}>
                <span>
                  {row.title || row.source?.catalog.name || row.source?.catalog.id || row.label}
                  {row.source && <small>{catalogKind(row.source)}</small>}
                </span>
                <Plus size={19} />
              </button>
            ))}
          </section>
        ))}
      </div>
    </Dialog>
  )
}

const sectionIcons: Record<string, typeof Layers> = {
  resume: CirclePlay, discover: Compass, movie: Clapperboard, series: Tv, anime: Sparkles, plugins: LayoutGrid,
}
function EditSections({ addons, settings, previews, save, close }: EditorProps & { close: () => void }) {
  const [draft, setDraft] = useState(() =>
    homeRows(addons, settings.homeRows).map((row) =>
      row.id === 'resume' ? { ...row, hidden: !settings.showContinue } : row,
    ),
  )
  const [selected, select] = useState<string>()
  const [detail, showDetail] = useState(false)
  const drag = useRef<string | null>(null)
  const saved = useRef(settings.homeRows ?? [])
  const [picker, setPicker] = useState(false)
  useEffect(() => {
    setDraft((rows) => homeRows(addons, [...rows, ...saved.current]))
  }, [addons])
  const list = useRef<HTMLDivElement>(null)
  const visible = draft.filter((row) => !row.hidden)
  const active = [...visible, ...draft.filter((row) => row.hidden && row.banner)]
  const reveal = (id: string) =>
    requestAnimationFrame(() => {
      const row = list.current?.querySelector<HTMLElement>('[data-shelf="' + id + '"]')
      if (!row) return
      row.scrollIntoView({ block: 'nearest' })
      if (!row.contains(document.activeElement)) row.focus({ preventScroll: true })
    })
  function change(id: string, patch: Partial<Row>) {
    setDraft((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }
  function move(id: string, position: number) {
    setDraft((rows) => moveShelf(rows, id, position))
    reveal(id)
  }
  function add(row: Row) {
    setDraft((rows) => [...rows.filter((r) => r.id !== row.id), { ...row, hidden: false }])
    setPicker(false)
    select(row.id)
    showDetail(true)
    reveal(row.id)
  }
  function commit() {
    const known = new Set(draft.map((r) => r.id))
    const previous = settings.homeRows?.filter((r) => !known.has(r.id)) ?? []
    const choices = draft.filter((row) => activeRow(row) || !row.source)
    const renamed = draft.filter((row) => !activeRow(row) && row.source && row.title?.trim())
    save(
      [...choices, ...previous, ...renamed].slice(0, 200).map(({ id, title, banner, hidden }) => ({
        id,
        title: title?.trim() || undefined,
        banner,
        hidden,
      })),
    )
    close()
  }
  const row = active.find(r => r.id === selected) ?? active[0]
  const number = visible.indexOf(row) + 1
  const label = (r: Row) => r.source?.catalog.name || r.source?.catalog.id || r.label
  const Icon = row && (sectionIcons[row.id] ?? Layers)
  const [sample, setSample] = useState<{id:string;meta:Meta}>()
  const art = previews.get(row?.id)?.find(m => m.background || m.poster) ?? (sample?.id===row?.id ? sample?.meta : undefined)
  const source = row?.source
  useEffect(() => {
    if (!source || art || !row || !navigator.onLine) return
    let active = true
    const timer = setTimeout(() => {
      const {addon, catalog: c, anime} = source
      void catalog(addon, c.type, c.id, undefined, !!anime).then(items => {
        const meta = items.find(item => item.background || item.poster)
        if (active && meta) setSample({id:row.id,meta})
      }, () => {})
    }, 250)
    return () => {active=false;clearTimeout(timer)}
  }, [source, row?.id, art])
  const back = () => { showDetail(false); if (row) reveal(row.id) }
  const remove = () => {
    change(row.id, {hidden:true, banner:false})
    showDetail(false)
    select(undefined)
  }
  return (
    <Dialog title={t('Personnaliser l’accueil')} className="home-editor sections-editor"
      onClose={() => detail && matchMedia('(max-width:799px)').matches ? back() : close()}>
      <div className="sections-panels" data-detail={detail && !!row}>
        <div className="sections-list">
          <div className="home-toolbar">
            <strong>{t('Mes sections')} <b>{active.length}</b></strong>
            <button className="home-add" disabled={active.length === draft.length ||
              draft.filter(r => !r.source || activeRow(r)).length >= 200} onClick={() => setPicker(true)}>
              <Plus size={18}/>{t('Ajouter une section')}
            </button>
          </div>
          <div className="home-order" ref={list}>
            {!active.length && <p className="muted">{t('Aucune section active')}</p>}
            {active.map((item, i) => {
              const Kind = sectionIcons[item.id] ?? Layers
              return <button key={item.id} className="section-item" data-shelf={item.id} data-banner-only={item.hidden}
                aria-pressed={item===row} onClick={()=>{select(item.id);showDetail(true)}}
                draggable={!item.hidden}
                onDragStart={e=>{drag.current=item.id; e.dataTransfer.effectAllowed='move'; e.dataTransfer.setData('text/plain',item.id)}}
                onDragOver={e=>{if(drag.current&&!item.hidden)e.preventDefault()}}
                onDrop={e=>{
                  if(!drag.current||item.hidden)return
                  e.preventDefault()
                  select(drag.current)
                  move(drag.current,i+1)
                  drag.current=null
                }}
                onDragEnd={()=>{drag.current=null}}>
                <GripVertical size={18}/><small>{item.hidden?'–':i+1}</small><Kind size={22}/>
                <strong>{item.title?.trim() || label(item)}</strong>
                {item.banner && <span><PanelTop size={16}/>{t('Bannière')}</span>}<ChevronRight size={17}/>
              </button>
            })}
          </div>
        </div>
        {row && <div className="section-detail" key={row.id}>
          <button className="section-back" onClick={back}><ArrowLeft size={18}/>{t('Mes sections')}</button>
          <div className="section-art">
            {art && <MediaImage src={art.background || art.poster} fallback={art.poster}/>}
            <strong><Icon size={21}/>{row.source ? row.source.addon.manifest.name+' · '+catalogKind(row.source) : row.label}</strong>
          </div>
          <div className="section-fields">
            <label>{t('Nom de la section')}
              <span><input type="text" maxLength={70} value={row.title ?? ''} placeholder={label(row)}
                onChange={e=>change(row.id,{title:e.target.value})}/><Pencil size={17}/></span>
            </label>
            {!row.hidden && <div>{t('Position')}
              <span>
                <ShelfPosition row={row} number={number} count={visible.length} move={n=>move(row.id,n)}/>
                <button className="icon" aria-label={t('Monter')} disabled={number===1} onClick={()=>move(row.id,number-1)}><ArrowUp/></button>
                <button className="icon" aria-label={t('Descendre')} disabled={number===visible.length} onClick={()=>move(row.id,number+1)}><ArrowDown/></button>
              </span>
            </div>}
          </div>
          {row.source && <>
            <label className="section-switch"><House/><span>{t('Accueil')}<small>{t('Afficher la rangée à la position choisie.')}</small></span>
              <input type="checkbox" role="switch" checked={!row.hidden} disabled={!row.banner}
                onChange={()=>change(row.id,{hidden:!row.hidden})}/></label>
            <label className="section-switch"><PanelTop/><span>{t('Bannière')}<small>{t('Proposer ces titres en haut de l’accueil.')}</small></span>
              <input type="checkbox" role="switch" checked={row.banner}
                onChange={()=>change(row.id,{banner:!row.banner,hidden:false})}/></label>
          </>}
          <button className="home-remove" onClick={remove}><CircleMinus size={19}/>{t('Retirer la section')}</button>
        </div>}
      </div>
      <div className="home-save">
        <button
          className="secondary"
          onClick={() => {
            select(undefined)
            showDetail(false)
            setDraft(homeRows(addons, []))
            list.current?.scrollTo(0, 0)
          }}
        >
          <RotateCcw size={18}/>{t('Réinitialiser')}
        </button>
        <button className="section-cancel" onClick={close}>{t('Annuler')}</button>
        <button className="primary" onClick={commit}>
          <Check size={18}/>{t('Enregistrer')}
        </button>
      </div>
      {picker && <AddSection rows={draft} close={() => setPicker(false)} add={add} />}
    </Dialog>
  )
}

type EditorProps = { previews: Map<string, Meta[]>; addons: Addon[]; settings: Settings; save: (rows: RowChoice[]) => void }
export function HomeEditor(props: EditorProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="home-customize secondary" onClick={() => setOpen(true)}>
        <SlidersHorizontal size={17} />
        {t('Personnaliser l’accueil')}
      </button>
      {open && <EditSections {...props} close={() => setOpen(false)} />}
    </>
  )
}
