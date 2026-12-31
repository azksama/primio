import { catalog } from './addons'
import { groupAnimeCards } from './anime-seasons'
import { sortCatalog, type CatalogSort } from './catalog-sort'
import { t } from './i18n'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { LoaderCircle } from './icons'
import { createCatalogPager, type CatalogTarget } from './catalog-pager'
import type { Meta } from './types'
import { PosterWindow } from './poster-window'
import { CardSkeleton } from './media-image'

export function Deferred({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!('IntersectionObserver' in window)) {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.at(-1)?.isIntersecting) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '300px' },
    )
    if (ref.current) observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return (
    <div ref={ref} style={{ minHeight: visible ? undefined : 160 }}>
      {visible ? (
        children
      ) : (
        <div className="poster-grid" role="status" aria-label={t('Chargement')}>
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      )}
    </div>
  )
}

export function useDebounced<T>(value: T, delay = 350) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}

export function ProgressiveList<T>({
  items,
  renderItem,
  className,
  batchSize = 24,
  hasMore = false,
  loading = false,
  error = false,
  onLoadMore,
  anchorPages = false,
}: {
  items: T[]
  renderItem: (item: T) => ReactNode
  className: string
  batchSize?: number
  hasMore?: boolean
  loading?: boolean
  error?: boolean
  anchorPages?: boolean
  onLoadMore?: () => void
}) {
  const [limit, setLimit] = useState(batchSize)
  const trigger = useRef<HTMLButtonElement>(null)
  const windowed =
    className === 'poster-grid' && items.length >= 48 && typeof ResizeObserver !== 'undefined'
  const localMore = !windowed && limit < items.length
  const more = localMore || hasMore
  const anchor = useRef<HTMLSpanElement>(null)
  const pending = useRef<number | null>(null)
  const armed = useRef(false)
  const visible = windowed ? items.length : Math.min(items.length, limit)
  const loadNext = () => {
    if (loading || pending.current !== null) return
    if (anchorPages) {
      armed.current = false
      pending.current = visible
    }
    if (localMore) setLimit((value) => value + batchSize)
    else onLoadMore?.()
  }
  useLayoutEffect(() => {
    if (loading || pending.current === null) return
    const old = pending.current
    pending.current = null
    const grid = anchor.current?.nextElementSibling
    if (!grid?.getClientRects().length || visible <= old || !old) return
    // PosterWindow commits its new bottom spacer in a layout effect. Let it
    // expand the scroll range before aligning the first newly appended row.
    const frame = requestAnimationFrame(() => {
      if (!grid.getClientRects().length) return
      const first = grid.firstElementChild
      if (!first) return
      const css = getComputedStyle(grid)
      const columns = css.gridTemplateColumns.split(' ').length
      const stride = first.getBoundingClientRect().height + (parseFloat(css.rowGap) || 0)
      const container = grid.closest<HTMLElement>('dialog, .desktop .page-slide')
      const toolbar = document.querySelector('.cinema-nav')?.getBoundingClientRect()
      const inset = container?.tagName==='DIALOG' ? container.getBoundingClientRect().top + 12
        : innerWidth >= 800 ? (toolbar?.bottom ?? 0) + 12 : 12
      const distance = grid.getBoundingClientRect().top + Math.floor(old / columns) * stride - inset
      ;(container ?? window).scrollBy({ top: distance, behavior: 'instant' })
    })
    return () => cancelAnimationFrame(frame)
  }, [loading, visible])
  useEffect(() => {
    const element = trigger.current
    if (!element || loading || error || !more || !('IntersectionObserver' in window)) return
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1)
        if (!entry?.isIntersecting) {
          if (element.getClientRects().length) armed.current = true
          return
        }
        // Never chain loads on a short, duplicate or empty page. The button
        // remains usable until the bottom has left and re-entered the viewport.
        if (anchorPages && !armed.current) return
        observer.disconnect()
        loadNext()
      },
      { rootMargin: anchorPages ? '0px' : '300px' },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [more, localMore, limit, items.length, loading, error, batchSize, anchorPages])
  const skeletons =
    loading &&
    Array.from({ length: items.length ? 3 : 6 }, (_, index) => (
      <CardSkeleton key={'loading-' + index} episode={className === 'episode-list'} />
    ))
  return (
    <>
      {anchorPages && <span hidden ref={anchor} />}
      {windowed ? (
        <PosterWindow items={items} renderItem={renderItem} loading={loading}>
          {skeletons}
        </PosterWindow>
      ) : (
        <div className={className} aria-busy={loading}>
          {items.slice(0, limit).map(renderItem)}
          {skeletons}
        </div>
      )}
      {more && (
        <button ref={trigger} className="secondary load-more" disabled={loading} onClick={loadNext}>
          {loading ? (
            <>
              <LoaderCircle className="spin" /> {t('Chargement…')}
            </>
          ) : error ? (
            t('Réessayer')
          ) : (
            t('Afficher la suite')
          )}
        </button>
      )}
    </>
  )
}

// Remount with a new key when the query, provider selection or category changes.
export function CatalogFeed({
  toolbar,
  targets,
  query,
  genre = '',
  renderItem,
  empty,
  filterItem,
  sort,
}: {
  toolbar?:(items:Meta[])=>ReactNode
  targets: CatalogTarget[]
  query: string
  genre?: string
  renderItem: (meta: Meta) => ReactNode
  empty: ReactNode
  sort?: CatalogSort
  filterItem?: (meta: Meta) => boolean
}) {
  const [state, setState] = useState({
    items: [] as Meta[],
    batches: [] as number[],
    hasMore: targets.length > 0,
    failed: false,
    loading: true,
  })
  const load = useRef<() => void>(() => {})
  useEffect(() => {
    let active = true
    let busy = false
    let initial = true
    const controller = new AbortController()
    const pager = createCatalogPager(targets, query, (addon, type, id, extra) =>
      catalog(addon, type, id, extra, true, controller.signal, 'search'), genre)
    load.current = () => {
      if (!active || busy) return
      busy = true
      const firstBatch = initial
      initial = false
      setState((s) => ({ ...s, loading: true, failed: false }))
      pager
        .load((items) => {
          if (active) setState(prev => ({ ...prev, items, batches: [items.length] }))
        })
        .then((result) => {
          if (active)
            setState((prev) => ({
              ...result,
              batches: [...(firstBatch ? [] : prev.batches), result.items.length],
              loading: false,
            }))
        })
        .finally(() => {
          busy = false
        })
    }
    load.current()
    return () => {
      active = false
      controller.abort()
    }
  }, [])
  // Keep the already visible prefix stable on append. An explicit sort
  // change re-sorts everything loaded so far, then freezes that prefix again.
  const sortedUntil = useMemo(() => state.items.length, [sort?.key, sort?.direction])
  const items = useMemo(() => {
    const groups = groupAnimeCards(filterItem ? state.items.filter(filterItem) : state.items)
    const positions = new Map(state.items.map((m, i) => [m.type + ':' + m.id, i]))
    let start = 0
    const ordered: Meta[] = []
    for (const end of state.batches) {
      if (end < sortedUntil) continue
      let i = start
      while (i < groups.length && (positions.get(groups[i].type + ':' + groups[i].id) ?? i) < end)
        i++
      ordered.push(...sortCatalog(groups.slice(start, i), sort))
      start = i
    }
    return ordered
  }, [state.items, state.batches, sort?.key, sort?.direction, filterItem])
  return (
    <>
      {toolbar?.(items)}
      {state.failed && (
        <p className="muted" role="status">
          {t('Certains catalogues sont indisponibles.')}
        </p>
      )}
      <ProgressiveList
        items={items}
        anchorPages
        renderItem={renderItem}
        className="poster-grid"
        hasMore={state.hasMore}
        loading={state.loading}
        error={state.failed}
        onLoadMore={() => load.current()}
      />
      {!state.loading &&
        !state.hasMore &&
        !(filterItem ? state.items.filter(filterItem) : state.items).length &&
        empty}
    </>
  )
}
