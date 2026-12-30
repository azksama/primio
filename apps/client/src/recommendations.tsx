import { ratedTitles, type PersonalRating } from './profile-media'
import { rankForProfile,hiddenByProfile } from './taste'
import { later,readTaste,useExposure,type Signal } from './taste-memory'
import { Clock3 } from 'lucide-react'
import { Why } from './taste-controls'
import { ChatPicks } from './chatgpt'
import { groupAnimeCards } from './anime-seasons'
import { t } from './i18n'
import { ThumbsDown } from './icons'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { allowMotion } from './motion'
import { collectionKey } from './library-key'
import { metadata, mergeMetadata } from './addons'
import {
  isAnimation,
  isAnime,
  isJapaneseAnimation,
  isRelatedAnime,
  needsAnimeMetadata,
  matchesCategory,
} from './preferences'
import { Deferred } from './progressive'
import { affinity, discoveryPool, enrichDiscovery } from './discovery'
import type { Addon, Meta, Progress, UserState } from './types'

// The banner and the anime shelf share one pool. Never show an unverified origin,
// even temporarily. Four workers publish independent results without a batch barrier.
export function useAnimePool(
  addons: Addon[],
  enabled: boolean,
  scope: string,
  library: Meta[],
  dismissed: string[] = [],
) {
  const [pool, setPool] = useState<{ items: Meta[]; busy: boolean; scope: string }>({
    items: [],
    busy: true,
    scope,
  })
  const excluded = JSON.stringify([...library.map(collectionKey), ...dismissed])
  useEffect(() => {
    let active = true
    setPool((old) => ({
      items: enabled && old.scope === scope && addons.length ? old.items : [],
      busy: enabled && addons.length > 0,
      scope,
    }))
    if (!enabled || !addons.length) return
    const controller = new AbortController()
    const saved = new Set(library.map(collectionKey))
    const blocked = new Set(dismissed)
    const allowed = (m: Meta) => !saved.has(collectionKey(m)) && !blocked.has(m.type + ':' + m.id)
    const verified = new Map<string, Meta>()
    const show = (items: Meta[]) => {
      if (!active) return
      for (const m of items) if (isJapaneseAnimation(m)) verified.set(collectionKey(m), m)
      if (verified.size) setPool({ items: [...verified.values()], busy: true, scope })
    }
    void (async () => {
      const checked = new Set<string>()
      let eligible = 0
      async function fill(items: Meta[]) {
        show(items)
        eligible = [...verified.values()].filter(allowed).length
        const pending = items.filter(
          (m) => allowed(m) && !checked.has(collectionKey(m)) && needsAnimeMetadata(m),
        )
        let issued = 0
        const worker = async () => {
          while (active && pending.length && eligible + issued < 12 && checked.size < 24) {
            const m = pending.shift()!
            const key = collectionKey(m)
            if (verified.has(key) || checked.has(key)) continue
            checked.add(key)
            issued++
            const detail = await metadata(addons, m, { verifyOrigin: true, lane: 'catalog', signal: controller.signal }).catch(() => undefined)
            issued--
            if (!active || !detail) continue
            const full = mergeMetadata(detail, m)
            if (!isJapaneseAnimation(full)) continue
            eligible++
            show([full])
          }
        }
        await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker))
      }
      let first: Promise<void> | undefined
      const candidates = await discoveryPool(addons, '', [], 'anime', 'all', true, (items) => {
        if (active) first = fill(items)
      }, undefined, controller.signal)
      await first
      if (active) await fill(candidates)
    })()
      .catch(() => {})
      .finally(() => {
        if (active) setPool({ items: [...verified.values()], busy: false, scope })
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [addons, enabled, scope, excluded])
  return pool.scope === scope ? pool : { items: [], busy: true, scope }
}
type Props = {
  scope:string
  animePool?: ReturnType<typeof useAnimePool>
  movies?: Meta[]
  moviesLoading?: boolean
  ratings?: PersonalRating[]
  heading?: string
  chatScope?: string
  configureChat?: () => void
  category: string
  addons: Addon[]
  library: UserState['library']
  progress: Progress[]
  dismissed: string[]
  opinions?: UserState['settings']['opinions']
  onDismiss: (m: Meta,key?:string) => void
  renderItem: (m: Meta, why?:()=>void) => ReactNode
  onExplore: () => void
}
export function Recommendations(props: Props) {
  return (
    <Deferred>
      <RecommendationShelf {...props} />
    </Deferred>
  )
}
function RecommendationShelf({
  scope,chatScope,
  configureChat,
  category,
  ratings,
  heading,
  animePool, movies, moviesLoading,
  addons,
  library,
  progress,
  dismissed,
  opinions,onDismiss,
  renderItem,
  onExplore,
}: Props) {
  const [items, setItems] = useState<Meta[]>([]),
    [seeds, setSeeds] = useState<Meta[]>([]),
    [loading, setBusy] = useState(true),
    [mood, setMood] = useState('similar')
  const [signals,remember]=useState<Signal[]>([])
  const [minutes,setMinutes]=useState(0)
  const [paused,setPaused]=useState<string>()
  const [saveError,failed]=useState(false)
  useEffect(()=>{
    let active=true
    void readTaste(scope).then(v=>{if(active)remember(v)})
    return()=>{active=false}
  },[scope])
  function postpone(key:string,delay:number){
    failed(false)
    void later(scope,key,delay).then(()=>readTaste(scope)).then(rows=>{remember(rows);setPaused(delay?key:undefined)}).catch(()=>failed(true))
  }
  const busy = animePool?.busy ?? (loading || !!moviesLoading)
  const historyKey = JSON.stringify(progress.map((p) => [p.id, p.type, p.position > 0, p.watched]))
  const libraryKey = JSON.stringify(library.map((m) => [m.type, m.id, m.name, m.category]))
  const addonKey = JSON.stringify(addons.map((a) => [a.url, a.enabled, a.manifest.version]))
  useEffect(() => {
    let active = true
    const request = new AbortController()
    setBusy(true)
    void (async () => {
      const history = [
        ...new Map(
          progress
            .filter((p) => (p.position > 0 || p.watched) && matchesCategory(p, category))
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .map((p) => [p.id, p]),
        ).values(),
      ].slice(0, 4)
      const ratingsByTitle = ratedTitles(ratings)
      const favorites = ratingsByTitle
        .filter((r) => r.score >= 7 && matchesCategory(r.meta, category))
        .map((r) => r.meta)
      const low = new Set(
        ratingsByTitle.filter((r) => r.score < 5).map((r) => collectionKey(r.meta)),
      )
      const usual = history.length
        ? history
        : library.filter((m) => matchesCategory(m, category)).slice(0, 4)
      const selected = [
        ...new Map(
          [...usual.slice(0,2), ...(opinions??[]).filter(o=>o.like&&matchesCategory(o,category)).slice(-3), ...favorites.slice(0,3), ...usual]
            .filter(m=>!low.has(collectionKey(m))&&!opinions?.some(o=>!o.like&&collectionKey(o)===collectionKey(m)))
            .map((m) => [collectionKey(m), m]),
        ).values(),
      ].slice(0, 8)
      const display = (pool: Meta[]) => {
        if (!active) return
        const seen = new Set(
          [...selected, ...library, ...ratingsByTitle.map((r) => r.meta)].map(
            (m) => m.type + ':' + m.id,
          ),
        )
        setItems(
          pool.filter((m) => {
            const key = m.type + ':' + m.id
            if (
              !(category === 'anime' ? isJapaneseAnimation(m) : matchesCategory(m, category)) ||
              seen.has(key)
            )
              return false
            seen.add(key)
            return true
          }),
        )
      }
      setSeeds(selected)
      const seedDetails = Promise.all(selected.map((m) => metadata(addons, m, { lane: 'prefetch', signal: request.signal }).catch(() => m))).then(
        (full) => {
          if (active) setSeeds(full)
        },
      )
      if (category === 'anime') return seedDetails
      // A deferred shelf may mount long after the home read completed. Reuse it
      // instead of starting another pass through the same movie providers.
      const candidates = movies ?? await discoveryPool(addons, '', [], category, 'all', true, display, undefined, request.signal)
      if (!active) return
      display(candidates)
      const enriched = await enrichDiscovery(addons, candidates, 24, () => active, false, request.signal)
      await seedDetails
      display(enriched)
    })()
      .catch(() => {})
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false
      request.abort()
    }
  }, [category, addonKey, libraryKey, historyKey, ratings, opinions, movies])
  // Resolving one episode or polling device presence shouldn't re-score every title.
  // Refresh time-sensitive preferences at most once per minute on unrelated renders.
  const minute = Math.floor(Date.now()/60000)
  const { ranked, currentMood, sharedCast } = useMemo(() => {
    const ignored = new Set(
      [...library, ...seeds, ...ratedTitles(ratings).map((r) => r.meta)].map(collectionKey),
    )
    const blocked=new Set(dismissed)
    const available = groupAnimeCards(
      (animePool?.items ?? items).filter(
        (m) => !ignored.has(collectionKey(m)) && !hiddenByProfile(m,blocked),
      ),
    )
    const sharedCast = available.some((m) =>
      m.cast?.some((actor) => seeds.some((s) => s.cast?.includes(actor))),
    )
    const currentMood = mood === 'cast' && !sharedCast ? 'similar' : mood
    const ranked = rankForProfile(available,seeds,currentMood,progress,{ratings,opinions},{signals,minutes}).slice(0,12)
    return { ranked, currentMood, sharedCast }
  }, [library, seeds, ratings, dismissed, animePool?.items, items, mood, progress, opinions, signals, minutes, minute])
  const railRef=useExposure(scope,ranked.map(v=>collectionKey(v.meta)).join('|'))
  if (!busy && !ranked.length&&!paused&&!minutes) return null
  return (
    <section className="shelf">
      <div className="section-head">
        <h2>
          {heading ||
            t(
              category === 'movie'
                ? 'Films pour vous'
                : category === 'anime'
                  ? 'Animes pour vous'
                  : 'Séries pour vous',
            )}
        </h2>
        <div className="shelf-links">
          {chatScope && configureChat && (
            <ChatPicks
              scope={chatScope}
              seeds={seeds}
              options={ranked.map((entry) => entry.meta)}
              renderItem={m=>renderItem(m)}
              configure={configureChat}
            />
          )}
          <button onClick={onExplore}>{t('Tout voir')}</button>
        </div>
      </div>
      <div className="recommendation-moods" role="group" aria-label={t('Votre envie')}>
        {[
          ['similar', 'Même ambiance'],
          ['darker', 'Plus sombre'],
          ['funnier', 'Plus drôle'],
          ['shorter', 'Plus court'],
          ['explore', 'Hors de mes habitudes'],
          ...(sharedCast ? [['cast', 'Acteurs en commun']] : []),
        ].map(([v, l]) => (
          <button key={v} aria-pressed={v === currentMood} onClick={() => setMood(v)}>
            {t(l)}
          </button>
        ))}
        <select className="time-budget" aria-label={t('Temps disponible')} value={minutes} onChange={e=>setMinutes(Number(e.target.value))}>
          <option value="0">{t('Temps disponible')}</option>
          {[25,45,60,90,120,150].map(n=><option key={n} value={n}>{n} min</option>)}
        </select>
      </div>
      {paused&&<div className="paused-pick" role="status">{t('Masqué pendant 7 jours')} <button onClick={()=>postpone(paused,0)}>{t('Annuler')}</button></div>}
      {saveError&&<span role="alert">{t('Enregistrement impossible')}</span>}
      {busy && !ranked.length ? (
        <p role="status">{t('Recherche…')}</p>
      ) : ranked.length ? (
        <div ref={railRef} className="poster-rail" aria-busy={busy}>
          {ranked.map(({ meta, reasons, evidence,match }) => (
            <div className="recommendation-item" data-taste-key={collectionKey(meta)} key={collectionKey(meta)}>
              <Why meta={meta} evidence={evidence} reasons={reasons} dismiss={key=>onDismiss(meta,key)}>
                {why=>renderItem(meta,why)}
              </Why>
              {match!=null&&<small className="taste-match">{t('{value} % d’affinité',{value:match})}</small>}
              <button className="not-now" title={t('Masquer pendant 7 jours')} onClick={()=>postpone(collectionKey(meta),7*86400000)}><Clock3 size={15}/>{t('Pas maintenant')}</button>
              {reasons.includes('Acteurs en commun') && <small>{t('Acteurs en commun')}</small>}
              <div className="recommendation-poster-actions">
                <button
                  className="recommendation-dismiss glass"
                  aria-label={t('Je ne suis pas intéressé') + ' · ' + meta.name}
                  title={t('Je ne suis pas intéressé')}
                  onClick={() => onDismiss(meta)}
                >
                  <ThumbsDown size={19} />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">{t('Aucune suggestion disponible pour le moment.')}</p>
      )}
    </section>
  )
}

const rotations = new Map<string, number>()
function rememberRotation(key: string, next: number) {
  if (rotations.size >= 100) rotations.delete(rotations.keys().next().value!)
  rotations.set(key, next + 1)
}

export function RelatedTitles({
  meta,
  addons,
  movies,
  poster,
}: {
  meta: Meta
  addons: Addon[]
  movies: Meta[]
  poster: (item: Meta) => ReactNode
}) {
  const anime = isAnime(meta)
  const [verified, setVerified] = useState<Meta[]>([])
  const [rotation] = useState(() => rotations.get(collectionKey(meta)) ?? 0)
  const limit = meta.type === 'movie' ? 12 : 2
  const key = collectionKey(meta)
  useEffect(() => rememberRotation(key, rotation), [key, rotation])
  useEffect(() => {
    if (!anime) {
      if (
        meta.type === 'movie' &&
        movies.some(
          (item) =>
            item.type === 'movie' &&
            collectionKey(item) !== key &&
            affinity(item, [meta]).score > 0,
        )
      )
        return
      let active = true
      void discoveryPool(
        addons,
        '',
        movies.filter((m) => m.type === meta.type),
        meta.type,
      )
        .then((pool) => {
          if (active) setVerified(pool)
        })
        .catch(() => {})
      return () => {
        active = false
      }
    }
    let active = true
    setVerified([])
    void (async () => {
      const [tagged, series] = await Promise.all([
        discoveryPool(addons, '', movies, 'anime'),
        discoveryPool(addons, '', [], 'series'),
      ])
      const pool = [...new Map([...series, ...tagged].map((m) => [collectionKey(m), m])).values()]
      if (!active) return
      const candidates = pool
        .filter((m) => collectionKey(m) !== key)
        .sort((a, b) => Number(isAnime(b)) - Number(isAnime(a)))
      const matches = candidates.filter(isRelatedAnime)
      setVerified(matches)
      if (matches.length >= limit * 2) return
      // Only verified entries can reach the screen, including while details load.
      const missing = candidates.filter(
        (m) => needsAnimeMetadata(m) && (isAnime(m) || !m.genres?.length || isAnimation(m)),
      )
      const full = await enrichDiscovery(addons, missing, 16, () => active, true)
      if (active) setVerified([...matches, ...full.filter(isRelatedAnime)])
    })().catch(() => {})
    return () => {
      active = false
    }
  }, [anime, key, addons, movies, limit])
  const pool = anime ? verified : verified.length ? verified : movies
  const ranked = pool
    .filter(
      (m) =>
        collectionKey(m) !== key && (anime ? isRelatedAnime(m) : matchesCategory(m, meta.type)),
    )
    .map((m) => ({ m, score: affinity(m, [meta]).score }))
    .filter((x) => anime || x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit * 3)
  const offset = ranked.length
    ? (rotation * Math.max(1, Math.min(Math.floor(limit / 2), Math.floor(ranked.length / 2)))) %
      ranked.length
    : 0
  const items = [...ranked.slice(offset), ...ranked.slice(0, offset)].map((x) => x.m)
  if (!items.length) return null
  return <RelatedRail items={items.slice(0, limit)} poster={poster} />
}

function RelatedRail({ items, poster }: { items: Meta[]; poster: (item: Meta) => ReactNode }) {
  const rail = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState({ index: 0, last: 0 })
  const geometry = useRef({ step: 0, max: 0 })
  useLayoutEffect(() => {
    const row = rail.current!
    const update = () => {
      const { step, max } = geometry.current
      const last = step ? Math.ceil((max - 1) / step) : 0
      const index = row.scrollLeft >= max - 1 ? last : step ? Math.round(row.scrollLeft / step) : 0
      setPage(old => old.index === index && old.last === last ? old : { index, last })
    }
    const measure = () => {
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0
      const unit = (row.firstElementChild?.getBoundingClientRect().width || 0) + gap
      const visible = unit ? Math.max(1, Math.floor((row.clientWidth + gap + 1) / unit)) : 1
      geometry.current = { step: visible * unit, max: Math.max(0, row.scrollWidth - row.clientWidth) }
      update()
    }
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.shiftKey || !event.deltaY || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      const { max } = geometry.current
      if (event.deltaY < 0 ? row.scrollLeft <= 0 : row.scrollLeft >= max - 1) return
      event.preventDefault()
      const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? row.clientWidth : 1
      row.scrollLeft += event.deltaY * unit
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(row)
    if (row.firstElementChild) observer.observe(row.firstElementChild)
    row.addEventListener('scroll', update, { passive: true })
    row.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      row.removeEventListener('scroll', update)
      row.removeEventListener('wheel', wheel)
    }
  }, [items.length])
  function move(delta: number) {
    const { step, max } = geometry.current
    rail.current?.scrollTo({ left: Math.min(max, (page.index + delta) * step), behavior: allowMotion() ? 'smooth' : 'instant' })
  }
  return (
    <div className="film-related">
      <div className="related-heading">
        <h3>{t('Dans le même genre')}</h3>
        {page.last > 0 && <div className="related-pager">
          <button type="button" aria-label={t('Précédent')} disabled={!page.index} onClick={() => move(-1)}><ChevronLeft size={20}/></button>
          <span aria-live="polite" aria-atomic="true">{page.index + 1} / {page.last + 1}</span>
          <button type="button" aria-label={t('Suivant')} disabled={page.index >= page.last} onClick={() => move(1)}><ChevronRight size={20}/></button>
        </div>}
      </div>
      <div className="related-titles" ref={rail}>{items.map(poster)}</div>
    </div>
  )
}
