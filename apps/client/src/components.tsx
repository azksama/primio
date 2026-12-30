import { Blocks } from 'lucide-react'
import { nextBroadcast } from './episode-order'
import { Clock3 } from 'lucide-react'
import { LanguageFlag } from './language-flag'
import { cleanDescription } from './content'
import { DialogShell } from './dialog-shell'
import { isAndroid } from './platform'
import { t,locale,appLanguages,languageName } from './i18n'
import { useEffect,useLayoutEffect,useRef,useState,type ReactNode } from 'react'
import { Check,ChevronDown,X } from './icons'
import type { Meta,UserState } from './types'
import {
avatars,
avatarUrl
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
  searchable = false,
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
  searchable?: boolean
  value: string
  options: readonly (readonly [string, string])[]
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const sheet = isAndroid()
  const [filter, setFilter] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const normalize = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
  const filtered = searchable && filter.trim()
    ? options.filter(([, name]) => normalize(name).includes(normalize(filter)))
    : options
  useEffect(() => {
    if (!open) setFilter('')
  }, [open])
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
    if (searchable) search.current?.focus({preventScroll:true})
    if (!searchable && selected && selected.offsetTop + selected.offsetHeight > menu.clientHeight)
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
          {searchable && <input
            ref={search}
            className="choice-search"
            type="search"
            autoComplete="off"
            aria-label={t('Rechercher') + ' · ' + label}
            placeholder={t('Rechercher')}
            value={filter}
            onChange={event => {
              setFilter(event.target.value)
              if (event.currentTarget.parentElement) event.currentTarget.parentElement.scrollTop = 0
            }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Enter') {
                event.preventDefault()
                event.currentTarget.parentElement?.querySelector('button')?.click()
              }
              if (['Home', 'End'].includes(event.key)) event.stopPropagation()
            }}
          />}
          {!filtered.length && <span role="status">{t('Aucun résultat')}</span>}
          {filtered.map(([id, name]) => (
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
      if (searchable && !e.nativeEvent.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey &&
          e.target !== search.current && e.key.length === 1 && e.key.trim()) {
        e.preventDefault()
        if (!open) setOpen(true)
        setFilter(v => v + e.key)
        search.current?.focus()
        return
      }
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
              : languageName(value, options.find(([id]) => id === value)?.[1] ?? (searchable ? label : value))}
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
