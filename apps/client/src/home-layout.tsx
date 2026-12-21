import { useState, useEffect, useMemo, type ReactNode } from 'react'
import { catalog } from './addons'
import { catalogTargets, type CatalogTarget } from './catalog-pager'
import { groupAnimeCards } from './anime-seasons'
import { ArrowDown, ArrowUp, SlidersHorizontal } from './icons'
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
    if (choices.has(id) || choices.size >= 150) continue
    const { catalog: c, addon } = source
    const kind =
      c.type === 'movie'
        ? t('Films')
        : source.anime
          ? t('Animes')
          : c.type === 'series'
            ? t('Séries')
            : c.type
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
    const queue = rows.filter((r) => r.source && (!r.hidden || r.banner))
    setResults(new Map())
    async function worker() {
      while (active && queue.length) {
        const { id, source } = queue.shift()!
        if (!source) continue
        const { addon, catalog: c, anime } = source
        const items = await catalog(addon, c.type, c.id).catch(() => [])
        if (!active) return
        const list = items
          .slice(0, 30)
          .map((m) => (anime ? { ...m, category: 'anime' as const } : m))
        setResults((prev) => new Map(prev).set(id, list))
      }
    }
    for (let i = 0; i < 3; i++) void worker()
    return () => {
      active = false
    }
  }, [rows, enabled, retry])
  const featured = useMemo(
    () => rows.filter((r) => r.banner).flatMap((r) => results.get(r.id) ?? []),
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

export function HomeEditor({
  addons,
  settings,
  save,
}: {
  addons: Addon[]
  settings: Settings
  save: (rows: RowChoice[]) => void
}) {
  const [draft, setDraft] = useState<Row[]>()
  function change(index: number, patch: Partial<Row>) {
    setDraft((rows) => rows?.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }
  function move(index: number, delta: number) {
    const rows = draft!.slice()
    rows.splice(index + delta, 0, ...rows.splice(index, 1))
    setDraft(rows)
  }
  const close = () => setDraft(undefined)
  return (
    <>
      <button
        className="home-customize secondary"
        onClick={() =>
          setDraft(
            homeRows(addons, settings.homeRows).map((row) =>
              row.id === 'resume' ? { ...row, hidden: !settings.showContinue } : row,
            ),
          )
        }
      >
        <SlidersHorizontal size={17} />
        {t('Personnaliser l’accueil')}
      </button>
      {draft && (
        <Dialog title={t('Personnaliser l’accueil')} className="home-editor" onClose={close}>
          <p className="muted">
            {t(
              'Choisissez les rangées et les catalogues de la bannière. Sans sélection, la bannière reste automatique.',
            )}
          </p>
          <div className="home-order">
            {draft.map((row, i) => (
              <div key={row.id} className="home-order-row" data-hidden={row.hidden}>
                <input
                  type="checkbox"
                  aria-label={row.label}
                  checked={!row.hidden}
                  onChange={() => change(i, { hidden: !row.hidden })}
                />
                <input
                  type="text"
                  aria-label={t('Nom') + ' · ' + row.label}
                  maxLength={70}
                  value={row.title ?? ''}
                  onChange={(e) => change(i, { title: e.target.value })}
                  placeholder={row.source?.catalog.name || row.label}
                />
                <button
                  className="icon"
                  aria-label={t('Monter') + ' · ' + row.label}
                  disabled={!i}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp size={18} />
                </button>
                <button
                  className="icon"
                  aria-label={t('Descendre') + ' · ' + row.label}
                  disabled={i === draft.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown size={18} />
                </button>
                {row.source && (
                  <label>
                    <input
                      type="checkbox"
                      checked={row.banner}
                      onChange={() => change(i, { banner: !row.banner })}
                    />
                    {t('Bannière')} · {row.label}
                  </label>
                )}
              </div>
            ))}
          </div>
          <div className="home-save">
            <button className="secondary" onClick={() => setDraft(homeRows(addons, []))}>
              {t('Réinitialiser')}
            </button>
            <button
              className="primary"
              onClick={() => {
                const active = new Set(draft.map((r) => r.id))
                const previous = settings.homeRows?.filter((r) => !active.has(r.id)) ?? []
                save(
                  [
                    ...draft.map(({ id, title, banner, hidden }) => ({
                      id,
                      title: title?.trim() || undefined,
                      banner,
                      hidden,
                    })),
                    ...previous,
                  ].slice(0, 200),
                )
                close()
              }}
            >
              {t('Enregistrer')}
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}
