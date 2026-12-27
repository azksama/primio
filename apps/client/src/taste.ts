import type { Meta, Settings, Progress } from './types'
import { collectionKey } from './library-key'
import type { TasteContext } from './taste-memory'
import { affinity,durationMinutes } from './discovery'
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
export function rankForProfile(items:Meta[],seeds:Meta[],mood:string,progress:Progress[],settings:Pick<Settings,'ratings'|'opinions'>,context:TasteContext={}){
  const now=context.now??Date.now(), date=new Date(now)
  const signals=new Map(context.signals?.map(s=>[s.key,s]))
  const recent=new Map<string,Progress>()
  for(const p of progress)if((recent.get(collectionKey(p))?.updatedAt??-1)<p.updatedAt)recent.set(collectionKey(p),p)
  const scores=new Map(ratedTitles(settings.ratings).map(r=>[collectionKey(r.meta),r.score]))
  const votes=new Map(settings.opinions?.map(o=>[collectionKey(o),o.like]))
  const watched=new Set(progress.filter(isWatched).map(collectionKey))
  const weighted=seeds.map(seed=>{
    const key=collectionKey(seed)
    const p=recent.get(key),signal=signals.get(key)
    const days=p?Math.max(0,(now-p.updatedAt)/86400000):Infinity
    const hours=signal?.hour??(p?new Date(p.updatedAt).getHours():-1)
    const gap=Math.abs(date.getHours()-hours)
    const time=hours>=0 && Math.min(gap,24-gap)<=2?.25:0
    const weekend=signal?.weekend===[0,6].includes(date.getDay())?.12:0
    const short=1.2*Math.exp(-days/14)
    const long=1+(votes.get(key)?1.2:0)+(watched.has(key)?.6:0)+Math.max(0,(scores.get(key)??5)-5)/4+Math.min(.9,(signal?.repeat??0)*.3)
    const abandoned=signal?.abandoned||!!(p&&!isWatched(p)&&p.duration>0&&p.position>30&&p.position/p.duration<.22&&days>3)
    return {seed,weight:abandoned&&!votes.get(key)&&!watched.has(key)?-.55:long+short+time+weekend}
  })
  const positive=weighted.filter(x=>x.weight>0)
  const ranked=items.filter(m=>{
    const key=collectionKey(m)
    const minutes=durationMinutes(m.runtime)
    return !watched.has(key)&&votes.get(key)!==false&&(signals.get(key)?.skippedUntil??0)<=now &&
      (!context.minutes||!!minutes&&minutes<=context.minutes)
  }).map(meta=>{
    const base=affinity(meta,positive.map(s=>s.seed),mood)
    const signalsForTitle=signals.get(collectionKey(meta))
    const all=weighted.map(({seed,weight})=>({seed,points:weight*affinity(meta,[seed]).score}))
    const evidence=all.filter(v=>v.points>0).sort((a,b)=>b.points-a.points)
    const total=all.reduce((sum,x)=>sum+x.points,0)
    // An affinity indicator, not a probability. Avoid inventing numbers on a cold start.
    const match=positive.length&&evidence.length ? Math.min(98,Math.round(100*(1-Math.exp(-Math.max(0,total)/(6+positive.length*1.6))))) : undefined
    const penalty=Math.min(18,(signalsForTitle?.impressions??0)*3)*Math.exp(-Math.max(0,now-(signalsForTitle?.at??0))/(7*86400000))
    const discovery=mood==='explore'?Math.max(0,10-Math.abs(3-total))+(Number(meta.imdbRating)||meta.rating||0)*.5:base.score+total
    return {meta,reasons:base.reasons,score:discovery-penalty,match,evidence}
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
