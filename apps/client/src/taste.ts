import type { Meta, Settings, Progress } from './types'
import { collectionKey } from './library-key'
import { affinity } from './discovery'
import { isWatched } from './progress'
import { ratedTitles } from './profile-media'
import { canonicalGenre } from './genres'
export type Opinion={type:string;id:string;name:string;category?:'anime';like:boolean}
export function express(settings:Settings,m:Meta,like:boolean){
  const key=collectionKey(m), all=settings.opinions??[], previous=all.find(p=>collectionKey(p)===key)
  const next=all.filter(p=>collectionKey(p)!==key)
  if(previous?.like!==like)next.push({type:m.type,id:m.id,name:m.name.slice(0,200),category:m.category,like})
  return {...settings,opinions:next.slice(-500)}
}
export function seriesName(name:string){
  const full=name.normalize('NFKC').trim()
  const main=full.split(/\s*(?::| – | — | - )\s*/)[0].replace(/\s+(?:(?:chapter|part(?:ie)?|volume|vol\.|chapitre)\s+)?(?:[1-9]|1\d|I|II|III|IV|V|VI|VII|VIII|IX|X)$/i,'').trim()
  return main.length>=4?main:''
}
export function causes(m:Meta){
  const saga=seriesName(m.name)
  const list:[string,string][]=[['title',m.type+':'+m.id]]
  if(saga)list.push(['saga',saga])
  for(const name of m.cast?.slice(0,6)??[])list.push(['actor',name])
  for(const name of m.director??[])list.push(['director',name])
  for(const name of m.genres??[])list.push(['genre',canonicalGenre(name)])
  return list.filter(([,v])=>v?.trim()&&v.length<290).map(([field,value])=>({field,value,
    key:field==='title'?value:'@'+field+':'+value.trim().toLowerCase()}))
}
export function hiddenByProfile(m:Meta,excluded:Set<string>){
  return excluded.size>0&&causes(m).some(x=>excluded.has(x.key))
}
export function negatives(settings:Settings){
  return [...new Set([...(settings.dismissedRecommendations??[]),...(settings.opinions??[]).filter(p=>!p.like).map(p=>p.type+':'+p.id)])]
}
export function rankForProfile(items:Meta[],seeds:Meta[],mood:string,progress:Progress[],settings:Pick<Settings,'ratings'|'opinions'>){
  const scores=new Map(ratedTitles(settings.ratings).map(r=>[collectionKey(r.meta),r.score]))
  const votes=new Map(settings.opinions?.map(o=>[collectionKey(o),o.like]))
  const watched=new Set(progress.filter(isWatched).map(collectionKey))
  const weighted=seeds.map(seed=>{
    const key=collectionKey(seed)
    return {seed,weight:1+(votes.get(key)?1:0)+(watched.has(key)?.45:0)+Math.max(0,(scores.get(key)??5)-5)/5}
  })
  const ranked=items.filter(m=>!watched.has(collectionKey(m))&&votes.get(collectionKey(m))!==false).map(meta=>{
    const base=affinity(meta,seeds,mood)
    const evidence=weighted.map(({seed,weight})=>({seed,points:weight*affinity(meta,[seed]).score}))
      .filter(v=>v.points>0).sort((a,b)=>b.points-a.points)
    return {meta,reasons:base.reasons,score:base.score+evidence.reduce((total,x)=>total+x.points,0),evidence}
  }).filter(r=>mood!=='cast'||r.reasons.includes('Acteurs en commun')).sort((a,b)=>b.score-a.score)
  // Delay repeated franchises, without suppressing a small catalogue.
  const seen=new Set<string>(),deferred:typeof ranked=[]
  const first=ranked.filter(item=>{
    const {meta}=item
    const key=seriesName(meta.name).toLowerCase()
    if(key&&seen.has(key)){deferred.push(item);return false}
    if(key)seen.add(key)
    return true
  })
  return first.concat(deferred)
}
