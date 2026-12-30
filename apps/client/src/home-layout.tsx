import { useState,useEffect,useMemo,type ReactNode } from 'react'
import { isLumio } from './lumio'
import { catalog,metadata,mergeMetadata } from './addons'
import { catalogTargets,type CatalogTarget } from './catalog-pager'
import { groupAnimeCards } from './anime-seasons'
import { isAnime,isJapaneseAnimation,needsAnimeMetadata } from './preferences'
import { t } from './i18n'
import type { Addon,Meta,Settings } from './types'

export type RowChoice = { id: string; title?: string; hidden: boolean; banner: boolean }
export type Row = RowChoice & { label: string; source?: CatalogTarget }

// Only an opaque catalog identifier is synced, never an install URL or its configuration.
function catalogId(target: CatalogTarget) {
  const { addon, catalog } = target
  let code = 2166136261
  for (const c of JSON.stringify([addon.manifest.id, catalog.type, catalog.id]))
    code = Math.imul(code ^ c.charCodeAt(0), 16777619)
  return 'catalog-' + (code >>> 0).toString(36)
}
export function catalogKind({ catalog, anime }: CatalogTarget) {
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
  if (addons.some(isLumio))
    choices.set('lumio', {id:'lumio',label:t('Collections Lumio'),hidden:false,banner:false})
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
  cached?:[string,Meta[]][],
) {
  const rows = useMemo(() => homeRows(addons, prefs), [addons, prefs, language])
  const [live, setResults] = useState<Map<string, Meta[]>>(new Map())
  const results=useMemo(()=>{
    if(!cached)return live
    const map=new Map(cached)
    live.forEach((v,k)=>{if(v.length||!map.has(k))map.set(k,v)})
    return map
  },[live,cached])
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let active = true
    const controller = new AbortController()
    const queue = rows
      .filter((r) => r.source && (!r.hidden || r.banner))
      .sort((a, b) => Number(b.banner) - Number(a.banner))
    setResults(new Map())
    async function worker() {
      while (active && queue.length) {
        const { id, source, banner } = queue.shift()!
        if (!source) continue
        const { addon, catalog: c, anime } = source
        const items = await catalog(addon, c.type, c.id, undefined, !retry, controller.signal).catch(() => [])
        if (!active) return
        const list = items
          .slice(0, 30)
          .map((m) => (anime ? { ...m, category: 'anime' as const } : m))
        setResults((prev) => new Map(prev).set(id, list))
        if (banner && !list.some((m) => !isAnime(m) || isJapaneseAnimation(m)))
          void enrich(id, list)
      }
    }
    // Some catalog previews lack the origin or genres provided by /meta.
    // Keep the shelf usable and never block the automatic banner on a slow provider.
    async function enrich(id: string, list: Meta[]) {
      let verified = 0
      for (const candidate of list.filter(needsAnimeMetadata).slice(0, 6)) {
        if (!active) return
        const detail = await metadata(addons, candidate, { verifyOrigin: true, signal: controller.signal, lane: 'prefetch' }).catch(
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
      controller.abort()
    }
  }, [rows, enabled, retry])
  const featured = useMemo(
    () => rows.filter((r) => r.banner).map((r) => results.get(r.id) ?? []),
    [rows, results],
  )
  return { rows, results, live, featured, retry: () => setRetry((n) => n + 1) }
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
