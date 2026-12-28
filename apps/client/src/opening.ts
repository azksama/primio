import { isTauri } from '@tauri-apps/api/core'
import { openingPolicy } from './platform'
import './opening.css'

// Keep restoration, catalogue requests and first paint independent of the logo.
// The native claim belongs to the process, not to a profile or a React mount.
let reveal: ((skip: boolean) => void) | undefined
export function revealOpening(skip: boolean) {
  reveal?.(skip)
}

export function prepareOpening() {
  if (!isTauri() || reveal) return
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const layer = document.createElement('div')
  layer.className = 'primio-opening'
  layer.setAttribute('aria-hidden', 'true')
  const artwork = new Image()
  artwork.alt = ''
  let audio: HTMLAudioElement | undefined
  let timer = window.setTimeout(close, 1000)
  let ready = false
  let started = false
  let policy: Awaited<ReturnType<typeof openingPolicy>> | undefined

  function close(event?: Event) {
    if (event?.type === 'primio:back' ||
        (event instanceof KeyboardEvent && ['Enter', ' ', 'Escape'].includes(event.key))) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    reveal = undefined
    clearTimeout(timer)
    window.removeEventListener('keydown', close, true)
    window.removeEventListener('pointerdown', close, true)
    window.removeEventListener('primio:back', close, true)
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('pagehide', close)
    reduced.removeEventListener('change', close)
    artwork.onload = artwork.onerror = null
    audio?.pause()
    layer.remove()
  }
  function onVisibilityChange() {
    if (document.hidden) close()
    else start()
  }
  function start() {
    if (!ready || !policy || started || !layer.isConnected || document.hidden) return
    if (!policy.play || reduced.matches) return close()
    started = true
    artwork.onerror = () => close()
    artwork.onload = () => {
      clearTimeout(timer)
      timer = window.setTimeout(close, 1800)
      layer.classList.add('playing')
      if (policy?.sound) {
        audio = new Audio('/brand/ambience.mp3')
        void audio.play().catch(() => {})
      }
    }
    artwork.src = matchMedia('(orientation: portrait)').matches
      ? '/brand/ribbon-portrait.svg'
      : '/brand/ribbon-landscape.svg'
    layer.append(artwork)
  }
  reveal = skip => {
    if (skip) return close()
    ready = true
    start()
  }
  document.body.append(layer)
  window.addEventListener('pointerdown', close, true)
  window.addEventListener('keydown', close, true)
  window.addEventListener('primio:back', close, true)
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pagehide', close)
  reduced.addEventListener('change', close)
  void openingPolicy().then(value => {
    if (value?.tablet) document.documentElement.classList.add('android-tablet')
    if (!value?.play) return close()
    policy = value
    start()
  }, () => close())
}
