import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Maximize, Minimize, Minus, Square, Copy, X } from 'lucide-react'
import { isDesktop } from './platform'
import { t } from './i18n'

// Browser and mobile renders need no window management code.
const currentWindow = async () => (await import('@tauri-apps/api/window')).getCurrentWindow()

export function DesktopShell({ children }: { children: ReactNode }) {
  const [maximized, setMaximized] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const switching = useRef(false)
  const [error, setError] = useState('')
  const [, refreshLocale] = useState(0)
  const toggleFullscreen = useCallback(async () => {
    if (switching.current) return
    switching.current = true
    try {
      const current = await currentWindow()
      const next = !(await current.isFullscreen())
      await current.setFullscreen(next)
      setFullscreen(next)
      setError('')
    } catch {
      setError(t('Action impossible. Réessayez.'))
    } finally {
      switching.current = false
    }
  }, [])
  useEffect(() => {
    if (!isDesktop()) return
    document.documentElement.classList.add('desktop')
    let active = true
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== 'F11' || event.altKey || event.ctrlKey || event.metaKey) return
      event.preventDefault()
      if (!event.repeat) void toggleFullscreen()
    }
    window.addEventListener('keydown', keydown)
    const listener = currentWindow().then(current => {
      if (!active) return
      const update = () => {
        void current.isMaximized().then(value => { if (active) setMaximized(value) }).catch(() => {})
        void current.isFullscreen().then(value => { if (active) setFullscreen(value) }).catch(() => {})
      }
      update()
      return current.onResized(update)
    }).catch(() => {})
    const observer = new MutationObserver(() => refreshLocale((n) => n + 1))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
    return () => {
      window.removeEventListener('keydown', keydown)
      observer.disconnect()
      active = false
      void listener.then(fn => fn?.())
      document.documentElement.classList.remove('desktop')
    }
  }, [toggleFullscreen])
  if (!isDesktop()) return children
  const fullscreenLabel = t(fullscreen ? 'Quitter le plein écran' : 'Plein écran')
  const action = (fn: () => Promise<void>) => {
    void fn().catch(() => setError(t('Action impossible. Réessayez.')))
  }
  return (
    <div className="desktop-shell">
      <header className="window-bar">
        <div className="window-drag" data-tauri-drag-region />
        <div className="window-actions">
          <button type="button" className="window-fullscreen" aria-pressed={!!fullscreen}
            aria-label={fullscreenLabel} title={fullscreenLabel + ' (F11)'} aria-keyshortcuts="F11"
            onClick={toggleFullscreen}>
            {fullscreen ? <Minimize /> : <Maximize />}
          </button>
          <button
            aria-label={t('Réduire la fenêtre')}
            title={t('Réduire la fenêtre')}
            onClick={() => action(async () => (await currentWindow()).minimize())}
          >
            <Minus />
          </button>
          <button
            disabled={fullscreen}
            aria-label={t(maximized ? 'Restaurer la fenêtre' : 'Agrandir la fenêtre')}
            title={t(maximized ? 'Restaurer la fenêtre' : 'Agrandir la fenêtre')}
            onClick={() => action(async () => (await currentWindow()).toggleMaximize())}
          >
            {maximized ? <Copy /> : <Square />}
          </button>
          <button
            className="window-close"
            aria-label={t('Fermer la fenêtre')}
            title={t('Fermer la fenêtre')}
            onClick={() => action(async () => (await currentWindow()).close())}
          >
            <X />
          </button>
        </div>
      </header>
      {error && (
        <button className="window-error" role="alert" onClick={() => setError('')}>
          {error}
        </button>
      )}
      <div className="desktop-workspace">{children}</div>
    </div>
  )
}
