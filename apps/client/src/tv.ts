/// <reference types="vite/client" />
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'

export function useTvMode(mode = 'auto') {
  const [device, setDevice] = useState(false)
  const enabled = mode === 'on' || (mode === 'auto' && device)
  useEffect(() => {
    if (mode !== 'auto' || !isTauri()) return
    let live = true
    void invoke<boolean>('tv_device')
      .then((value) => {
        if (live) setDevice(value === true)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [mode])
  useLayoutEffect(() => {
    if (!enabled) return
    document.documentElement.classList.add('tv-mode')
    void import('./television.css')
    return () => document.documentElement.classList.remove('tv-mode')
  }, [enabled])
  return enabled
}

const focusable =
  'button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]'
const visible = (el: HTMLElement) =>
  !el.closest('[inert],[hidden],[aria-hidden=true]') &&
  !!el.getClientRects().length &&
  getComputedStyle(el).visibility !== 'hidden'

function surface() {
  return (
    [...document.querySelectorAll<HTMLElement>('.choice-options,dialog[open]')].at(-1) ??
    document.querySelector<HTMLElement>('.profile-picker,.onboarding') ??
    document.body
  )
}
function primary(scope: HTMLElement) {
  const first = [
    ...scope.querySelectorAll<HTMLElement>(
      '.profile-grid .profile-card,.welcome .primary,.detail-play,.hero .primary,.quick-input input',
    ),
  ].find(visible)
  if (first && !first.matches(':disabled')) return first
  if (first?.matches('.hero .primary:disabled') && scope.querySelector('.skeleton-grid')) return
  return [...scope.querySelectorAll<HTMLElement>(focusable)].find(visible)
}
function move(el?: HTMLElement | null) {
  if (!el) return
  el.focus({ preventScroll: true })
  if (!el.closest('.tv-rail'))
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
}

export function spatialScore(from: DOMRect, rect: DOMRect, key: string) {
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight'
  const sign = key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1
  const dx = rect.x + rect.width / 2 - (from.x + from.width / 2)
  const dy = rect.y + rect.height / 2 - (from.y + from.height / 2)
  const distance = (horizontal ? dx : dy) * sign
  if (distance < 3) return Infinity
  const cross = Math.abs(horizontal ? dy : dx)
  const lateralGap = cross - (horizontal ? rect.height + from.height : rect.width + from.width) / 2
  const gap = Math.max(
    0,
    distance - (horizontal ? rect.width + from.width : rect.height + from.height) / 2,
  )
  // Prefer elements in the same row/column without penalizing large thumbnails.
  return gap + distance * 0.12 + cross * 0.65 + Math.max(0, lateralGap + 2) * 4
}

export function useTvFocus(enabled: boolean, screen: string) {
  const positions = useRef(new Map<string, HTMLElement>())
  useLayoutEffect(() => {
    if (!enabled) return
    const saved = positions.current
    const waitingForPanel = (scope: HTMLElement) =>
      scope === document.body && (screen === 'welcome' || screen === 'profiles')
    const restore = () => {
      const scope = surface(),
        old = saved.get(screen)
      // The welcome and profile surfaces can arrive after the underlying home.
      if (waitingForPanel(scope)) return
      if (
        scope !== document.body &&
        document.activeElement !== scope &&
        scope.contains(document.activeElement)
      )
        return
      move(
        old && scope.contains(old) && !old.matches(':disabled') && visible(old)
          ? old
          : primary(scope),
      )
    }
    // Resolve lazy surfaces once, without walking the catalogue for each mutation.
    let frame = 0
    function scheduleRestore() {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (waitingForPanel(surface())) return
        restore()
        if (document.activeElement !== document.body) observer.disconnect()
      })
    }
    const observer = new MutationObserver(scheduleRestore)
    scheduleRestore()
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['disabled', 'inert'],
      childList: true,
    })
    const focus = (event: FocusEvent) => {
      const element = event.target
      if (!(element instanceof HTMLElement) || element.closest('.tv-rail,dialog,.choice-options'))
        return
      saved.delete(screen)
      saved.set(screen, element)
      if (saved.size > 16) saved.delete(saved.keys().next().value!)
    }
    const onKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.isComposing
      )
        return
      const scope = surface(),
        active = document.activeElement as HTMLElement
      const key = event.key
      if (key === 'Escape' && scope.tagName !== 'DIALOG') {
        event.preventDefault()
        window.dispatchEvent(new Event('primio:back', { cancelable: true }))
        return
      }
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return
      // Keep native controls editable, but give each one an exit on the
      // perpendicular axis. A closed select opens with the remote's OK key.
      const horizontal = key === 'ArrowLeft' || key === 'ArrowRight'
      if (
        active?.matches('[role=slider],input[type=range]') &&
        horizontal !== (active.getAttribute('aria-orientation') === 'vertical')
      )
        return
      if (
        horizontal &&
        active?.matches('input:not([type=range]):not([type=checkbox]):not([type=radio]),textarea')
      )
        return
      event.preventDefault()
      if (!active || active === document.body || !scope.contains(active) || !visible(active)) {
        restore()
        return
      }
      const rail = active.closest('.tv-rail')
      if (rail && key === 'ArrowRight') {
        restore()
        return
      }
      if (rail && key === 'ArrowLeft') return
      const rect = active.getBoundingClientRect()
      let best: HTMLElement | undefined,
        score = Infinity
      for (const node of (rail ?? scope).querySelectorAll<HTMLElement>(focusable)) {
        if (node === active || (!rail && node.closest('.tv-rail')) || !visible(node)) continue
        const r = node.getBoundingClientRect()
        // A horizontally scrolled row must not capture up/down behind the rail.
        if (
          !rail &&
          (key === 'ArrowDown' || key === 'ArrowUp') &&
          (r.right < innerWidth * 0.09 || r.left > innerWidth * 0.97)
        )
          continue
        const next = spatialScore(rect, r, key)
        if (next < score) {
          score = next
          best = node
        }
      }
      if (
        !rail &&
        key === 'ArrowLeft' &&
        scope === document.body &&
        (!best || (score > innerWidth * 0.16 && rect.left < innerWidth * 0.16))
      ) {
        move(
          document.querySelector<HTMLElement>('.tv-rail [aria-current=page]') ??
            document.querySelector<HTMLElement>('.tv-rail [data-tv-home]'),
        )
      } else move(best)
    }
    document.addEventListener('focusin', focus)
    document.addEventListener('keydown', onKey)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      document.removeEventListener('focusin', focus)
      document.removeEventListener('keydown', onKey)
    }
  }, [enabled, screen])
  useEffect(() => () => positions.current.clear(), [])
}
