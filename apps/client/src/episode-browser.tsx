import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { DialogShell } from './dialog-shell'
import { t } from './i18n'
import { isWatched } from './progress'
import type { Meta, Progress } from './types'

type Video = NonNullable<Meta['videos']>[number]
export function ranges<T>(values:T[], size:number) {
  return Array.from({length:Math.ceil(values.length/size)},(_,i)=>values.slice(i*size,(i+1)*size))
}

export function SeasonMenu({seasons,current,meta,progress,onPick}:{
  seasons:number[];current:number;meta:Meta;progress:Progress[];onPick:(n:number)=>void
}) {
  const groups = ranges(seasons,10)
  const [group,setGroup]=useState<number>()
  const open=group!==undefined
  const label=(n:number)=>n===0?t('Hors-série'):t('Saison {n}',{n})
  const ref=useRef<HTMLButtonElement>(null)
  useLayoutEffect(()=>{
    if(!open)return
    ref.current?.scrollIntoView({block:'nearest',inline:'center'})
  },[open])
  const stats=new Map<number,{count:number;watched:number}>()
  if(open){
    const watched=new Set(progress.filter(p=>p.type===meta.type&&isWatched(p)).map(p=>p.videoId))
    for(const video of meta.videos??[]){
      const n=video.season??1
      const value=stats.get(n)??{count:0,watched:0}
      value.count++
      if(watched.has(video.id))value.watched++
      stats.set(n,value)
    }
  }
  return <>
    {seasons.length>1&&seasons.length<=4&&<nav className="short-seasons" aria-label={t('Saisons')}>
      {seasons.map(n=><button key={n} aria-pressed={current===n} onClick={()=>onPick(n)}>{label(n)}</button>)}
    </nav>}
    <button className="season-select" disabled={seasons.length<2} aria-expanded={open} aria-haspopup="dialog"
      onClick={()=>setGroup(Math.max(0,groups.findIndex(g=>g.includes(current))))}>
      {label(current)}{seasons.length>1&&<ChevronDown size={18}/>}
    </button>
    {open&&<DialogShell className="season-dialog" title={t('Saisons')} onClose={()=>setGroup(undefined)}>
      <div className="dialog-head"><h2>{t('Saisons')} <small>{seasons.length}</small></h2>
        <button className="icon" aria-label={t('Fermer')} onClick={()=>setGroup(undefined)}><X/></button></div>
      {groups.length>1&&<nav className="season-ranges">{groups.map((row,i)=>
        <button key={i} ref={i===group?ref:undefined} aria-pressed={i===group} onClick={()=>setGroup(i)}>
          {row[0]} – {row.at(-1)}
        </button>)}</nav>}
      <div className="season-rows">
        {groups[group]?.map(n=>{
          const {count,watched}=stats.get(n)??{count:0,watched:0}
          return <button key={n} aria-pressed={current===n} onClick={()=>{onPick(n);setGroup(undefined)}}>
            <strong>{label(n)}</strong><small>{count} {t(count===1?'Épisode':'Épisodes').toLocaleLowerCase()}</small>
            {!!watched&&<span>{watched} / {count}</span>}{n===current&&<Check size={18}/>}
          </button>
        })}
      </div>
    </DialogShell>}
  </>
}

// Page by real episode positions. Anime catalogues can skip numbers or use
// absolute numbering across seasons. Limit both the DOM and image requests.
export function EpisodeBrowser({items,currentId,renderItem}:{
  items:Video[];currentId?:string;renderItem:(v:Video)=>ReactNode
}){
  const blockSize=24
  const active=Math.max(0,items.findIndex(v=>v.id===currentId))
  const [part,setPart]=useState(()=>Math.floor(active/blockSize))
  const [offset,setOffset]=useState(0)
  const [vertical,setVertical]=useState(()=>matchMedia('(max-width:799px)').matches)
  const [showEarlier,setShowEarlier]=useState(false)
  useLayoutEffect(()=>{
    const query=matchMedia('(max-width:799px)')
    const update=()=>setVertical(query.matches)
    query.addEventListener('change',update)
    return ()=>query.removeEventListener('change',update)
  },[])
  const rail=useRef<HTMLDivElement>(null)
  const selected=useRef<HTMLButtonElement>(null)
  const pages=ranges(items,blockSize)
  const page=Math.min(part,Math.max(0,pages.length-1))
  const group=pages[page]??[]
  const first=vertical&&!showEarlier&&page===Math.floor(active/blockSize)&&active%blockSize>=3?active%blockSize-1:0
  useLayoutEffect(()=>{setPart(Math.floor(active/blockSize));setShowEarlier(false)},[active])
  useLayoutEffect(()=>{
    const marker=selected.current
    if(marker?.parentElement){
      const nav=marker.parentElement
      nav.scrollLeft+=marker.getBoundingClientRect().left-nav.getBoundingClientRect().left-(nav.clientWidth-marker.clientWidth)/2
    }
    const track=rail.current
    if(!track)return
    const index=vertical||page!==Math.floor(active/blockSize)||active%blockSize<4?0:active%blockSize-1
    const child=track.children[index] as HTMLElement|undefined
    track.scrollLeft=child?child.offsetLeft-track.offsetLeft:0
    setOffset(index)
  },[active,page,vertical])
  function move(delta:number){
    const track=rail.current
    if(!track)return
    if(delta>0&&track.scrollLeft+track.clientWidth>=track.scrollWidth-2)setPart(Math.min(page+1,pages.length-1))
    else if(delta<0&&track.scrollLeft<2)setPart(Math.max(0,page-1))
    else track.scrollBy({left:track.clientWidth*delta,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  }
  return <>
    {pages.length>1&&<nav className="episode-ranges">{pages.map((row,i)=>
      <button key={i} ref={i===page?selected:undefined} aria-pressed={i===page} onClick={()=>setPart(i)}>
        {row[0].episode??i*blockSize+1} – {row.at(-1)?.episode??i*blockSize+row.length}
      </button>)}</nav>}
    {first>0&&<button className="episode-previous" onClick={()=>setShowEarlier(true)}><ChevronLeft size={18}/>{t('Précédent')} · {group[0].episode??1} – {group[first-1].episode??first}</button>}
    <div ref={rail} className="episode-list" onScroll={e=>{
      const track=e.currentTarget
      const stride=(track.children[1] as HTMLElement)?.offsetLeft-(track.children[0] as HTMLElement)?.offsetLeft
      if(stride>0)setOffset(Math.round(track.scrollLeft/stride))
    }}>{group.slice(first).map(renderItem)}</div>
    {group.length>3&&<div className="episode-pager">
      <button className="icon" aria-label={t('Précédent')} disabled={page===0&&offset===0} onClick={()=>move(-1)}><ChevronLeft/></button>
      <span>{page*blockSize+offset+1} / {items.length}</span>
      <button className="icon" aria-label={t('Suivant')} onClick={()=>move(1)}><ChevronRight/></button>
    </div>}
  </>
}
