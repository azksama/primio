import { Blocks } from 'lucide-react'
import { RateButton, RandomEpisode } from './profile-actions'
import { nextBroadcast } from './episode-order'
import { Clock3, EllipsisVertical } from 'lucide-react'
import { durationLabel } from './preferences'
import { LanguageFlag } from './language-flag'
import { cleanDescription } from './content'
import { DialogShell } from './dialog-shell'
import { isAndroid } from './platform'
import { t, locale, appLanguages, languageName } from './i18n'
import { SeasonMenu, EpisodeBrowser } from './episode-browser'
import { findProgress, isWatched, viewingFraction } from './progress'
import { MediaImage } from './media-image'
import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { Check, ChevronDown, Puzzle, Play, Plus, Trash2, Pencil, UserRound, Info, X } from './icons'
import type { Meta, UserState, Settings, Progress } from './types'
import {
  languages,
  profileColors,
  avatars,
  avatarUrl,
  freeAvatar,
  seasons,
  switchProfile,
  snapshotState,
  defaults,
} from './preferences'

export function AddonIcon({ logo }: { logo?: string }) {
  const [failed, setFailed] = useState(false)
  const safe = logo && /^https:\/\//i.test(logo)
  return (
    <span className="addon-icon">
      {safe && !failed ? (
        <img
          src={logo}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <Blocks />
      )}
    </span>
  )
}
export function Choice({
  label,
  leading,
  separateLabel = false,
  disabled = false,
  hideLabel = false,
  floating = true,
  flags = false,
  value,
  options,
  onChange,
}: {
  label: string
  leading?: ReactNode
  separateLabel?: boolean
  disabled?: boolean
  hideLabel?: boolean
  floating?: boolean
  flags?: boolean
  value: string
  options: readonly (readonly [string, string])[]
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const sheet = isAndroid()
  const container = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!open || sheet) return
    const root = container.current
    const menu = root?.querySelector<HTMLElement>('.choice-options')
    const button = root?.querySelector<HTMLButtonElement>(':scope > button')
    if (!root || !menu || !button) return
    // The top layer escapes scrolling panels and native <dialog> clipping while
    // retaining DOM order, focus handling and the modal's inert boundary.
    const topLayer = typeof menu.showPopover === 'function'
    if (topLayer) {
      menu.setAttribute('popover', 'manual')
      menu.showPopover()
    }
    const position = () => {
      const rect = button.getBoundingClientRect()
      const host = root.getBoundingClientRect()
      const margin = 12
      const gap = 6
      const below = window.innerHeight - rect.bottom - margin - gap
      const above = rect.top - margin - gap
      const up = below < Math.min(290, menu.scrollHeight + 4) && above > below
      const width = Math.min(window.innerWidth - 2*margin, Math.max(rect.width, 190))
      menu.style.transformOrigin = up ? 'left bottom' : 'left top'
      menu.style.minWidth = width + 'px'
      menu.style.maxWidth = Math.min(window.innerWidth - 2*margin, Math.max(width, 360)) + 'px'
      menu.style.maxHeight = Math.max(50, Math.min(384, up ? above : below)) + 'px'
      const x = Math.max(margin, Math.min(rect.left, window.innerWidth - menu.offsetWidth - margin))
      const y = up ? rect.top - gap - menu.offsetHeight : rect.bottom + gap
      menu.style.inset = (y - (topLayer ? 0 : host.top)) + 'px auto auto ' + (x - (topLayer ? 0 : host.left)) + 'px'
    }
    position()
    if (document.documentElement.dataset.input !== 'keyboard' && document.documentElement.dataset.motion !== 'reduced' && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      menu.animate([{opacity:0,transform:'scale(.975)'},{opacity:1,transform:'none'}],{duration:160,easing:'cubic-bezier(.23,1,.32,1)'})
    const selected = menu.querySelector<HTMLButtonElement>('[aria-pressed=true]')
    if (selected && selected.offsetTop + selected.offsetHeight > menu.clientHeight)
      menu.scrollTop = Math.max(0, selected.offsetTop - 6)
    const scroll = (event: Event) => {
      if (menu.contains(event.target as Node)) return
      const rect = button.getBoundingClientRect()
      if (rect.bottom <= 0 || rect.top >= window.innerHeight) setOpen(false)
      else position()
    }
    const resize = () => position()
    window.addEventListener('resize',resize)
    document.addEventListener('scroll',scroll,true)
    const dismiss = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        container.current?.querySelector<HTMLButtonElement>(':scope > button')?.focus()
      }
    }
    const back = (event: Event) => {
      event.stopImmediatePropagation()
      setOpen(false)
    }
    window.addEventListener('primio:back', back, true)
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('resize',resize)
      document.removeEventListener('scroll',scroll,true)
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape, true)
      window.removeEventListener('primio:back', back, true)
    }
  }, [open, floating, separateLabel])
  const choices = open && (
        <div className="choice-options glass" role="group" aria-label={label}>
          {options.map(([id, name]) => (
            <button
              type="button"
              key={id}
              aria-pressed={value === id}
              autoFocus={sheet && value === id}
              className={value === id ? 'selected' : ''}
              onClick={() => {
                onChange(id)
                setOpen(false)
                container.current?.querySelector<HTMLButtonElement>(':scope > button')?.focus({preventScroll:true})
              }}
            >
              <span title={name}>
                {flags && <LanguageFlag code={id} />}
                {appLanguages.some(([value, label]) => value === id && name === label)
                  ? name
                  : languageName(id, name)}
              </span>
              {value === id && <Check size={17} />}
            </button>
          ))}
        </div>
  )
  return (
    <div onBlur={e => {
      if(sheet)return
      if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false)
    }} onKeyDown={e => {
      const options = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.choice-options button'))
      if (!options.length || !['ArrowDown','ArrowUp','Home','End'].includes(e.key)) return
      e.preventDefault()
      const index = options.indexOf(document.activeElement as HTMLButtonElement)
      const next = e.key === 'Home' ? 0 : e.key === 'End' || (e.key === 'ArrowUp' && index < 0)
        ? options.length - 1 : (index + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
      options[next]?.focus({ preventScroll:true })
      options[next]?.scrollIntoView({block:'nearest'})
    }} className={'choice' + (separateLabel ? ' separate-label' : '') + (separateLabel || floating ? ' floating' : '') + (open ? ' is-open' : '')} ref={container}>
      {separateLabel && <span className="filter-label">{label}</span>}
      <button
        type="button"
        className="row"
        aria-label={label}
        title={hideLabel ? label : undefined}
        disabled={disabled}
        aria-haspopup={sheet ? 'dialog' : undefined}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {!hideLabel && !separateLabel && <span>{label}</span>}
        <span className="choice-value">
          {leading}
          {flags && <LanguageFlag code={value} />}
          <span>
            {appLanguages.some(([id, name]) => id === value && options.some((o) => o[1] === name))
              ? options.find(([id]) => id === value)?.[1]
              : languageName(value, options.find(([id]) => id === value)?.[1] ?? value)}
          </span>
          <ChevronDown className="dropdown-chevron" size={17} strokeWidth={2.25} />
        </span>
      </button>
      {open && (
        sheet ? (
          <DialogShell title={label} className="choice-sheet" onClose={()=>setOpen(false)}>
            <div className="dialog-head"><h2>{label}</h2><button className="icon" type="button" aria-label={t('Fermer')} onClick={()=>setOpen(false)}><X/></button></div>
            {choices}
          </DialogShell>
        ) : choices
      )}
    </div>
  )
}
export function Toggle({
  unlined = false,
  label,
  checked,
  onChange,
}: {
  unlined?: boolean
  label: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div className={'row' + (unlined ? ' unlined' : '')}>
      <span>{label}</span>
      <button
        role="switch"
        aria-label={label}
        aria-checked={checked}
        className={'switch ' + (checked ? 'on' : '')}
        onClick={() => onChange(!checked)}
      >
        <span />
      </button>
    </div>
  )
}
export function NextAir({meta}:{meta:Meta}) {
  const [now, setNow] = useState(Date.now)
  const next = nextBroadcast(meta, now)
  const until = next ? Date.parse(next.released!) - now : 0
  useEffect(() => {
    if (!next) return
    const refresh = () => setNow(Date.now())
    const id = setTimeout(refresh, Math.min(until, until % 60000 || 60000))
    document.addEventListener('visibilitychange', refresh)
    return () => { clearTimeout(id); document.removeEventListener('visibilitychange', refresh) }
  }, [next, until])
  const minutes = Math.max(0, Math.ceil(until / 60000))
  const [showDate,setShowDate]=useState(false)
  const countdown = minutes>=1440 ? t('{d} j {h} h {m} m', {d: Math.floor(minutes/1440), h: Math.floor(minutes/60)%24, m: minutes%60})
    : new Intl.NumberFormat(locale(),{style:'unit',unit:'hour',unitDisplay:'short'}).format(Math.floor(minutes/60))+' '+
      new Intl.NumberFormat(locale(),{style:'unit',unit:'minute',unitDisplay:'short'}).format(minutes%60)
  const dateText = next ? new Date(next.released!).toLocaleString(locale(),{dateStyle:'medium',timeStyle:'short'}) : ''
  return next ? <button className="next-air" title={dateText}
          aria-label={t('Prochain épisode dans {time}',{time:countdown})+' · '+dateText}
          onClick={()=>setShowDate(value=>!value)}>
          <Clock3 size={16}/><time dateTime={next.released}>
            {next.episode?'S'+(next.season??1)+' E'+next.episode+' · ':''}{showDate?dateText:countdown}
          </time>
        </button> : null
}

export function Episodes({
  meta, currentId, score, onRate, random,
  spoilers,
  progress,
  onToggleWatched,
  onPlay,
}: {
  meta: Meta
  currentId?: string
  score?:(id:string)=>number|undefined
  onRate?:(id:string,n:number)=>void
  random?:(id:string)=>void
  spoilers: boolean
  progress: Progress[]
  onToggleWatched: (id: string) => void
  onPlay: (id: string) => void
}) {
  const [actions, setActions] = useState<string>()
  const [revealed, setRevealed] = useState<string[]>([])
  const available = seasons(meta),
    [season, setSeason] = useState(meta.videos?.find(v => v.id === currentId)?.season ?? available.find((s) => s > 0) ?? available[0])
  const focusedSeason=meta.videos?.find(v=>v.id===currentId)?.season
  useEffect(()=>{ if(focusedSeason!==undefined)setSeason(focusedSeason) },[focusedSeason])
  const active = available.includes(season) ? season : available[0]
  const entries = (meta.videos ?? []).filter(v => (v.season ?? 1) === active)
    .sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0))
  const watched = new Set(progress.filter(p=>p.type===meta.type && isWatched(p)).map(p=>p.videoId))
  return (
    <section className="episodes">
      <div className="episodes-heading">
        <SeasonMenu seasons={available} current={active} meta={meta} progress={progress} onPick={setSeason}/>
        <small>{t('{n} sur {total} terminés',{n:entries.filter(v=>watched.has(v.id)).length,total:entries.length})}</small>
        <NextAir meta={meta}/>
        {random && <RandomEpisode meta={meta} progress={progress} play={random}/>}
      </div>
      <EpisodeBrowser
        key={meta.id + ':' + active}
        currentId={currentId}
        items={entries}
        renderItem={(v) => {
          const date = v.released ? new Date(v.released) : null,
            validDate = date && !Number.isNaN(date.getTime()),
            future = validDate && date.getTime() > Date.now()
          const history = findProgress(progress, meta.type, v.id)
          const watched = isWatched(history)
          const visible = spoilers || watched || revealed.includes(v.id)
          const runtime = v.runtime || (v.duration ? `${Math.ceil(v.duration / 60)} min` : meta.runtime ? `≈ ${meta.runtime}` : undefined)
          const remaining = history && !watched
            ? history.duration > history.position
              ? t('{time} restantes', { time: durationLabel(history.duration - history.position) })
              : t('{n} min regardées', { n: Math.floor(history.position / 60) })
            : undefined
          const fraction = watched ? 1 : viewingFraction(history)
          const airDate =
            validDate && (future || !runtime)
              ? `${future ? t('Prévu le ') : ''}${date.toLocaleDateString(locale(), {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  timeZone: 'UTC',
                })}`
              : undefined
          const modalMeta = [
            runtime,
            airDate,
            v.releaseUnconfirmed ? t('Date à confirmer') : null,
            remaining || null,
          ]
            .filter(Boolean)
            .join(' · ')
          const title = visible
            ? v.title || v.name || t('Épisode')
            : t('Épisode {n}', { n: v.episode ?? 0 })
          return (
            <div className="episode-entry" key={v.id} data-current={v.id === currentId && !watched} data-watched={watched}>
              <button className="episode-card" onClick={() => onPlay(v.id)}>
                <div className="episode-image">
                  <MediaImage src={visible ? v.thumbnail : undefined} fallback={meta.background ?? meta.poster} />
                  {watched && <span className="episode-complete"><Check />{t('Vu')}</span>}
                  <span className="episode-play"><Play size={18} /></span>
                  {(remaining || runtime) && <span className="episode-time">{remaining || runtime}</span>}
                  <span className="episode-progress" role="progressbar" aria-label={t('Progression du visionnage')}
                    aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)}>
                    <span style={{ width: `${fraction * 100}%` }} />
                  </span>
                </div>
                <div className="episode-copy">
                  <strong>
                    {v.episode ? `${v.episode}. ` : ''}
                    {title}
                  </strong>
                  {visible && (v.overview || v.description) && (
                    <p className="episode-synopsis">
                      {cleanDescription(v.overview || v.description || '')}
                    </p>
                  )}
                  <small className={runtime && !future && !v.releaseUnconfirmed && !score?.(v.id) ? 'episode-duration' : undefined}>
                    {score?.(v.id) && <span className="episode-rating">★ {score(v.id)}/10 · </span>}
                    {[
                      runtime,
                      validDate && (future || !runtime)
                        ? `${future ? t('Prévu le ') : ''}${date.toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`
                        : null,
                      v.releaseUnconfirmed ? t('Date à confirmer') : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                  {remaining && <small className="episode-status">{remaining}</small>}
                </div>
              </button>
              <button className="icon episode-options" aria-label={t('Options') + ' · ' + title} onClick={() => setActions(v.id)}><EllipsisVertical /></button>
              {actions === v.id && (
                <DialogShell
                  className="episode-detail-dialog"
                  title={title}
                  onClose={() => setActions(undefined)}
                >
                  <div className="episode-modal-hero">
                    <MediaImage
                      eager
                      src={visible ? v.thumbnail : undefined}
                      fallback={meta.background ?? meta.poster}
                    />
                    <button
                      type="button"
                      className="icon episode-modal-close"
                      aria-label={t('Fermer')}
                      onClick={() => setActions(undefined)}
                    >
                      <X />
                    </button>
                  </div>
                  <div className="episode-modal-body">
                    <h2>
                      {v.episode ? `${v.episode}. ` : ''}
                      {title}
                    </h2>
                    {modalMeta && <p className="episode-modal-meta">{modalMeta}</p>}
                    {visible && (v.overview || v.description) && (
                      <p className="episode-modal-description">
                        {cleanDescription(v.overview || v.description || '')}
                      </p>
                    )}
                    <div className="episode-modal-cta">
                      {onRate && (
                        <RateButton
                          value={score?.(v.id)}
                          onRate={(n) => {
                            onRate(v.id, n)
                            setActions(undefined)
                          }}
                        />
                      )}
                      <button
                        type="button"
                        className="primary episode-modal-play"
                        onClick={() => {
                          setActions(undefined)
                          onPlay(v.id)
                        }}
                      >
                        <Play size={18} />
                        {t('Regarder')}
                      </button>
                    </div>
                    <div className="episode-actions" onClick={() => setActions(undefined)}>
                      {!spoilers && !watched && (
                        <button
                          className="icon glass"
                          aria-label={t(visible ? 'Masquer les spoilers' : 'Dévoiler cet épisode')}
                          onClick={() =>
                            setRevealed((ids) =>
                              visible ? ids.filter((id) => id !== v.id) : [...ids, v.id],
                            )
                          }
                        >
                          <Info size={18} />
                          {t(visible ? 'Masquer les spoilers' : 'Dévoiler cet épisode')}
                        </button>
                      )}
                      <button
                        className={'episode-watched icon ' + (watched ? 'selected' : '')}
                        aria-label={
                          (watched ? t('Marquer non vu : ') : t('Marquer comme vu : ')) + title
                        }
                        aria-pressed={watched}
                        onClick={() => onToggleWatched(v.id)}
                      >
                        <Check size={18} />
                        {t(watched ? 'Marquer non vu' : 'Marquer comme vu')}
                      </button>
                    </div>
                  </div>
                </DialogShell>
              )}
            </div>
          )
        }}
      />
    </section>
  )
}
export function Profiles({
  state,
  setState,
  connected,
  authorize,
  onSync,
  beforeRemove,
  onError,
}: {
  state: UserState
  setState: Dispatch<SetStateAction<UserState>>
  authorize: (profile: UserState['profiles'][number]) => Promise<boolean>
  connected: boolean
  onSync: () => void
  beforeRemove: (id: string) => Promise<void>
  onError: (error: unknown) => void
}) {
  const [deleting, setDeleting] = useState(false)
  const alive = useRef(true)
  useLayoutEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])
  const [editing, setEditing] = useState<string | null>(null),
    [name, setName] = useState(''),
    [color, setColor] = useState(profileColors[0]),
    [avatar, setAvatar] = useState('14'),
    [removing, setRemoving] = useState<string | null>(null)
  const save = () => {
    if (!name.trim()) return
    setState((s) => {
      const current = snapshotState(s)
      const id = editing === 'new' ? crypto.randomUUID() : editing!
      if (current.profiles.some((p) => p.id !== id && p.avatar === avatar)) return s
      const profiles =
        editing === 'new'
          ? [
              ...current.profiles,
              {
                id,
                name: name.trim(),
                color,
                avatar,
                library: [],
                progress: [],
                settings: { ...defaults },
              },
            ]
          : current.profiles.map((p) =>
              p.id === id ? { ...p, name: name.trim(), color, avatar } : p,
            )
      return { ...current, profiles }
    })
    setEditing(null)
  }
  return (
    <section className="profiles">
      <div className="section-head">
        <h2>{t('Profils')}</h2>
        <small>{state.profiles.length}/6</small>
      </div>
      <div className="profile-grid">
        {state.profiles.map((p) => (
          <article
            className={'profile-card glass ' + (p.id === state.activeProfileId ? 'selected' : '')}
            key={p.id}
          >
            <button
              className="profile-pick"
              onClick={async () => {
                if (await authorize(p)) setState((s) => switchProfile(s, p.id))
              }}
              aria-pressed={p.id === state.activeProfileId}
            >
              <span className="avatar" style={{ background: p.color, color: '#101110' }}>
                <img src={avatarUrl(p.avatar)} alt="" />
              </span>
              <strong>{p.name}</strong>
              <small className="profile-status">
                {p.id === state.activeProfileId ? t('Actif') : '\u00a0'}
              </small>
            </button>
            <div className="profile-actions">
              <button
                className="icon"
                aria-label={t('Modifier ') + p.name}
                onClick={async () => {
                  if (!(await authorize(p))) return
                  setEditing(p.id)
                  setName(p.name)
                  setColor(p.color)
                  setAvatar(p.avatar ?? freeAvatar(state.profiles, p.id))
                }}
              >
                <Pencil size={17} />
              </button>
              {state.profiles.length > 1 && (
                <button
                  className="icon"
                  aria-label={t('Supprimer ') + p.name}
                  onClick={async () => {
                    if (await authorize(p)) setRemoving(p.id)
                  }}
                >
                  <Trash2 size={17} />
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {state.profiles.length < 6 && (
        <button
          className="secondary"
          onClick={() => {
            setEditing('new')
            setName('')
            setColor(profileColors[state.profiles.length % profileColors.length])
            setAvatar(freeAvatar(state.profiles))
          }}
        >
          <Plus />
          {t('Ajouter un profil')}
        </button>
      )}
      {editing && (
        <form
          className="profile-editor glass"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <label className="field">
            {t('Nom du profil')}
            <input
              autoFocus
              required
              maxLength={32}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <AvatarPicker
            value={avatar}
            profiles={state.profiles}
            editing={editing}
            onChange={setAvatar}
          />
          <button className="primary">{t('Enregistrer')}</button>
          <button type="button" className="secondary" onClick={() => setEditing(null)}>
            {t('Annuler')}
          </button>
        </form>
      )}
      {removing && (
        <div className="profile-editor glass" role="alert">
          <p>{t('Supprimer ce profil, sa liste et ses téléchargements sur cet appareil ?')}</p>
          <button
            className="secondary danger"
            disabled={deleting}
            onClick={async () => {
              setDeleting(true)
              try {
                await beforeRemove(removing)
                if (!alive.current) return
                setState((s) => {
                  const remaining = s.profiles.filter((p) => p.id !== removing)
                  if (!remaining.length || remaining.length === s.profiles.length) return s
                  const next =
                    s.activeProfileId === removing
                      ? switchProfile(s, remaining[0].id)
                      : snapshotState(s)
                  return { ...next, profiles: next.profiles.filter((p) => p.id !== removing) }
                })
                setRemoving(null)
              } catch (error) {
                if (alive.current) onError(error)
              } finally {
                if (alive.current) setDeleting(false)
              }
            }}
          >
            {t('Supprimer le profil')}
          </button>
          <button className="secondary" disabled={deleting} onClick={() => setRemoving(null)}>
            {t('Annuler')}
          </button>
        </div>
      )}
      {connected && (
        <button className="row" onClick={onSync}>
          {t('Synchroniser les profils')}
          <Check />
        </button>
      )}
    </section>
  )
}

export function Description({ text, limit = 300 }: { text: string; limit?: number }) {
  const [expanded, setExpanded] = useState(false)
  text = cleanDescription(text)
  const chars = Array.from(text)
  return (
    <div className="description">
      <p className="synopsis">
        {expanded || chars.length <= limit ? text : chars.slice(0, limit).join('') + '…'}
      </p>
      {chars.length > limit && (
        <button
          className="text-button description-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? t('Afficher moins') : t('Afficher la suite')}
        </button>
      )}
    </div>
  )
}

export function AvatarPicker({
  value,
  profiles,
  editing,
  onChange,
}: {
  value: string
  profiles: UserState['profiles']
  editing: string | null
  onChange: (avatar: string) => void
}) {
  return (
    <div className="avatar-picker" role="group" aria-label={t('Image du profil')}>
      {avatars.map((a, index) => {
        const used = profiles.some((p) => p.id !== editing && p.avatar === a)
        return (
          <button
            key={a}
            type="button"
            disabled={used}
            aria-label={t('Avatar {n}', { n: index + 1 }) + (used ? ' · ' + t('Déjà utilisé') : '')}
            aria-pressed={value === a}
            className={value === a ? 'selected' : ''}
            onClick={() => onChange(a)}
          >
            <img src={avatarUrl(a)} alt="" />
            {value === a && <Check />}
          </button>
        )
      })}
    </div>
  )
}
