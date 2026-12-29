import { useEffect, useState } from 'react'
import type { Meta } from './types'

export const motionOut = 'cubic-bezier(.23,1,.32,1)'
export function allowMotion() {
  const { motion, input } = document.documentElement.dataset
  return (
    !document.documentElement.classList.contains('tv-mode') &&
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
      if (root.dataset.input !== 'keyboard') root.dataset.input = 'keyboard'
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

// Upgrade only known public backdrop URLs. Keep addon signatures and poster paths intact.
export function bannerBackdrop(url: string | undefined, width: number, saveData = false) {
  if (!url || saveData) return url
  const metahub = /^https:\/\/images\.metahub\.space\/background\/(small|medium)\/(tt\d+)\/img$/.exec(url)
  if (metahub) return url.replace('/' + metahub[1] + '/', width > 1280 ? '/large/' : '/medium/')
  const tmdb = /^https:\/\/image\.tmdb\.org\/t\/p\/w(\d+)\/[\w-]+\.(?:jpg|jpeg|png|webp)$/.exec(url)
  if (tmdb && Number(tmdb[1]) < width)
    return url.replace('/w' + tmdb[1] + '/', width > 1280 ? '/original/' : '/w1280/')
  return url
}

function heroSource(meta?: Meta) {
  const net = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  const width = Math.max(960, window.innerWidth * (window.devicePixelRatio || 1))
  const poster = meta?.poster
  const metahub = poster && /^https:\/\/images\.metahub\.space\/poster\/(?:small|medium|large)\/(tt\d+)\/img$/.exec(poster)
  const source = meta?.background || (metahub && !net?.saveData ? 'https://images.metahub.space/background/medium/' + metahub[1] + '/img' : undefined)
  return bannerBackdrop(source, width, net?.saveData) || poster
}

// Keep image, title and actions in sync. A late decode must never select an old slide.
export function useBannerImage(target: Meta | undefined, scope: string) {
  const [shown, setShown] = useState({ target, scope })
  const src = heroSource(target)
  const previous = heroSource(shown.target)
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
  const hero = swap && allowMotion() ? shown.target : target
  return { hero, artwork: heroSource(hero) }
}
