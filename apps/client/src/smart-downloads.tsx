import { useState,useEffect,useRef } from 'react'
import { invoke,isTauri } from '@tauri-apps/api/core'
import type { Addon, Meta, Progress, Settings, Stream } from './types'
import { readSecure,writeSecure,isAndroid } from './platform'
import { streams,playbackUrl } from './addons'
import { equivalentSources } from './source-preferences'
import { isWatched } from './progress'
import { t } from './i18n'
import type { OfflineItem } from './downloads'

export type Policy={next:boolean;cleanup:boolean;hours:number;pinned:string[]}
const defaults:Policy={next:false,cleanup:false,hours:24,pinned:[]}
export function useSmartDownloads(scope:string,fail:(e:unknown)=>void,restored:boolean){
  const [record,set]=useState<{scope:string;all:Record<string,Policy>}>()
  const key='smartDownloads'
  useEffect(()=>{
    let active=true
    if(restored&&isTauri())void readSecure(key).then(raw=>{
      const all=JSON.parse(raw||'{}')
      if(active)set({scope,all})
    }).catch(fail)
    return ()=>{active=false}
  },[scope,restored])
  const ready=!!record&&record.scope===scope
  const policy=ready?record.all[scope]??defaults:defaults
  const now=useRef(policy)
  now.current=policy
  const update=(patch:Partial<Policy>)=>{
    if(!ready)return
    const all={...record.all,[scope]:{...policy,...patch}}
    set({scope,all})
    void writeSecure(key,JSON.stringify(all)).catch(e=>{set(s=>s?.all===all?record:s);fail(e)})
  }
  return {ready,policy,update,now,all:ready?record.all:undefined}
}
export function SmartControls({config}:{config:ReturnType<typeof useSmartDownloads>}){
  const {policy,update,ready}=config
  const toggle=(key:'next'|'cleanup',label:string)=> <button className="row" role="switch" aria-checked={policy[key]} disabled={!ready} onClick={()=>update({[key]:!policy[key]})}>
    <strong>{t(label)}</strong><span className={'switch '+(policy[key]?'on':'')}><span/></span></button>
  return <section className="smart-controls">
    {toggle('next','Épisode suivant')}
    <small>{t('Télécharger le prochain épisode au début de la lecture si une source compatible est disponible.')}</small>
    {toggle('cleanup','Effacer les épisodes terminés')}
    <small>{t('Uniquement les téléchargements automatiques. Les épisodes épinglés sont conservés.')}</small>
    {policy.cleanup&&<label className="row">{t('Délai avant suppression')}<select value={policy.hours} onChange={e=>update({hours:Number(e.target.value)})}>{[1,24,48,72,168].map(h=><option key={h} value={h}>{h} h</option>)}</select></label>}
  </section>
}
export function mayQueue(meta:Meta,videoId:string,profileId:string,accountId:string,progress:Progress[],items:OfflineItem[]){
  return !!videoId&&meta.type!=='movie'&&!meta.shuffleEpisode&&
    !progress.some(p=>p.type===meta.type&&p.id===meta.id&&p.videoId===videoId&&isWatched(p))&&
    !items.some(i=>i.meta.profileId===profileId&&i.meta.accountId===accountId&&i.meta.meta.type===meta.type&&i.meta.meta.id===meta.id&&i.meta.videoId===videoId)
}
export async function smartDownload(meta:Meta,videoId:string,profileId:string,accountId:string,progress:Progress[],addons:Addon[],
  settings:Settings,current:()=>boolean,rank:(s:Stream[])=>Stream[]){
  if(!current()||!navigator.onLine||!videoId)return
  const {items}=await invoke<{items:OfflineItem[]}>('download_list')
  if(!mayQueue(meta,videoId,profileId,accountId,progress,items)||!current())return
  const pool=await streams(addons,meta.type,videoId)
  const stream=equivalentSources(rank(pool.items),settings,meta).equivalent
  if(!current()||!stream?.url)return
  const url=playbackUrl(stream)
  if(/\.(?:mpd|m3u8)$/i.test(new URL(url).pathname))return
  if(!isAndroid()&&settings.downloadWifiOnly&&!(await invoke<boolean>('wifi_connection')))return
  const episode=meta.videos?.find(v=>v.id===videoId)
  if(!episode||!current())return
  await invoke('download_start',{url,title:meta.name+' · S'+episode.season+' E'+episode.episode,
    metadata:{automatic:true,meta:{id:meta.id,type:meta.type,name:meta.name,poster:meta.poster,category:meta.category,ageRating:meta.ageRating??meta.certification},videoId,accountId,profileId},
    headers:stream.behaviorHints?.proxyHeaders?.request??{},wifiOnly:settings.downloadWifiOnly})
}
