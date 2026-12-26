import type { Meta, UserState } from './types'
import { ratedTitles } from './profile-media'
import { viewingStatus } from './library-status'
import { collectionKey } from './library-key'
import { isAnime } from './preferences'
import { t } from './i18n'
export const sections=['Historique de lecture','Titres terminés','Coups de cœur','Notes sur 10','Titres détestés'] as const
const clean=(s:string)=>s.replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,100)
export function profileContext(s:UserState,enriched:Meta[]) {
  const unique=new Set<string>()
  const rows:{key:string;section:number;title:string;description:string}[]=[]
  function add(section:number,m:Meta,extra=''){
    const title=clean(m.name),key=section+collectionKey(m)
    if(!title||title.includes('://')||unique.has(key)||rows.filter(r=>r.section===section).length>=12)return
    unique.add(key)
    const type=isAnime(m)?'Anime':m.type==='movie'?'Film':'Série'
    rows.push({key,section,title,description:t(sections[section])+' · '+t(type)+' · '+title+extra})
  }
  const recent=[...s.progress].filter(p=>p.watched||p.position>0).sort((a,b)=>b.updatedAt-a.updatedAt)
  for(const p of recent.slice(0,100)){
    add(0,p)
    if(viewingStatus(p,s.progress,s.settings,enriched)==='completed')add(1,p)
  }
  for(const m of s.library.filter(m=>s.settings.titleStates?.some(v=>v.status==='completed'&&v.id===collectionKey(m)))){
    if(viewingStatus(m,s.progress,s.settings,enriched)==='completed')add(1,m)
  }
  for(const opinion of s.settings.opinions??[])add(opinion.like?2:4,opinion)
  for(const {meta,score} of ratedTitles(s.settings.ratings)){
    const explicit=s.settings.opinions?.some(v=>collectionKey(v)===collectionKey(meta))
    if(!explicit&&score>=8)add(2,meta)
    add(3,meta,' · '+Number(score.toFixed(1))+'/10')
    if(!explicit&&score<=3)add(4,meta)
  }
  return rows
}
export function suggestions(rows:ReturnType<typeof profileContext>){
  const used=new Set<string>()
  const hints=[2,1,0,3].flatMap((key)=>{
    const row=rows.find(r=>r.section===key&&!used.has(r.title)&&!rows.some(x=>x.title===r.title&&x.section===4))
    if(!row)return []
    used.add(row.title)
    const ask=[ 'Que regarder après {title} ?', 'Une série comme {title}, sans spoiler ?', 'Un film dans l’esprit de {title} en moins de deux heures ?', 'Quel titre moins connu me conseilles-tu après {title} ?'][key]
    return [{label:row.description,question:t(ask).replace('{title}',()=>row.title)}]
  })
  return hints.concat(['Une comédie à voir ce soir ?', 'Un anime court à découvrir ?', 'Un thriller en moins de deux heures ?'].map(q=>({question:t(q),label:''}))).slice(0,3)
}
