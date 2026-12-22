import { useEffect, useState } from 'react'
import type { Meta } from './types'

export const motionOut = 'cubic-bezier(.23,1,.32,1)'
export function allowMotion() {
  const { motion, input } = document.documentElement.dataset
  return (
    motion !== 'reduced' &&
    input !== 'keyboard' &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export function trackInput() {
  const root = document.documentElement
  window.addEventListener(
    'keydown',
    () => {
      root.dataset.input = 'keyboard'
    },
    true,
  )
  window.addEventListener(
    'pointerdown',
    () => {
      root.dataset.input = 'pointer'
    },
    true,
  )
}

// Keep image, title and actions in sync. A late decode must never select an old slide.
export function useBannerImage(target: Meta | undefined, scope: string) {
  const [shown, setShown] = useState({ target, scope })
  const src = target?.background || target?.poster
  const previous = shown.target?.background || shown.target?.poster
  const swap = shown.scope === scope && !!previous && !!src && previous !== src
  useEffect(() => {
    if (!swap || !src || !allowMotion()) {
      setShown({ target, scope })
      return
    }
    let current = true
    const next = new Image()
    next.referrerPolicy = 'no-referrer'
    next.src = src
    const finish = () => {
      if (current) setShown({ target, scope })
    }
    void next.decode().then(finish, finish)
    const timeout = setTimeout(finish, 2000)
    return () => {
      current = false
      clearTimeout(timeout)
    }
  }, [target, scope, swap, src])
  return swap && allowMotion() ? shown.target : target
}
