import { useRef, useEffect, type ReactNode } from 'react'
import { usePreloadTarget } from './detail-preload-context'
import { Check } from './icons'
import type { Meta } from './types'

export function SelectablePoster({
  children,
  label,
  meta,
  selected,
  selecting,
  onSelect,
  onOpen,
}: {
  children: ReactNode
  label: string
  meta?: Meta
  selected: boolean
  selecting: boolean
  onSelect: () => void
  onOpen: () => void
}) {
  const preload = usePreloadTarget<HTMLButtonElement>(meta)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const origin = useRef({ x: 0, y: 0 }),
    held = useRef(false)
  const cancel = () => {
    clearTimeout(timer.current)
    timer.current = undefined
  }
  useEffect(() => cancel, [])
  return (
    <button
      className={'poster selectable-poster' + (selected ? ' is-selected' : '')}
      aria-label={label}
      aria-pressed={selecting ? selected : undefined}
      {...preload}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        cancel()
        held.current = false
        origin.current = { x: e.clientX, y: e.clientY }
        timer.current = setTimeout(() => {
          held.current = true
          onSelect()
        }, 500)
      }}
      onPointerMove={(e) => {
        if (Math.hypot(e.clientX - origin.current.x, e.clientY - origin.current.y) > 10) cancel()
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onContextMenu={(e) => {
        e.preventDefault()
        cancel()
        if (!held.current) {
          held.current = true
          onSelect()
        }
      }}
      onClick={() => {
        cancel()
        if (held.current) {
          held.current = false
          return
        }
        selecting ? onSelect() : onOpen()
      }}
    >
      {children}
      {selecting && (
        <span className="poster-selection" aria-hidden="true">
          {selected && <Check size={18} />}
        </span>
      )}
    </button>
  )
}
