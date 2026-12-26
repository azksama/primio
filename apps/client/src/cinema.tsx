import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowLeft, Bell, Bookmark, CalendarDays, ChevronDown, ChevronRight, Compass,
  Blocks, Download, History, House, Puzzle, Search, Settings, Users, X } from 'lucide-react'
import { t } from './i18n'
import { avatarUrl, durationLabel } from './preferences'
import { DialogShell } from './dialog-shell'
import { isAndroid } from './platform'

const compact = '(max-width:799px)'
function observeWidth(update:()=>void) {
  const media=matchMedia(compact)
  media.addEventListener('change', update)
  return ()=>media.removeEventListener('change', update)
}
import type { Meta, Progress } from './types'
import { isWatched } from './progress'

export function Brand() {
  return <span className="cinema-brand" aria-label="Primio"><img src="/brand/mark.svg" alt="" />primio</span>
}

type Destination = 'home' | 'explore' | 'library' | 'calendar' | 'settings' | 'notifications' |
  'downloads' | 'history' | 'plugins' | 'addons'
interface NavigationProps {
  page: string
  tab: string
  profile: {name: string; avatar?: string}
  navigate: (next: Destination) => void
  back?: () => void
  profiles: () => void
  circleName?: string
  circles: () => void
  pendingInvites: boolean
  search: () => void
  quickAccess: () => void
}
export function Navigation({ page, tab, profile, navigate, profiles, back, circleName, circles, pendingInvites, search, quickAccess }: NavigationProps) {
  const [open, setOpen] = useState(false)
  const pill = useSyncExternalStore(observeWidth,()=>isAndroid() || matchMedia(compact).matches)
  const main = !pill || ['home', 'explore', 'library', 'calendar', 'anime'].includes(page)
  const avatar = <img className="nav-avatar" src={avatarUrl(profile.avatar)} alt="" />
  return (
    <>
      <header className={'cinema-nav' + (main ? ' nav-main' : '') + (pill ? ' nav-pill' : '')} data-page={page}>
        {back && <button className="icon back-button nav-back" aria-label={t('Retour')} title={t('Retour')} onClick={back}><ArrowLeft /></button>}
        <button className="brand-link" aria-label="Primio" onClick={() => navigate('home')}><Brand /></button>
        {page === 'home' && <button className="mobile-access" aria-label={t('Accès rapide')} onClick={quickAccess}><Brand /></button>}
        <nav className="bottom-nav" aria-label={t('Navigation principale')}>
          {([
            [House, 'home', t('Accueil')], [Compass, 'explore', t('Explorer')],
            [Bookmark, 'library', t('Ma liste')], [CalendarDays, 'calendar', t('Sorties')],
          ] as const).map(([Icon, id, label]) =>
            <button key={id} className={tab === id ? 'active' : ''}
              aria-current={tab === id ? 'page' : undefined} onClick={() => navigate(id)}>
              <Icon /><span>{label}</span>
            </button>)}
        </nav>
        <div className="nav-tools">
          {page === 'library' && <button className="icon mobile-history" aria-label={t('Historique')} onClick={() => navigate('history')}><History /></button>}
          <button className="icon nav-search" aria-keyshortcuts="Control+f Control+k" title={t('Recherche rapide') + ' (Ctrl+F)'} aria-label={t('Rechercher')} onClick={search}><Search /></button>
          {!pill && <button className="icon nav-party" aria-label="Watch Party" title={circleName || t('Salons entre amis')} aria-pressed={!!circleName} onClick={circles}><Users/></button>}
          <button className="icon nav-notifications" data-pending={pendingInvites||undefined} aria-label={t('Notifications')} title={t('Notifications')} aria-current={page==='notifications'?'page':undefined} onClick={()=>navigate('notifications')}><Bell /></button>
          <button className="icon nav-download" aria-label={t('Téléchargements')} aria-current={page === 'downloads' ? 'page' : undefined} onClick={() => navigate('downloads')}><Download /></button>
          <button className="nav-profile" aria-label={profile.name + ' · ' + t('Paramètres')} aria-haspopup="dialog"
            onClick={() => setOpen(true)}>{avatar}<ChevronDown /></button>
        </div>
      </header>
      {open && <DialogShell title={profile.name} className="profile-menu" onClose={() => setOpen(false)}>
        <div className="dialog-head">{avatar}<strong>{profile.name}</strong><button className="icon" aria-label={t('Fermer')} onClick={() => setOpen(false)}><X /></button></div>
        <button className="row" onClick={() => { setOpen(false); profiles() }}><Users />{t('Changer de profil')}<ChevronRight /></button>
        <button className="row" data-destination="circles" onClick={()=>{setOpen(false);circles()}}><Users/>{t('Salons entre amis')}<ChevronRight/></button>
        {([
          [Puzzle, 'plugins', t('Plugins')], [Blocks, 'addons', t('Addons')],
          [History, 'history', t('Historique')], [Settings, 'settings', t('Réglages')],
        ] as const).map(([Icon, id, label]) =>
          <button className="row" data-destination={id} key={id} onClick={() => { setOpen(false); navigate(id) }}><Icon />{label}<ChevronRight /></button>)}
      </DialogShell>}
    </>
  )
}

// Measure after the typeface loads as letter counts are poor predictors
// of line breaks (including single words and custom system fonts).
export function BannerTitle({ title }: { title: string }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const copy = el.parentElement!
    let disposed = false
    const fit = () => {
      if (disposed || !copy.clientWidth) return
      el.style.removeProperty('font-size')
      el.style.removeProperty('overflow-wrap')
      let max = Math.floor(parseFloat(getComputedStyle(el).fontSize))
      let min = Math.min(max, 18)
      const other = Array.from(copy.children).reduce((sum, child) => {
        const style = getComputedStyle(child)
        if (style.display === 'none') return sum
        return sum + (child === el ? 0 : child.getBoundingClientRect().height)
          + parseFloat(style.marginTop) + parseFloat(style.marginBottom)
      }, 0)
      const available = Math.max(56, copy.clientHeight - other)
      while (min < max) {
        const size = Math.ceil((min + max) / 2)
        el.style.fontSize = size + 'px'
        if (el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= Math.min(available, size * 2.2 + 2)) min = size
        else max = size - 1
      }
      el.style.fontSize = min + 'px'
      if (el.scrollWidth > el.clientWidth + 1) el.style.overflowWrap = 'anywhere'
    }
    const observer = new ResizeObserver(fit)
    observer.observe(copy)
    for (const child of copy.children) if (child !== el) observer.observe(child)
    fit()
    void document.fonts.ready.then(fit)
    return () => { disposed = true; observer.disconnect() }
  }, [title])
  return <h1 className="serif" ref={ref} title={title}
    data-length={title.length > 24 ? 'long' : title.length > 11 ? 'medium' : 'short'}>{title}</h1>
}

export function Remaining({ item }: {item?: Progress}) {
  if (!item || isWatched(item) || !item.position || !(item.duration > item.position)) return null
  return <span className="remaining">
    <progress max={item.duration} value={item.position} aria-label={t('Progression du visionnage')} />
    {t('{time} restantes', { time: durationLabel(item.duration - item.position) })}
  </span>
}

export function seasonLabel(meta?: Meta) {
  const n = meta?.seasonCount ?? new Set(meta?.videos?.map(v => v.season ?? 1).filter(s => s > 0)).size
  return !n || meta?.type === 'movie' ? '' : t(n === 1 ? '{n} saison' : '{n} saisons', { n })
}

export function episodeCode(episode?: {season?: number; episode?: number}) {
  return episode?.episode === undefined ? '' : 'S' + (episode.season ?? 1) + ' E' + episode.episode
}
