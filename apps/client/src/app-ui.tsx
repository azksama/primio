import type { ReactNode } from 'react'
import { DialogShell } from './dialog-shell'
import { Clapperboard, X } from 'lucide-react'
import { t } from './i18n'

export function Dialog({
  title,
  children,
  onClose,
  error,
  className,
}: {
  className?: string
  error?: string
  title: string
  children: ReactNode
  onClose: () => void
}) {
  const content = (
    <>
      <div className="dialog-head">
        <h2>{title}</h2>
        <button className="icon" aria-label={t('Fermer')} onClick={onClose}>
          <X />
        </button>
      </div>
      {error && (
        <p className="dialog-error" role="alert">
          {error}
        </p>
      )}
      {children}
    </>
  )
  return (
    <DialogShell title={title} onClose={onClose} className={className}>
      {className==='source-dialog'?<div className="source-scroll">{content}</div>:content}
    </DialogShell>
  )
}

export function Empty({
  title,
  children,
  action,
}: {
  title: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="empty">
      <Clapperboard />
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  )
}
