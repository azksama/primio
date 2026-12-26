import { useState, useSyncExternalStore } from 'react'
import { ArrowLeft, Bell, Bookmark, CalendarDays, ChevronDown, ChevronRight, Compass,
  Download, History, House, Puzzle, Search, Settings, Users, X } from 'lucide-react'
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
  circles: () => void
  pendingInvites: boolean
  search: () => void
  quickAccess: () => void
}
export function Navigation({ page, tab, profile, navigate, profiles, back, circles, pendingInvites, search, quickAccess }: NavigationProps) {
  const [open, setOpen] = useState(false)
  const pill = useSyncExternalStore(observeWidth,()=>isAndroid() || matchMedia(compact).matches)
  const main = ['home', 'explore', 'library', 'calendar', 'anime'].includes(page)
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
          [Puzzle, 'plugins', t('Plugins')], [Puzzle, 'addons', t('Addons')],
          [History, 'history', t('Historique')], [Settings, 'settings', t('Réglages')],
        ] as const).map(([Icon, id, label]) =>
          <button className="row" data-destination={id} key={id} onClick={() => { setOpen(false); navigate(id) }}><Icon />{label}<ChevronRight /></button>)}
      </DialogShell>}
    </>
  )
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
