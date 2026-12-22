import { allowMotion, motionOut } from './motion'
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
  const closing = useRef(false)
  const close = useRef(onClose)
  const dismiss = () => {
    const node = ref.current
    if (closing.current) return
    if (!node || !allowMotion() || !node.matches('.source-dialog,.profile-menu,.choice-sheet')) {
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
    if (!isDesktop()) {
      dialog.showModal()
      return () => dialog.close()
    }
    const previous = document.activeElement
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
