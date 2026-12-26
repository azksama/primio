import { useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronRight, Copy, ExternalLink, Trash2 } from 'lucide-react'
import { t } from './i18n'
import { AddonIcon } from './components'
import { Dialog, Empty } from './app-ui'
import { AddonHealthStatus, type useAddonHealth } from './addon-health'
import type { Addon, UserState } from './types'

const labels: Record<string,string> = { catalog:'Catalogues', meta:'Fiches', stream:'Sources vidéo', subtitles:'Sous-titres', addon_catalog:'Addons' }
function capabilities(a?:Addon) {
  return [...new Set(a?.manifest.resources.map(r => typeof r==='string'?r:r.name))]
    .map(name => Object.hasOwn(labels,name)?t(labels[name]):name).join(' · ')
}
type Props = {
  items: UserState['addons']; manifests: Addon[]; health: ReturnType<typeof useAddonHealth>['health']
  move:(index:number,delta:number)=>void; toggle:(url:string)=>void; remove:(url:string)=>void
  copy:(url:string)=>void; configure:(url:string)=>void; loading:boolean
}
export function AddonRoster({ items, manifests, health, move, toggle, remove, copy, configure, loading }:Props) {
  const [sort,setSort]=useState(false),[selected,select]=useState(''),[confirm,setConfirm]=useState(false)
  const rows=items.map((item,index)=>{
    const a=manifests.find(m=>m.url===item.url), h=health[item.url]
    return {...item,index,a,h,name:a?.manifest.name||new URL(item.url).hostname}
  })
  const live=rows.filter(x=>x.enabled && ['online','slow'].includes(x.h?.state))
  const times=live.flatMap(x=>x.h?.ms===undefined?[]:[x.h.ms])
  const active=rows.find(x=>x.url===selected)
  const close=()=>{select('');setConfirm(false)}
  if(!items.length)return <Empty title={t('Aucun addon installé')}>{t('Ajoutez un manifeste Stremio pour commencer.')}</Empty>
  return <section className="extension-roster">
    <p className="extension-stats" aria-live="polite"><b>{live.length} {t(live.length===1?'disponible':'disponibles')}</b>
      {!!times.length && <span>{Math.round(times.reduce((s,n)=>s+n,0)/times.length)} ms {t('en moyenne')}</span>}</p>
    <div className="extension-bar"><h2>{t(sort?'Ordre de priorité':'Installés')}</h2>
      <button className="secondary" aria-pressed={sort} onClick={()=>setSort(!sort)}>{sort?<Check/>:<ArrowUpDown/>}{t(sort?'Terminé':'Réorganiser')}</button></div>
    {rows.map(({url,enabled,name,a,index,h})=><article key={url} className="addon-card extension-row">
      <button className="extension-name" aria-haspopup="dialog" disabled={sort} onClick={()=>{select(url);setConfirm(false)}}>
        <span className="rank">{String(index+1).padStart(2,'0')}</span><AddonIcon key={a?.manifest.logo} logo={a?.manifest.logo}/>
        <span className="grow"><h3>{name}</h3><span>{capabilities(a)||(!a&&enabled&&!loading?t('Le manifeste n’a pas pu être chargé.'):'')}</span>
        {a&&<small className="extension-version">{a.manifest.version}</small>}</span>
      </button>
      {sort?<div className="priority-arrows"><small>{t('Priorité')} {index+1}</small>
        <button className="icon" aria-label={t('Monter ')+name} disabled={!index} onClick={()=>move(index,-1)}><ArrowUp/></button>
        <button className="icon" aria-label={t('Descendre ')+name} disabled={index===items.length-1} onClick={()=>move(index,1)}><ArrowDown/></button></div>:<>
        <AddonHealthStatus health={h} enabled={enabled}/>
        <button role="switch" aria-checked={enabled} aria-label={t('Activer ')+name} className={'switch '+(enabled?'on':'')} onClick={()=>toggle(url)}><span/></button>
        <button className="icon extension-details" aria-label={t('Détails')+' · '+name} onClick={()=>select(url)}><ChevronRight/></button></>}
    </article>)}
    {active&&<Dialog title={active.name} className="extension-sheet" onClose={close}>
      <div className="extension-identity"><AddonIcon logo={active.a?.manifest.logo}/><div>
        {active.a&&<small>Version {active.a.manifest.version}</small>}
        <p>{active.a?.manifest.description}</p></div></div>
      {active.a?.manifest.behaviorHints?.configurable && <button className="primary" onClick={()=>configure(active.url)}><ExternalLink/>{t('Configurer')}</button>}
      <dl><dt>{t('État')}</dt><dd><AddonHealthStatus health={active.h} enabled={active.enabled}/></dd>
        <dt>{t('Priorité')}</dt><dd>{active.index+1} / {items.length}</dd>
        {active.a&&<><dt>{t('Fonctions')}</dt><dd>{capabilities(active.a)}</dd></>}</dl>
      <button className="row" onClick={()=>copy(active.url)}><Copy/>{t('Copier le manifeste')}</button>
      <button className="row remove-extension" onClick={()=>{if(!confirm)return setConfirm(true);remove(active.url);close()}}><Trash2/>{t(confirm?'Confirmer la désinstallation':'Désinstaller')}</button>
    </Dialog>}
  </section>
}
