import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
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
  return platform === 'windows' ? t('Sur Windows') : t('Sur Android')
}

export function HandoffControls({
  remote,
  profileId,
  token,
  aboveMenu,
  onResume,
  onDismiss,
}: HandoffControlsProps) {
  const [previewOpen, setPreviewOpen] = useState(false)
  const [choiceOpen, setChoiceOpen] = useState(false)
  const [remoteOpen, setRemoteOpen] = useState(false)
  const pressTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const suppressClick = useRef(false)
  const canRemote = remote.platform === 'windows' && currentDevicePlatform() === 'android'
  const episode = episodeLabel(remote)
  const timecode = formatTimecode(remote.position)
  const percent = progressPercent(remote)

  useEffect(() => {
    if (!previewOpen) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('.handoff-dock')) return
      setPreviewOpen(false)
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [previewOpen])

  const cancelPress = () => {
    if (pressTimer.current !== undefined) {
      clearTimeout(pressTimer.current)
      pressTimer.current = undefined
    }
  }

  const send = (command: RemoteCommand) => {
    hapticLight()
    void sendRemoteCommand(profileId, remote.session, token, command)
  }

  const pillPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse') return
    cancelPress()
    suppressClick.current = false
    pressTimer.current = setTimeout(() => {
      pressTimer.current = undefined
      suppressClick.current = true
      setPreviewOpen(true)
    }, 400)
  }

  const pillPointerUp = () => {
    cancelPress()
  }

  const pillPointerEnter = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse') setPreviewOpen(true)
  }

  const pillPointerLeave = (event: ReactPointerEvent<HTMLDivElement>) => {
    cancelPress()
    if (event.pointerType === 'mouse') setPreviewOpen(false)
  }

  const choose = (action: OtherDeviceAction) => {
    setChoiceOpen(false)
    onResume(remote, action)
  }

  const closePill = () => {
    cancelPress()
    setPreviewOpen(false)
  }

  const clickAllowed = () => {
    if (!suppressClick.current) return true
    suppressClick.current = false
    return false
  }

  return (
    <>
      <div
        className={`handoff-dock${aboveMenu ? ' above-menu' : ''}`}
        onPointerDownCapture={(event) => {
          if (!previewOpen) return
          if (event.target instanceof Element && event.target.closest('button'))
            setPreviewOpen(false)
        }}
      >
        {previewOpen && (
          <div className="handoff-preview" role="tooltip">
            <MediaImage src={remote.poster} className="handoff-thumb" poster />
            <div className="handoff-preview-copy">
              <strong>{remote.name}</strong>
              <span className="handoff-preview-meta">
                {episode && <span>{episode}</span>}
                <span className="handoff-time">
                  {timecode} / {formatTimecode(remote.duration)}
                </span>
              </span>
              <span
                className="handoff-progress"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(percent)}
              >
                <span style={{ width: `${percent}%` }} />
              </span>
              <span className="handoff-badge">{platformLabel(remote.platform)}</span>
            </div>
          </div>
        )}
        <div
          className="handoff-pill"
          onPointerEnter={pillPointerEnter}
          onPointerLeave={pillPointerLeave}
          onPointerDown={pillPointerDown}
          onPointerUp={pillPointerUp}
          onPointerCancel={pillPointerUp}
          onContextMenu={(event) => event.preventDefault()}
        >
          <button
            type="button"
            className="resume-here"
            aria-label={`${t('Reprendre ici')} · ${remote.name}`}
            title={remote.name}
            onClick={() => {
              if (!clickAllowed()) return
              closePill()
              setChoiceOpen(true)
            }}
          >
            <Play size={16} aria-hidden="true" />
            <span>{t('Reprendre ici')}</span>
          </button>
          {canRemote && (
            <button
              type="button"
              className="handoff-icon"
              aria-label={t('Télécommande')}
              title={t('Télécommande')}
              onClick={() => {
                if (!clickAllowed()) return
                closePill()
                setRemoteOpen(true)
              }}
            >
              <MonitorPlay size={17} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="handoff-icon handoff-dismiss"
            aria-label={t('Masquer pour cette session')}
            title={t('Masquer pour cette session')}
            onClick={() => {
              if (!clickAllowed()) return
              closePill()
              onDismiss(remote.session)
            }}
          >
            <X size={15} aria-hidden="true" />
          </button>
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
