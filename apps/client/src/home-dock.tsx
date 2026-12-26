import { useRef, useState, type ReactNode } from 'react'
import { Activity, ArrowLeft, ArrowRight, Bell, CalendarDays, ChevronRight, PanelLeftClose, PanelLeftOpen, RefreshCw, Users } from 'lucide-react'
import { Brand } from './cinema'
import { DialogShell } from './dialog-shell'
import { MediaImage } from './media-image'
import { inboxEpisodes, type ReleaseEntry, type Releases } from './releases'
import { AddonHealthStatus, type useAddonHealth } from './addon-health'
import type { Evening } from './evenings'
import type { Addon, Meta } from './types'
import { isDesktop } from './platform'
import { locale, t } from './i18n'

type View = 'notifications' | 'calendar' | 'addons'
interface Props {
  open: boolean
  setOpen: (open: boolean) => void
  releases: Releases
  artwork?: string
  today: ReleaseEntry[]
  evenings: Evening[]
  addons: {url:string;enabled:boolean}[]
  sources: Addon[]
  monitor: ReturnType<typeof useAddonHealth>
  online: boolean
  editor: ReactNode
  navigate: (page: View) => void
  select: (meta: Meta) => void
  invitation: (id: string) => void
}

const time = (date: number) => new Date(date).toLocaleTimeString(locale(), {hour:'2-digit', minute:'2-digit'})
const episode = (e: ReleaseEntry) => t('S{season} E{episode}', {season:e.season, episode:e.episode})

export function HomeDock({ open, setOpen, releases, artwork, today, evenings, addons, sources, monitor, online, editor, navigate, select, invitation }: Props) {
  const [view, setView] = useState<View>()
  const start = useRef<{x:number; y:number; id:number}|undefined>(undefined)
  const pending = evenings.filter(e=>e.attending===null)
  const episodes = inboxEpisodes(releases)
  const unread = episodes.filter(e=>!releases.inbox.read.includes(e.id))
  const update = releases.update
  const count = pending.length + unread.length + Number(!!update && !releases.inbox.read.includes('update:' + update.version))
  const enabled = addons.filter(a=>a.enabled)
  const checks = enabled.map(a=>online ? monitor.health[a.url] : undefined)
  const responses = checks.flatMap(c => c && (c.state === 'online' || c.state === 'slow')
    && typeof c.ms === 'number' && Number.isFinite(c.ms) && c.ms >= 0 ? [c.ms] : [])
  const average = responses.length ? Math.round(responses.reduce((sum, ms) => sum + ms, 0) / responses.length) : null
  const slow = checks.filter(c=>c?.state==='slow').length
  const offline = checks.filter(c=>c?.state==='offline').length
  const last = Math.max(0,...checks.map(c=>c?.checkedAt ?? 0))
  const close = () => { setOpen(false); setView(undefined) }
  const go = (page: View) => { close(); navigate(page) }
  const openEpisode = (item: ReleaseEntry, mark = false) => {
    if (mark) releases.markRead(item.id)
    close()
    select(item.meta)
  }
  const names = { notifications:t('Notifications'), calendar:t('Sorties du jour'), addons:t('État des addons') }
  const heading = (name:View, icon:ReactNode, badge?:number) => (
    <button className="dock-heading" onClick={()=>setView(name)}>
      {icon}<strong>{names[name]}</strong>{!!badge && <b>{badge}</b>}<ChevronRight />
    </button>
  )
  const notice = (busy:boolean, empty:string) => <p className="dock-empty">{busy?t('Chargement…'):empty}</p>
  const firstEpisode = unread[0] ?? episodes[0]
  const previewUpdate = update && !pending.length && (!unread.length || !releases.inbox.read.includes('update:' + update.version))
  return <>
    <button className="dock-handle" onClick={()=>{setView(undefined);setOpen(true)}} aria-label={t('Accès rapide')} title={t('Accès rapide')} aria-haspopup="dialog" aria-expanded={open}>
      <PanelLeftOpen size={22}/>{count>0 && <i/>}
    </button>
    {open && <DialogShell className="home-dock" title={view?names[view]:t('Accès rapide')} onClose={()=>view&&!isDesktop()?setView(undefined):close()}>
      <div className="dock-body" onPointerDown={e=>{
        if (!isDesktop() && e.isPrimary && e.button===0 && (e.target as Element).closest('dialog')?.classList.contains('home-dock')) start.current={x:e.clientX,y:e.clientY,id:e.pointerId}
      }} onPointerCancel={()=>{start.current=undefined}} onPointerUp={e=>{
        const a=start.current
        start.current=undefined
        if(!a || a.id!==e.pointerId) return
        const dx=a.x-e.clientX
        if(dx>56 && dx>Math.abs(a.y-e.clientY)*1.35) close()
      }}>
        <header className="dock-head">
          {!isDesktop() && artwork && <MediaImage src={artwork} className="dock-art"/>}
          {view?<><button className="icon" aria-label={t('Retour')} onClick={()=>setView(undefined)}><ArrowLeft/></button><strong>{names[view]}</strong></>:<><Brand/><strong>{t('Accès rapide')}</strong></>}
          <button className="dock-close" aria-label={t('Retour à l’accueil')} onClick={close}>
            <PanelLeftClose/><span>{t('Accueil')} <ArrowRight size={18}/></span>
          </button>
        </header>
        <div className="dock-content" key={view??'main'}>
          {(!view||view==='notifications') && <section>
            {!view && heading('notifications', <Bell/>,count)}
            {(view?pending:pending.slice(0,1)).map(e=><button className="dock-line" key={e.id} onClick={()=>{close();invitation(e.circleId)}}>
              <Users/><span><strong>{e.title}</strong><small>{e.circle} · {time(e.startsAt)}</small></span>
            </button>)}
            {update && (view || previewUpdate) && <button className="dock-line" onClick={()=>go('notifications')}><RefreshCw/><span><strong>{t('Mise à jour disponible')}</strong><small>Primio {update.version}</small></span></button>}
            {(view?episodes:!pending.length&&!previewUpdate&&firstEpisode?[firstEpisode]:[]).map(e=>
              <button key={e.id} className="dock-line" onClick={()=>openEpisode(e,true)}>
                <MediaImage src={e.meta.background||e.meta.poster}/><span><strong>{e.meta.name}</strong><small>{episode(e)} · {e.title}</small></span>
                {!releases.inbox.read.includes(e.id)&&<i/>}
              </button>)}
            {!pending.length&&!episodes.length&&!update&&notice(releases.loading,t('Aucune nouvelle notification.'))}
          </section>}
          {(!view||view==='calendar') && <section>
            {!view && heading('calendar',<CalendarDays/>)}
            {!today.length && notice(releases.loading,releases.failed?t('Indisponible'):t('Aucune sortie aujourd’hui'))}
            <div className={!view?'dock-today':''}>
              {today.slice(0,view?today.length:3).map(e=><button className="dock-line release" key={e.id} aria-label={e.meta.name+' · '+episode(e)+' · '+time(e.at)} onClick={()=>openEpisode(e)}>
                <MediaImage src={e.meta.background||e.meta.poster} fallback={e.meta.poster}/><span><strong>{e.meta.name}</strong><small>{episode(e)}</small></span><time>{time(e.at)}</time>
              </button>)}
            </div>
          </section>}
          {(!view||view==='addons') && <section>
            {!view && heading('addons',<Activity/>)}
            {!online ? notice(false,t('Hors ligne')) : !enabled.length ? notice(false,t('Aucun addon activé')) : <>
              <div className="dock-health">
                <span><i/>{checks.filter(c=>c?.state==='online').length} {t('Disponibles')}{average !== null && <span>· {t('{ms} ms en moyenne', { ms: average })}</span>}</span>
                {slow>0&&<span><i className="slow"/>{slow} {t('Réponse lente')}</span>}
                {offline>0&&<span><i className="offline-dot"/>{offline} {t('Indisponible')}</span>}
                {monitor.busy&&<span>{t('Vérification…')}</span>}
              </div>
              <div className="dock-bars">{checks.map((c,i)=><i key={i} className={'health-'+c?.state}/>)}</div>
              {last>0&&<small>{t('Dernière vérification')} · {time(last)}</small>}
              {view&&enabled.map(a=><div key={a.url} className="dock-addon"><strong>{sources.find(s=>s.url===a.url)?.manifest.name ?? new URL(a.url).hostname}</strong><AddonHealthStatus enabled health={monitor.health[a.url]}/></div>)}
              {view&&<button className="secondary" disabled={monitor.busy} onClick={monitor.refresh}><RefreshCw size={16}/>{t('Vérifier les addons')}</button>}
            </>}
          </section>}
          {view && <button className="dock-all" onClick={()=>go(view)}>{view==='calendar'?t('Calendrier'):view==='addons'?t('Addons'):t('Toutes les notifications')}<ChevronRight size={18}/></button>}
        </div>
        <footer>{editor}</footer>
      </div>
    </DialogShell>}
  </>
}
