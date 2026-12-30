import { allowMotion, motionOut } from './motion'
import { hapticLight } from './haptics'
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { isDesktop } from './platform'

let desktopDialogs = 0

export function DialogShell({
  children,
  title,
  onClose,
  className,
}: {
  children: ReactNode
  title: string
  onClose: () => void
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // The keyboard/pointer modality changes during a dialog. Only the opening
  // input should decide whether the sheet animates into place.
  const animateEntry = useRef(allowMotion())
  const closing = useRef(false)
  const close = useRef(onClose)
  const dismiss = () => {
    const node = ref.current
    if (closing.current) return
    if (
      !node ||
      !allowMotion() ||
      !node.matches(
        '.source-dialog,.profile-menu,.choice-sheet,.episode-detail-dialog,.remote-sheet',
      )
    ) {
      close.current()
      return
    }
    closing.current = true
    const sheet = node.matches('.choice-sheet') || innerWidth < 800
    const closingStyle = sheet ? 'translateY(100%)' : 'scale(.98)'
    const current = getComputedStyle(node)
    const exit = node.animate(
      [
        { transform: current.transform, opacity: current.opacity },
        { transform: closingStyle, opacity: sheet ? 1 : 0 },
      ],
      { duration: sheet ? 150 : 115, easing: motionOut, fill: 'forwards' },
    )
    node.dataset.closing = 'true'
    exit.onfinish = () => {
      if (ref.current === node) close.current()
    }
  }
  close.current = onClose
  useEffect(() => {
    const dialog = ref.current
    if (!dialog || isDesktop()) return
    let active = false
    let dragging = false
    let startX = 0
    let startY = 0
    let startedAt = 0
    let offset = 0
    let scroller: HTMLElement | null = null
    let resetTimer: ReturnType<typeof setTimeout> | undefined
    let resetEnd: ((event: TransitionEvent) => void) | undefined

    const clearReset = () => {
      if (resetTimer !== undefined) {
        clearTimeout(resetTimer)
        resetTimer = undefined
      }
      if (resetEnd) {
        dialog.removeEventListener('transitionend', resetEnd)
        resetEnd = undefined
      }
    }
    const scrollable = (target: EventTarget | null) => {
      let node = target instanceof Element ? target : null
      while (node && node !== dialog) {
        if (node instanceof HTMLElement && node.scrollHeight > node.clientHeight + 1) return node
        node = node.parentElement
      }
      return null
    }
    const springBack = () => {
      clearReset()
      dialog.style.transition = 'transform 180ms cubic-bezier(.23,1,.32,1)'
      dialog.style.transform = ''
      const clear = () => {
        clearReset()
        dialog.style.transition = ''
        dialog.style.transform = ''
      }
      resetEnd = (event) => {
        if (event.target === dialog && event.propertyName === 'transform') clear()
      }
      dialog.addEventListener('transitionend', resetEnd)
      resetTimer = setTimeout(clear, 220)
    }
    const touchStart = (event: TouchEvent) => {
      if (innerWidth >= 800 || closing.current) return
      if (
        !dialog.matches(
          '.episode-detail-dialog,.source-dialog,.choice-sheet,.remote-sheet',
        )
      )
        return
      if (event.touches.length !== 1) return
      const touch = event.touches[0]
      active = true
      dragging = false
      offset = 0
      startX = touch.clientX
      startY = touch.clientY
      startedAt = Date.now()
      scroller = scrollable(event.target)
    }
    const touchMove = (event: TouchEvent) => {
      if (!active) return
      const touch = event.touches[0]
      if (!touch) return
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY
      if (!dragging) {
        if (dy < -8 || (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy))) {
          active = false
          return
        }
        if (dy <= 8 || dy <= Math.abs(dx) * 1.2) return
        if (scroller && scroller.scrollTop > 0) return
        dragging = true
        clearReset()
        dialog.style.transition = 'none'
        dialog.style.transform = 'translateY(0px)'
      }
      if (dy <= 0) {
        offset = 0
        dialog.style.transform = 'translateY(0px)'
        return
      }
      offset = dy
      if (event.cancelable) event.preventDefault()
      dialog.style.transition = 'none'
      dialog.style.transform = `translateY(${offset}px)`
    }
    const release = (cancelled: boolean) => {
      if (!active) return
      active = false
      if (!dragging) return
      dragging = false
      const elapsed = Math.max(1, Date.now() - startedAt)
      const velocity = offset / elapsed
      if (cancelled || !(offset > 90 || velocity > 0.55)) {
        springBack()
        return
      }
      hapticLight()
      if (closing.current) return
      closing.current = true
      const node = dialog
      const finish = () => {
        if (ref.current !== node) return
        node.style.transition = ''
        node.style.transform = ''
        close.current()
      }
      if (!allowMotion() || typeof node.animate !== 'function') {
        finish()
        return
      }
      try {
        const exit = node.animate(
          [{ transform: `translateY(${offset}px)` }, { transform: 'translateY(100%)' }],
          { duration: 160, easing: motionOut, fill: 'forwards' },
        )
        exit.onfinish = finish
      } catch {
        finish()
      }
    }
    const touchEnd = () => release(false)
    const touchCancel = () => release(true)
    dialog.addEventListener('touchstart', touchStart, { passive: true })
    dialog.addEventListener('touchmove', touchMove, { passive: false })
    dialog.addEventListener('touchend', touchEnd)
    dialog.addEventListener('touchcancel', touchCancel)
    return () => {
      clearReset()
      dialog.removeEventListener('touchstart', touchStart)
      dialog.removeEventListener('touchmove', touchMove)
      dialog.removeEventListener('touchend', touchEnd)
      dialog.removeEventListener('touchcancel', touchCancel)
    }
  }, [])
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const back = (event: Event) => {
      if ([...document.querySelectorAll('dialog[open]')].at(-1) !== dialog) return
      if (!dialog.classList.contains('choice-sheet') && dialog.querySelector('.choice-options'))
        return
      event.stopImmediatePropagation()
      event.preventDefault()
      dismiss()
    }
    window.addEventListener('primio:back', back, true)
    return () => window.removeEventListener('primio:back', back, true)
  }, [])
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const previous = document.activeElement
    if (!isDesktop()) {
      dialog.showModal()
      return () => {
        dialog.close()
        // Detached native dialogs lose the browser's automatic focus restoration.
        if (document.activeElement === document.body && previous instanceof HTMLElement &&
          (document.documentElement.classList.contains('tv-mode') || previous.matches('button[aria-haspopup="dialog"]')) &&
          previous.isConnected && !previous.closest('[inert], [hidden]')) {
          previous.focus({ preventScroll: true })
        }
      }
    }
    const workspace = document.querySelector<HTMLElement>('.desktop-workspace')
    desktopDialogs++
    if (workspace) workspace.inert = true
    const focusable = () =>
      [
        ...dialog.querySelectorAll<HTMLElement>(
          'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]',
        ),
      ].filter((node) => node.getClientRects().length > 0)
    focusable()[0]?.focus()
    const keyboard = (event: KeyboardEvent) => {
      // Async results can remove the focused button and move focus to body.
      if (
        event.defaultPrevented ||
        [...document.querySelectorAll('dialog[open]')].at(-1) !== dialog
      )
        return
      if (event.key === 'Escape') {
        event.preventDefault()
        close.current()
        return
      }
      if (event.key !== 'Tab') return
      const items = focusable(),
        first = items[0],
        last = items.at(-1)
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
    window.addEventListener('keydown', keyboard)
    return () => {
      window.removeEventListener('keydown', keyboard)
      desktopDialogs--
      if (workspace && desktopDialogs === 0) workspace.inert = false
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [])
  const dialog = (
    <dialog
      ref={ref}
      data-enter={animateEntry.current || undefined}
      className={className}
      open={isDesktop() || undefined}
      aria-label={title}
      aria-modal="true"
      onClickCapture={(event) => {
        if ((event.target as Element).closest('dialog') !== event.currentTarget) return
        if (closing.current) {
          event.preventDefault()
          event.stopPropagation()
          return
        }
        if (
          (className === 'source-dialog' &&
            (event.target as Element).closest(
              '.dialog-head > .icon, .source-confirm > .secondary',
            )) ||
          ((className === 'profile-menu' || className === 'choice-sheet') &&
            (event.target as Element).closest('.dialog-head > .icon'))
        ) {
          event.stopPropagation()
          dismiss()
        }
      }}
      onCancel={(event) => {
        event.stopPropagation()
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (!isDesktop() && event.target === event.currentTarget) dismiss()
      }}
    >
      {children}
    </dialog>
  )
  return isDesktop()
    ? createPortal(
        <div
          className="desktop-modal"
          onClick={(event) => {
            if (event.target === event.currentTarget) dismiss()
          }}
        >
          {dialog}
        </div>,
        document.body,
      )
    : dialog
}
