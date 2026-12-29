import { PrivateListening } from './private-listening'
import type { Addon } from './types'
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  ChevronDown,
  Trash2,
  MonitorPlay,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { DialogShell } from './dialog-shell'
import { MediaImage } from './media-image'
import { hapticLight } from './haptics'
import { t } from './i18n'
import {
  currentDevicePlatform,
  formatTimecode,
  sendRemoteCommand,
  type RemoteCommand,
  type RemotePlayback,
} from './handoff'

export type OtherDeviceAction = 'pause' | 'close' | 'keep'

type HandoffControlsProps = {
  remote: RemotePlayback
  profileId: string
  token: string
  addons?:Addon[]
  aboveMenu?: boolean
  onResume: (remote: RemotePlayback, otherAction: OtherDeviceAction) => void
  onDismiss: (session: string) => void
}

function episodeLabel(remote: RemotePlayback) {
  const parts: string[] = []
  if (remote.season !== undefined) parts.push(`S${remote.season}`)
  if (remote.episode !== undefined) parts.push(`E${remote.episode}`)
  return parts.join(' ')
}

function progressPercent(remote: RemotePlayback) {
  if (!(remote.duration > 0)) return 0
  return Math.max(0, Math.min(100, (remote.position / remote.duration) * 100))
}

function platformLabel(platform: RemotePlayback['platform']) {
  if(platform==='tv')return t('Sur la TV')
  return platform === 'windows' ? t('Sur Windows') : t('Sur Android')
}

export function HandoffControls({
  remote,
  profileId,
  token,
  aboveMenu,addons,
  onResume,
  onDismiss,
}: HandoffControlsProps) {
  const [previewOpen, setPreviewOpen] = useState(false)
  const [choiceOpen, setChoiceOpen] = useState(false)
  const [remoteOpen, setRemoteOpen] = useState(false)
  const bubble = useRef<HTMLButtonElement>(null)
  const target = useRef<HTMLDivElement>(null)
  const press = useRef<{ id: number; x: number; y: number; offsetX: number; offsetY: number; dragged: boolean } | null>(null)
  const [anchor, setAnchor] = useState({ right: true, height: 1 })
  const [drag, setDrag] = useState<{ left: number; top: number; over: boolean } | null>(null)
  const canRemote = remote.platform === 'tv' || (remote.platform === 'windows' && currentDevicePlatform() === 'android')
  const episode = episodeLabel(remote)
  const timecode = formatTimecode(remote.position)
  const percent = progressPercent(remote)

  useEffect(() => {
    if (!previewOpen) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('.handoff-dock')) return
      setPreviewOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setPreviewOpen(false)
      bubble.current?.focus()
    }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', escape, true)
    }
  }, [previewOpen])

  const begin = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!e.isPrimary || e.button !== 0 || press.current) return
    const rect = e.currentTarget.getBoundingClientRect()
    press.current = { id:e.pointerId, x:e.clientX, y:e.clientY,
      offsetX:e.clientX-rect.left, offsetY:e.clientY-rect.top, dragged:false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  // The target stays in the layout while invisible. Check its actual circle
  // on release too, even if the pointer skipped the final move event.
  const position = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const start = press.current
    if (!start || start.id !== e.pointerId || !target.current) return
    if (!start.dragged && Math.hypot(e.clientX-start.x, e.clientY-start.y) < 6) return
    start.dragged = true
    const bounds = e.currentTarget.closest('.handoff-layer')!.getBoundingClientRect()
    const zone = target.current.getBoundingClientRect()
    const size = e.currentTarget.offsetWidth
    const maxLeft = Math.max(0, bounds.width - size)
    const maxTop = Math.max(0, bounds.height - size)
    const left = Math.min(maxLeft, Math.max(0, e.clientX-bounds.left-start.offsetX))
    const top = Math.min(maxTop, Math.max(0, e.clientY-bounds.top-start.offsetY))
    const dx = bounds.left + left + size/2 - (zone.left + zone.width/2)
    const dy = bounds.top + top + size/2 - (zone.top + zone.height/2)
    return { left, top, maxLeft, maxTop, over: Math.hypot(dx,dy) <= zone.width/2 + 8 }
  }

  const move = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const next = position(e)
    if (!next) return
    if (next.over && !drag?.over) hapticLight()
    setPreviewOpen(false)
    setDrag(next)
  }
  const end = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (press.current?.id !== e.pointerId) return
    const next = e.type === 'pointerup' ? position(e) : undefined
    press.current = null
    setDrag(null)
    if (!next) {
      if (e.type === 'pointerup') setPreviewOpen(open=>!open)
      return
    }
    setPreviewOpen(false)
    if (next.over) {
      hapticLight()
      onDismiss(remote.session)
    } else {
      setAnchor({ right:next.left >= next.maxLeft/2, height:next.top / Math.max(1,next.maxTop) })
    }
  }
  const send = (command: RemoteCommand) => {
    hapticLight()
    void sendRemoteCommand(profileId, remote.session, token, command)
  }
  const choose = (action: OtherDeviceAction) => {
    setChoiceOpen(false)
    onResume(remote, action)
  }
  const label = [t('Reprendre ici'), canRemote && t('Télécommande'), remote.name].filter(Boolean).join(' · ')
  const top = 'calc((100% - var(--bubble-size)) * ' + anchor.height + ')'

  return (
    <>
      <div className={`handoff-layer${aboveMenu ? ' above-menu' : ''}`} data-dragging-bubble={!!drag}>
        <div className="handoff-dock" data-side={anchor.right ? 'right' : 'left'}
          data-below={anchor.height < .5} data-over={!!drag?.over}
          style={drag ? {left:drag.left,top:drag.top} : {top}}>
          <button type="button" className="handoff-bubble" ref={bubble}
            aria-label={label} aria-expanded={previewOpen} title={label}
            onPointerDown={begin} onPointerMove={move} onPointerUp={end}
            onPointerCancel={end} onLostPointerCapture={end}
            onContextMenu={e=>e.preventDefault()}
            onClick={e=>{ if (e.detail === 0) setPreviewOpen(open=>!open) }}>
            <svg className="handoff-ring" viewBox="0 0 56 56" aria-hidden="true">
              <circle cx="28" cy="28" r="24"/>
              <circle cx="28" cy="28" r="24" pathLength="100" strokeDasharray={percent+' 100'}/>
            </svg>
            {previewOpen ? <ChevronDown size={23}/> : <MonitorPlay size={23}/>}
          </button>
          {previewOpen && (
            <div className="handoff-panel" role="group" aria-label={remote.name}>
              <div className="handoff-preview">
                <MediaImage src={remote.poster} className="handoff-thumb" poster />
                <div className="handoff-preview-copy">
                  <strong>{remote.name}</strong>
                  <span className="handoff-preview-meta">
                    {episode && <span>{episode}</span>}
                    <span className="handoff-time">{timecode} / {formatTimecode(remote.duration)}</span>
                  </span>
                  <span className="handoff-badge">{platformLabel(remote.platform)}</span>
                </div>
                <button type="button" className="handoff-dismiss" aria-label={t('Masquer pour cette session')}
                  title={t('Masquer pour cette session')} onClick={()=>onDismiss(remote.session)}>
                  <Trash2 size={17}/>
                </button>
              </div>
              <div className="handoff-choices">
                <button type="button" className="resume-here" onClick={()=>{setPreviewOpen(false);setChoiceOpen(true)}}>
                  <Play size={16} fill="currentColor"/><span>{t('Reprendre ici')}</span>
                </button>
                {canRemote && <button type="button" className="handoff-icon"
                  aria-label={t('Télécommande')} title={t('Télécommande')}
                  onClick={()=>{setPreviewOpen(false);setRemoteOpen(true)}}>
                  <MonitorPlay size={22}/>
                </button>}
              </div>
              <span className="handoff-progress" role="progressbar" aria-label={t('Progression du visionnage')}
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}>
                <span style={{width:percent+'%'}}/>
              </span>
            </div>
          )}
        </div>
        <div ref={target} className="handoff-target" data-over={!!drag?.over} aria-hidden="true">
          <X size={28}/><span>{t('Masquer pour cette session')}</span>
        </div>
      </div>

      {choiceOpen && (
        <DialogShell
          title={t('Reprendre ici')}
          className="handoff-choice-dialog"
          onClose={() => setChoiceOpen(false)}
        >
          <div className="handoff-dialog-head">
            <MediaImage src={remote.poster} className="handoff-thumb" poster />
            <div className="handoff-dialog-copy">
              <strong>{remote.name}</strong>
              <span>{episode ? `${episode} · ${timecode}` : timecode}</span>
            </div>
            <button
              type="button"
              className="icon handoff-dialog-close"
              aria-label={t('Fermer')}
              onClick={() => setChoiceOpen(false)}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <h2 className="handoff-question">{t('Que faire sur l’autre appareil ?')}</h2>
          <div className="handoff-actions">
            <button type="button" className="primary handoff-action" onClick={() => choose('pause')}>
              <Pause size={18} aria-hidden="true" />
              <span>{t('Mettre en pause')}</span>
            </button>
            <button
              type="button"
              className="secondary handoff-action"
              onClick={() => choose('close')}
            >
              <X size={18} aria-hidden="true" />
              <span>{t('Fermer le lecteur')}</span>
            </button>
            <button
              type="button"
              className="secondary handoff-action handoff-action-ghost"
              onClick={() => choose('keep')}
            >
              <span>{t('Laisser lire sur les deux')}</span>
            </button>
          </div>
        </DialogShell>
      )}

      {remoteOpen && canRemote && (
        <DialogShell
          title={t('Télécommande')}
          className="remote-sheet"
          onClose={() => setRemoteOpen(false)}
        >
          <div className="handoff-dialog-head">
            <MediaImage src={remote.poster} className="handoff-thumb" poster />
            <div className="handoff-dialog-copy">
              <strong>{remote.name}</strong>
              <span>{episode ? `${episode} · ${timecode}` : timecode}</span>
              <span className="remote-status" data-paused={remote.paused === true}>
                {remote.paused ? t('En pause') : t('En lecture')}
              </span>
            </div>
            <button
              type="button"
              className="icon handoff-dialog-close"
              aria-label={t('Fermer')}
              onClick={() => setRemoteOpen(false)}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <span
            className="handoff-progress remote-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(percent)}
          >
            <span style={{ width: `${percent}%` }} />
          </span>
          <div className="remote-transport">
            <button
              type="button"
              className="remote-btn"
              onClick={() => send({ type: 'seek', delta: -10 })}
            >
              <RotateCcw size={19} aria-hidden="true" />
              <span>−10 s</span>
            </button>
            <button
              type="button"
              className="remote-btn remote-btn-primary"
              aria-label={remote.paused ? t('Lecture') : t('Pause')}
              onClick={() => send({ type: 'toggle_pause' })}
            >
              {remote.paused ? (
                <Play size={24} aria-hidden="true" />
              ) : (
                <Pause size={24} aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              className="remote-btn"
              onClick={() => send({ type: 'seek', delta: 10 })}
            >
              <RotateCw size={19} aria-hidden="true" />
              <span>+10 s</span>
            </button>
            {remote.type !== 'movie' && (
              <button
                type="button"
                className="remote-btn"
                onClick={() => send({ type: 'next' })}
              >
                <SkipForward size={19} aria-hidden="true" />
                <span>{t('Épisode suivant')}</span>
              </button>
            )}
          </div>
          {addons&&remote.platform==='windows'&&<PrivateListening addons={addons} token={token} profileId={profileId} remote={remote}/>}
          <div className="remote-volume">
            <button type="button" onClick={() => send({ type: 'mute' })}>
              <VolumeX size={18} aria-hidden="true" />
              <span>{t('Muet')}</span>
            </button>
            <button type="button" onClick={() => send({ type: 'volume', delta: -10 })}>
              <Volume1 size={18} aria-hidden="true" />
              <span>{t('Volume −')}</span>
            </button>
            <button type="button" onClick={() => send({ type: 'volume', delta: 10 })}>
              <Volume2 size={18} aria-hidden="true" />
              <span>{t('Volume +')}</span>
            </button>
          </div>
        </DialogShell>
      )}
    </>
  )
}
