import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react'
import { isAndroid } from './platform'
import type { Meta } from './types'

type PreloadContextValue = {
  enabled: boolean
  mode: 'hover' | 'viewport'
  preload: (meta: Meta) => void
  unqueue: (meta: Meta) => void
  observe: (element: Element, meta: Meta) => () => void
}

const noop = () => {}
const defaultContext: PreloadContextValue = {
  enabled: false,
  mode: 'hover',
  preload: noop,
  unqueue: noop,
  observe: () => noop,
}

const DetailPreloadContext = createContext<PreloadContextValue>(defaultContext)

export function DetailPreloadProvider({
  enabled,
  preload,
  unqueue,
  children,
}: {
  enabled: boolean
  preload: (meta: Meta) => void
  unqueue: (meta: Meta) => void
  children: ReactNode
}) {
  const mode: 'hover' | 'viewport' = isAndroid() ? 'viewport' : 'hover'
  const preloadRef = useRef(preload)
  const unqueueRef = useRef(unqueue)
  const enabledRef = useRef(enabled)
  preloadRef.current = preload
  unqueueRef.current = unqueue
  enabledRef.current = enabled

  const elements = useRef(new Map<Element, Meta>())
  const observerRef = useRef<IntersectionObserver | null>(null)

  useEffect(() => {
    if (mode !== 'viewport' || !enabled || typeof IntersectionObserver === 'undefined') {
      observerRef.current?.disconnect()
      observerRef.current = null
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!enabledRef.current) return
        for (const entry of entries) {
          const meta = elements.current.get(entry.target)
          if (!meta) continue
          if (entry.isIntersecting) preloadRef.current(meta)
          else unqueueRef.current(meta)
        }
      },
      { threshold: 0.1, rootMargin: '40px' },
    )
    observerRef.current = observer
    for (const element of elements.current.keys()) observer.observe(element)
    return () => {
      observer.disconnect()
      if (observerRef.current === observer) observerRef.current = null
    }
  }, [mode, enabled])

  const observe = useCallback((element: Element, meta: Meta) => {
    elements.current.set(element, meta)
    observerRef.current?.observe(element)
    return () => {
      elements.current.delete(element)
      observerRef.current?.unobserve(element)
    }
  }, [])

  const value = useMemo<PreloadContextValue>(
    () => ({
      enabled,
      mode,
      preload: (meta) => {
        if (enabledRef.current) preloadRef.current(meta)
      },
      unqueue: (meta) => unqueueRef.current(meta),
      observe,
    }),
    [enabled, mode, observe],
  )

  return <DetailPreloadContext.Provider value={value}>{children}</DetailPreloadContext.Provider>
}

/**
 * Wires a rendered content element to detail preloading:
 * - Windows/desktop: hover intent (60 ms) or keyboard focus preloads the full sheet.
 * - Android: IntersectionObserver preloads every content currently displayed on screen.
 */
export function usePreloadTarget<T extends Element = HTMLElement>(meta?: Meta) {
  const ctx = useContext(DetailPreloadContext)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const cleanupObserver = useRef<(() => void) | undefined>(undefined)
  const metaRef = useRef(meta)
  metaRef.current = meta

  useEffect(() => {
    return () => {
      clearTimeout(hoverTimer.current)
      cleanupObserver.current?.()
      cleanupObserver.current = undefined
    }
  }, [])

  const ref = useCallback(
    (node: T | null) => {
      cleanupObserver.current?.()
      cleanupObserver.current = undefined
      if (node && ctx.mode === 'viewport' && metaRef.current) {
        cleanupObserver.current = ctx.observe(node, metaRef.current)
      }
    },
    [ctx.mode, ctx.observe, meta?.id, meta?.type],
  )

  const onPointerEnter = useCallback(() => {
    if (ctx.mode !== 'hover' || !ctx.enabled || !metaRef.current) return
    clearTimeout(hoverTimer.current)
    const target = metaRef.current
    hoverTimer.current = setTimeout(() => {
      ctx.preload(target)
    }, 60)
  }, [ctx])

  const onPointerLeave = useCallback(() => {
    clearTimeout(hoverTimer.current)
    hoverTimer.current = undefined
  }, [])

  const onFocus = useCallback(() => {
    if (ctx.mode !== 'hover' || !ctx.enabled || !metaRef.current) return
    ctx.preload(metaRef.current)
  }, [ctx])

  return { ref, onPointerEnter, onPointerLeave, onFocus }
}
