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
  if (!el || el === document.activeElement) return
  el.focus({ preventScroll: true })
  if (el.closest('.tv-rail')) return
  const r = el.getBoundingClientRect()
  if (
    r.top < 12 ||
    r.bottom > innerHeight - 12 ||
    r.left < innerWidth * 0.1 ||
    r.right > innerWidth * 0.95
  )
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
}

// Neighbouring cards and rail buttons are ordered. Never measure the catalogue
// for a move along a row, even when the next item is outside its scrollport.
const rowSelector = '.poster-rail,.continue-grid,.episode-list,.related-titles,.cast-list'
const insideCard = '.continue-more,.recommendation-more'
function neighbour(active: HTMLElement, row: Element, forward: boolean) {
  let item: Element | null = active
  while (item && item.parentElement !== row) item = item.parentElement
  while (item) {
    item = forward ? item.nextElementSibling : item.previousElementSibling
    if (!item) break
    const node = item.matches(focusable)
      ? (item as HTMLElement)
      : item.querySelector<HTMLElement>(focusable)
    if (node && visible(node)) return node
  }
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
    let pending: HTMLElement | undefined
    const restore = () => {
      pending = undefined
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
      const next = old && scope.contains(old) && !old.matches(':disabled') && visible(old)
        ? old
        : primary(scope)
      // A lazy tab can briefly leave only the rail focusable. Wait for the
      // visible placeholder to disappear instead of selecting Notifications.
      if (next?.closest('.tv-rail')) {
        pending = [...scope.querySelectorAll<HTMLElement>('main [data-panel-loading]')].find(visible)
        if (pending) return
      }
      move(next)
    }
    // Resolve lazy surfaces once, without walking the catalogue for each mutation.
    let frame = 0
    function scheduleRestore() {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (waitingForPanel(surface())) return
        restore()
      })
    }
    const observer = new MutationObserver(() => {
      if (
        (pending && !pending.isConnected) ||
        document.activeElement === document.body ||
        document.activeElement?.matches(':disabled,[inert]')
      )
        scheduleRestore()
    })
    scheduleRestore()
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['disabled', 'inert'],
      childList: true,
    })
    const focus = (event: FocusEvent) => {
      pending = undefined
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
      const key = event.key
      if (event.repeat && (key === 'Enter' || key === ' ')) {
        event.preventDefault()
        return
      }
      if (!key.startsWith('Arrow') && key !== 'Escape') return
      const scope = surface(),
        active = document.activeElement as HTMLElement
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
      const step = (target?: HTMLElement | null) => {
        if (!target || target === active) return
        move(target)
        if (document.activeElement === target && isTauri())
          void invoke('tv_navigation_sound', { direction: key }).catch(() => {})
      }
      const rail = active.closest('.tv-rail')
      if (rail) {
        if (key === 'ArrowRight') {
          const old = saved.get(screen)
          step(
            old && scope.contains(old) && !old.matches(':disabled') && visible(old)
              ? old
              : primary(scope),
          )
        } else if (!horizontal) step(neighbour(active, rail, key === 'ArrowDown'))
        return
      }
      const enterRail = () =>
        step(
          document.querySelector<HTMLElement>('.tv-rail [aria-current=page]') ??
            document.querySelector<HTMLElement>('.tv-rail [data-tv-home]'),
        )
      const row = active.closest(rowSelector)
      if (horizontal && row && !active.matches(insideCard)) {
        const next = neighbour(active, row, key === 'ArrowRight')
        if (next) step(next)
        else if (key === 'ArrowLeft' && scope === document.body) enterRail()
        return
      }
      const rect = active.getBoundingClientRect()
      let best: HTMLElement | undefined,
        score = Infinity
      // Skip entire distant shelves. Read styles only for viable candidates.
      const bounds = new Map<Element, DOMRect>()
      for (const node of scope.querySelectorAll<HTMLElement>(focusable)) {
        if (node === active || node.closest('.tv-rail')) continue
        const shelf = node.closest('.shelf')
        if (shelf) {
          let box = bounds.get(shelf)
          if (!box) {
            box = shelf.getBoundingClientRect()
            bounds.set(shelf, box)
          }
          if (
            !box.width ||
            box.top > rect.bottom + innerHeight ||
            box.bottom < rect.top - innerHeight
          )
            continue
        }
        const r = node.getBoundingClientRect()
        if (!r.width || !r.height) continue
        if (!horizontal && (r.right < innerWidth * 0.09 || r.left > innerWidth * 0.97)) continue
        if (
          node.matches(insideCard) &&
          !node.closest('.continue-entry,.recommendation-item')?.contains(active)
        )
          continue
        if (
          !horizontal &&
          row &&
          row.contains(node) &&
          !node.matches(insideCard) &&
          !active.matches(insideCard)
        )
          continue
        const next = spatialScore(rect, r, key)
        if (next < score && visible(node)) {
          score = next
          best = node
        }
      }
      if (
        key === 'ArrowLeft' &&
        scope === document.body &&
        (!best || (score > innerWidth * 0.16 && rect.left < innerWidth * 0.16))
      ) {
        enterRail()
      } else step(best)
    }
    const regain = () => {
      if (document.activeElement === document.body) scheduleRestore()
    }
    window.addEventListener('focus', regain)
    document.addEventListener('focusin', focus)
    document.addEventListener('keydown', onKey)
    return () => {
      observer.disconnect()
      window.removeEventListener('focus', regain)
      cancelAnimationFrame(frame)
      document.removeEventListener('focusin', focus)
      document.removeEventListener('keydown', onKey)
    }
  }, [enabled, screen])
  useEffect(() => () => positions.current.clear(), [])
}
