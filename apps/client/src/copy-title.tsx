import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { t } from './i18n'
export function CopyTitle({
  title,
  onCopied,
  onError,
}: {
  title: string
  onCopied: () => void
  onError: (e: unknown) => void
}) {
  const [expanded,setExpanded] = useState(false)
  const [clipped,setClipped] = useState(false)
  const held = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const heading = useRef<HTMLHeadingElement>(null)
  const start = useRef({ x: 0, y: 0 })
  const cancel = () => clearTimeout(timer.current)
  useEffect(() => () => clearTimeout(timer.current), [])
  useLayoutEffect(() => {
    const el = heading.current
    if (!el) return
    let width = -1
    let frame: number | undefined
    let active = true
    const fit = () => {
      frame = undefined
      width = el.clientWidth
      if (!width) return
      const compact = width < 550
      let size = title.length > 23 ? (compact ? 30 : 54) : (compact ? 60 : 100)
      const min = compact ? 24 : 38
      el.style.display = 'block'
      const overflows = () => {
        el.style.fontSize = `${size}px`
        return el.scrollHeight > parseFloat(getComputedStyle(el).lineHeight) * 2 + 2
      }
      while (overflows() && size > min) size = Math.max(min, size - 2)
      setClipped(overflows())
      el.style.removeProperty('display')
    }
    // Changing the font also changes the observed height. Finish the current
    // resize delivery before fitting again, and coalesce rapid width changes.
    const scheduleFit = () => {
      if (active && frame === undefined) frame = requestAnimationFrame(fit)
    }
    const observer = new ResizeObserver(() => {
      if (el.clientWidth !== width) scheduleFit()
    })
    fit()
    observer.observe(el)
    void document.fonts.ready.then(scheduleFit)
    return () => {
      active = false
      observer.disconnect()
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [title])
  const copy = async () => {
    cancel()
    try {
      if (isTauri()) await invoke('copy_text', { text: title })
      else await navigator.clipboard.writeText(title)
      onCopied()
    } catch (e) {
      onError(e)
    }
  }
  return (
    <h1
      ref={heading}
      className={title.length>23?'copy-title long-title':'copy-title'}
      title={title}
      data-expanded={expanded}
      aria-expanded={clipped?expanded:undefined}
      onClick={()=>{if(clipped&&!held.current)setExpanded(value=>!value)}}
      tabIndex={0}
      aria-label={title + ' · ' + t('Copier le titre')}
      onPointerDown={(e) => {
        start.current = { x: e.clientX, y: e.clientY }
        held.current = false
        timer.current = setTimeout(()=>{held.current=true;void copy()}, 600)
      }}
      onPointerMove={(e) => {
        if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) cancel()
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onContextMenu={(e) => {
        e.preventDefault()
        void copy()
      }}
      onKeyDown={(e) => {
        if (clipped && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); setExpanded(v=>!v) }
        else if (e.key === 'Enter') void copy()
      }}
    >
      {title}
    </h1>
  )
}

export function ContentLogo({ src, title }: { src?: string; title: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])
  if (!src || failed) return null
  return <img className="detail-logo" src={src} alt={title} onError={() => setFailed(true)} />
}
