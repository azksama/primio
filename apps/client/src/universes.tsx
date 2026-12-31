import {QueueButton} from './play-queue'
import type { PrimioPlugin } from '@primio/sdk'
import { useMemo, useState } from 'react'
import { BookMarked, Check, ChevronRight, Play, X } from 'lucide-react'
import { collectionKey } from './library-key'
import { MediaImage } from './media-image'
import { DialogShell } from './dialog-shell'
import { defaultWatchOrder } from './watch-collections'
import { seriesName, negatives, hiddenByProfile } from './taste'
import { viewingStatus } from './library-status'
import { durationMinutes } from './discovery'
import { t } from './i18n'
import type {Meta,UserState} from './types'

type Group={id:string;name:string;items:Meta[];ordered:boolean}
const year=(m:Meta)=>Number((m.releaseInfo||m.released)?.match(/(?:19|20)\d{2}/)?.[0]??9999)
export function universes(s:UserState,pool:Meta[],plugins:PrimioPlugin[]){
  const followed=new Set(s.settings.followedUniverses??[])
  const following=new Set([...s.library,...s.progress,...(s.settings.opinions??[]).filter(p=>p.like)].map(collectionKey))
  const candidates=new Map<string,Meta>()
  for(const m of [...s.progress,...s.library,...pool]){
    const key=collectionKey(m)
    const previous=candidates.get(key)
    candidates.set(key,previous?{...previous,...Object.fromEntries(Object.entries(m).filter(([,v])=>v!=null&&v!==''))}:m)
  }
  const hidden=new Set(negatives(s.settings))
  const groups:Group[]=[], claimed=new Set<string>()
  for(const p of plugins){
    const order=defaultWatchOrder(p)
    if(!order||p.enabled===false)continue
    const entries=[...new Map(order.entries.map(e=>[collectionKey(e),candidates.get(collectionKey(e))??e])).values()].filter(e=>!hiddenByProfile(e,hidden))
    if(entries.length<2)continue
    groups.push({id:p.id,name:p.name,items:entries,ordered:true})
    entries.forEach(e=>claimed.add(collectionKey(e)))
  }
  const sets=new Map<string,Group>()
  for(const [key,m] of candidates){
    if(claimed.has(key)||hiddenByProfile(m,hidden))continue
    const name=seriesName(m.name)
    if(!name||name.length>260)continue
    const id='series:'+name.toLowerCase()
    const group=sets.get(id)??{id,name,items:[] as Meta[],ordered:false}
    group.items.push(m); sets.set(id,group)
  }
  for(const group of sets.values()){
    const distinct=new Set(group.items.map(m=>m.name.trim().toLowerCase()))
    if(distinct.size<2||(!followed.has(group.id)&&!group.items.some(m=>following.has(collectionKey(m)))))continue
    group.items.sort((a,b)=>year(a)-year(b)||a.name.localeCompare(b.name,undefined,{numeric:true}))
    groups.push(group)
  }
  return groups.sort((a,b)=>Number(followed.has(b.id))-Number(followed.has(a.id)))
}
export function Universes({state,pool,plugins,open,play,follow}:{state:UserState;follow:(id:string)=>void;pool:Meta[];plugins:PrimioPlugin[];open:(m:Meta)=>void;play:(m:Meta)=>void}){
  const [id,select]=useState(''),[release,sort]=useState(false)
  const groups=useMemo(()=>universes(state,pool,plugins),[state.library,state.progress,state.settings,pool,plugins])
  if(!groups.length)return null
  const group=groups.find(g=>g.id===id)
  const subscribed=!!state.settings.followedUniverses?.includes(id)
  const items=group?release?[...group.items].sort((a,b)=>year(a)-year(b)):group.items:[]
  const order=items.map(m=>({m,status:viewingStatus(m,state.progress,state.settings)}))
  const current=order.find(v=>v.status==='watching')??order.find(v=>v.status==='planned')??order[0]
  const next=current?.m
  const durations=order.filter(x=>x.status!=='completed').map(({m})=>{
    if(m.type!=='movie')return undefined
    const p=state.progress.find(r=>collectionKey(r)===collectionKey(m))
    return p?.duration?Math.max(0,Math.ceil((p.duration-p.position)/60)):durationMinutes(m.runtime)
  })
  const total=durations.every(n=>n!==undefined)?durations.reduce<number>((a,n)=>a+(n??0),0):0
  return <section className="universes"><h2>{t('Mes univers')}</h2>
    <div className="poster-rail">{groups.map(g=><button key={g.id} onClick={()=>{select(g.id);sort(false)}}>
      <MediaImage src={g.items[0].background||g.items[0].poster}/><span>{state.settings.followedUniverses?.includes(g.id)?<Check/>:<BookMarked/>}{g.name}<small>{g.items.length} {t('titres')}</small></span></button>)}</div>
    {group&&next&&<DialogShell className="universe-route" title={group.name} onClose={()=>select('')}>
      <div className="universe-hero"><MediaImage src={next.background||next.poster}/>
        <button className="icon" aria-label={t('Fermer')} onClick={()=>select('')}><X/></button>
        <div><small>{t('UNIVERS')}</small><h2>{group.name}</h2><p>{next.description}</p>
          <div className="universe-actions"><button className="primary" onClick={()=>{select('');play(next)}}><Play size={16} fill="currentColor"/>{t(current.status==='watching'?'Reprendre':'Regarder')} · {next.name}</button>
          <button className="secondary" aria-pressed={subscribed} onClick={()=>follow(id)}>{subscribed?<Check/>:<BookMarked/>}{t(subscribed?'Suivi':'Suivre')}</button>
          <QueueButton items={order.map(({m})=>m)} close={()=>select('')}/>
          </div></div>
      </div>
      <div className="route-bar"><strong>{t('Parcours')}</strong><span>{order.filter(v=>v.status==='completed').length} / {items.length} {t('terminés')}{total>0&&' · '+total+' min '+t('restantes')}</span>
        {group.ordered?<button className="secondary" onClick={()=>sort(!release)}>{t(release?'Ordre de sortie':'Ordre du plugin')}<ChevronRight/></button>:<small>{t('Ordre de sortie')}</small>}</div>
      <div className="poster-rail">{order.map(({m,status},i)=><button key={collectionKey(m)} aria-current={m===next} onClick={()=>{select('');open(m)}}>
        <MediaImage src={m.background} fallback={m.poster}/><b>{String(i+1).padStart(2,'0')}</b>
        <strong>{m.name}</strong><small>{status==='completed'&&<Check size={16}/>} {[m.releaseInfo,m.runtime].filter(Boolean).join(' · ')}</small></button>)}</div>
    </DialogShell>}
  </section>
}
