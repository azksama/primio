import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, Play, RotateCcw, Users } from 'lucide-react'
import { Connection,partyRequest,type Room } from './watch-party'
import { InviteCode } from './invitation'
import { MediaImage } from './media-image'
import { t } from './i18n'
import type {Meta,Stream} from './types'

export function Waiting({room,token,stream,meta,change,start,exit}:{
  room:Room;token:string;stream:Stream;meta:Meta;change:(room:Room)=>void;start:()=>void;exit:()=>void
}){
  const [snapshot,update]=useState(room), [busy,lock]=useState(false),[offline,retry]=useState(false)
  const [error,warn]=useState('')
  const version=useRef(0), launched=useRef(false)
  const latest=useRef({change,start})
  latest.current={change,start}
  const people=snapshot.participants??[]
  const me=people.find(p=>p.id===snapshot.me)
  const ready=people.filter(p=>p.prepared||p.state==='ready')
  const everyone=!!people.length&&ready.length===people.length
  const accept=(s:Room)=>{
    if(s.epoch!==room.epoch||s.videoId!==room.videoId){latest.current.change(s);return}
    update(s);retry(false)
    if(s.started&&s.participants?.some(p=>p.id===s.me&&p.prepared)&&!launched.current){
      launched.current=true
      latest.current.start()
    }
  }
  useEffect(()=>{
    const seq=++version.current
    if(busy)return
    let timer:number
    const poll=async()=>{
      try{
        const s=await partyRequest(token,'status',{code:room.code})
        if(seq===version.current)accept(s)
      }catch{if(seq===version.current)retry(true)}
      if(seq===version.current&&!launched.current)timer=window.setTimeout(poll,1600)
    }
    void poll()
    return ()=>{++version.current;clearTimeout(timer)}
  },[room.code,token,busy])
  useEffect(()=>()=>{++version.current},[])
  const send=async(action:string,back=false)=>{
    if(busy||launched.current)return
    ++version.current;lock(true);warn('')
    const code=room.code, epoch=room.epoch
    try{
      const data=await partyRequest(token,action,{code,epoch})
      if(!alive.current)return
      if(back)change(data);else accept(data)
    }catch{if(alive.current)warn(t('Impossible de confirmer. Vérifiez le statut du salon.'))}
    finally{if(alive.current)lock(false)}
  }
  const alive=useRef(true)
  useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
  return <section className="waiting">
    <button className="waiting-title" aria-label={t('Ma source')} disabled={busy} onClick={()=>void send('unprepare',true)}>
      <MediaImage src={meta.background||meta.poster}/>
      <span><strong>{meta.name}</strong><small>{[t('Ma source'),stream.addonName||stream.name].filter(Boolean).join(' · ')}</small></span>
      <ChevronRight size={18}/></button>
    <div className="extension-bar"><h3><Users size={18}/> {t('Salle d’attente')}</h3><span>{ready.length} / {people.length} {ready.length===1?t('Prêt').toLowerCase():t('prêts')}</span></div>
    {room.host&&!room.private&&<div className="waiting-invite"><InviteCode link={'https://primio.azks.fr/watch#'+room.code} code={room.joinCode}/></div>}
    {people.map(p=><div className="waiting-row" key={p.id}><b>{p.name.slice(0,1)}</b><strong>{p.name}{p.id===snapshot.me?' · '+t('Vous'):''}<Connection rtt={p.rtt}/></strong>
      {p.prepared||p.state==='ready'?<span><Check size={16}/> {t('Prêt')}</span>:<small>{t(p.state==='choosing'?'Choix de la source':'Chargement')}</small>}</div>)}
    {error&&<p role="alert">{error}</p>}
    {offline&&<p role="status"><RotateCcw size={14}/> {t('Reconnexion…')}</p>}
    {!me?.prepared?<button className="primary" disabled={busy||offline} onClick={()=>void send('prepare')}><Check/>{t('Je suis prêt')}</button>:
      <><button className="primary" disabled={!room.host||!everyone||busy||offline} onClick={()=>void send('launch')}><Play/>{t(!everyone?'En attente des participants':room.host?'Lancer la séance':'En attente de l’hôte')}</button>
      <button className="secondary" disabled={busy} onClick={()=>void send('unprepare')}>{t('Je ne suis plus prêt')}</button></>}
    <button className="leave-room" disabled={busy} onClick={exit}>{t('Quitter')}</button>
  </section>
}
