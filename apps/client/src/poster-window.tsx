import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export function posterRange(count: number, columns: number, stride: number, offset: number, height: number, forward: boolean) {
  const rows = Math.ceil(count / columns)
  const first = Math.max(0, Math.min(rows - 1, Math.floor(offset / stride) - (forward ? 2 : 4)))
  const end = Math.min(rows, Math.max(first + 1, Math.ceil((offset + height) / stride) + (forward ? 4 : 2)))
  return { start: first * columns, end: end * columns, before: first * stride, after: (rows - end) * stride }
}

// CSS determines the number of columns and the exact height, including the
// user's density, font size and label settings. Both spacers reserve full rows.
export function PosterWindow<T>({ items, renderItem, loading, children }: {
  items: T[]; renderItem: (item: T) => ReactNode; loading: boolean; children: ReactNode
}) {
  const grid = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState({ start: 0, end: 24, before: 0, after: 0 })
  useLayoutEffect(() => {
    const node = grid.current!
    const container = node.closest<HTMLElement>('dialog, .desktop .page-slide')
    const scroller = container ?? window
    let frame = 0, previous = -Infinity, forward = true, columns = 0, stride = 0
    let observed: Element | null = null
    function update() {
      frame = 0
      const first = node.firstElementChild
      if (!first || !node.getClientRects().length) return
      if (!stride || first !== observed) {
        const css = getComputedStyle(node)
        columns = css.display==='flex' ? 1 : css.gridTemplateColumns.split(' ').length
        stride = first.getBoundingClientRect().height + (parseFloat(css.rowGap) || 0)
        if (!stride) return
        if (observed !== first) {
          if (observed) observer.unobserve(observed)
          observed = first
          observer.observe(first)
        }
      }
      const offset = (container?.getBoundingClientRect().top ?? 0) - node.getBoundingClientRect().top
      if (offset !== previous) forward = offset > previous
      previous = offset
      const next = posterRange(items.length, columns, stride, offset, container?.clientHeight ?? innerHeight, forward)
      setRange(old => old.start === next.start && old.end === next.end &&
        old.before === next.before && old.after === next.after ? old : next)
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update)
    }
    const observer = new ResizeObserver(() => {
      stride = 0
      schedule()
    })
    observer.observe(node)
    if (container) observer.observe(container)
    update()
    schedule()
    scroller.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      observer.disconnect()
      scroller.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      cancelAnimationFrame(frame)
    }
  }, [items.length])
  const valid = range.start < items.length
  return (
    <div ref={grid} className="poster-grid windowed" aria-busy={loading}
      style={{ paddingTop: valid ? range.before : 0, paddingBottom: valid ? range.after : 0 }}>
      {items.slice(valid ? range.start : 0, valid ? range.end : 24).map(renderItem)}
      {range.end >= items.length && children}
    </div>
  )
}
