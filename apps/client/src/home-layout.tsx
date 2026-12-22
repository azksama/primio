import { useState, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { catalog, metadata, mergeMetadata } from './addons'
import { catalogTargets, type CatalogTarget } from './catalog-pager'
import { groupAnimeCards } from './anime-seasons'
import { isAnime, isJapaneseAnimation, needsAnimeMetadata } from './preferences'
import { AddonIcon } from './components'
import { ArrowDown, ArrowUp, Plus, Search, SlidersHorizontal, X } from './icons'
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

function EditSections({ addons, settings, save, close }: EditorProps & { close: () => void }) {
  const [draft, setDraft] = useState(() =>
    homeRows(addons, settings.homeRows).map((row) =>
      row.id === 'resume' ? { ...row, hidden: !settings.showContinue } : row,
    ),
  )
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
  return (
    <Dialog title={t('Personnaliser l’accueil')} className="home-editor" onClose={close}>
      <div className="home-toolbar">
        <p>{t('Saisissez une position ou utilisez les flèches.')}</p>
        <button
          className="home-add secondary"
          disabled={
            active.length === draft.length ||
            draft.filter((r) => !r.source || activeRow(r)).length >= 200
          }
          onClick={() => setPicker(true)}
        >
          <Plus size={17} />
          {t('Ajouter une section')}
        </button>
      </div>
      <div className="home-order" ref={list}>
        {!active.length && <p className="muted">{t('Aucune section active')}</p>}
        {active.map((row, i) => {
          const title = row.title || row.label
          const name = row.source?.addon.manifest.name
          const placeholder = row.source?.catalog.name || row.source?.catalog.id || row.label
          const bannerOnly = row.hidden
          return (
            <div
              key={row.id}
              className="home-order-row"
              tabIndex={-1}
              data-shelf={row.id}
              data-banner-only={bannerOnly}
            >
              {bannerOnly ? (
                <AddonIcon logo={row.source?.addon.manifest.logo} />
              ) : (
                <ShelfPosition
                  row={row}
                  number={i + 1}
                  count={visible.length}
                  move={(n) => move(row.id, n)}
                />
              )}
              <div className="home-row-title">
                <label className="home-name">
                  <input
                    type="text"
                    aria-label={t('Nom') + ' · ' + row.label}
                    maxLength={70}
                    value={row.title ?? ''}
                    onChange={(e) => change(row.id, { title: e.target.value })}
                    placeholder={placeholder}
                  />
                  <span aria-hidden="true">{row.title?.trim() || placeholder}</span>
                </label>
                {row.source && (
                  <small>
                    {name} · {catalogKind(row.source)}
                  </small>
                )}
              </div>
              <div className="home-row-controls">
                {!bannerOnly && (
                  <>
                    <button
                      className="icon"
                      aria-label={t('Monter') + ' · ' + title}
                      disabled={i === 0}
                      onClick={() => move(row.id, i)}
                    >
                      <ArrowUp size={18} />
                    </button>
                    <button
                      className="icon"
                      aria-label={t('Descendre') + ' · ' + title}
                      disabled={i === visible.length - 1}
                      onClick={() => move(row.id, i + 2)}
                    >
                      <ArrowDown size={18} />
                    </button>
                  </>
                )}
                <button
                  className="icon home-remove"
                  aria-label={t('Retirer') + ' · ' + title}
                  onClick={() => change(row.id, { hidden: true, banner: false })}
                >
                  <X size={17} />
                </button>
              </div>
              {row.source && (
                <div className="home-row-options">
                  {row.banner && (
                    <label>
                      <input
                        type="checkbox"
                        checked={!row.hidden}
                        onChange={() => change(row.id, { hidden: !row.hidden })}
                      />
                      {t('Accueil')}
                    </label>
                  )}
                  <label>
                    <input
                      type="checkbox"
                      checked={row.banner}
                      onChange={() => change(row.id, { banner: !row.banner })}
                    />
                    {t('Bannière')}
                  </label>
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="home-save">
        <button
          className="secondary"
          onClick={() => {
            setDraft(homeRows(addons, []))
            list.current?.scrollTo(0, 0)
          }}
        >
          {t('Réinitialiser')}
        </button>
        <button className="primary" onClick={commit}>
          {t('Enregistrer')}
        </button>
      </div>
      {picker && <AddSection rows={draft} close={() => setPicker(false)} add={add} />}
    </Dialog>
  )
}

type EditorProps = { addons: Addon[]; settings: Settings; save: (rows: RowChoice[]) => void }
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
