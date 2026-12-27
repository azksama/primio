import { useEffect, useRef, useState } from 'react'
import { circleCode, partyCode, JoinField, InviteCode } from './invitation'
export { circleCode } from './invitation'
import { Repeat2,ArrowLeft, CalendarPlus, Check, ChevronRight, History, ListVideo, Play, Plus, RefreshCw, Trash2, Users, X } from 'lucide-react'
import { episodeOrigin } from './anime-seasons'
import { DialogShell } from './dialog-shell'
import { locale, t } from './i18n'
import { api } from './platform'
import type { PartySeed } from './watch-party'
import './circles.css'

export type Media = { name:string; type:'movie'|'series'|'anime'; id:string; videoId:string }
export type BoundCircle = Pick<Circle,'id'|'name'|'owner'>
type Circle = {
  id:string; name:string; owner:boolean; invite?:string; joinCode?:string
  members: {id:string; name:string; me:boolean; owner:boolean}[]
  items: {id:string; media:Media}[]
  events: {id:string; media:Media; startsAt:number; organizer:boolean; attending:boolean|null; going:number}[]
  history: {id:string; media:Media; startedAt:number}[]
  resume?:{media:Media;position:number;updatedAt:number}
  active?:{code:string;media:Media}
}
type Reply = {circles:Circle[]; circleId?:string}
// Only an explicitly attached guest checks for a new screening while browsing.
export function CircleSession({room,token,open,join,detach}:{
  room:BoundCircle;token:string;open:()=>void;join:(code:string)=>void;detach:(value:undefined)=>void
}) {
  const [live,setLive] = useState<Circle['active']>()
  useEffect(()=>{
    if(room.owner) return
    let disposed=false, reading=false
    async function refresh() {
      if(document.hidden||reading) return
      reading=true
      try {
        const response=await api<Reply>('/account/circles','POST',{action:'list'},token)
        const current=response.circles.find(c=>c.id===room.id)
        if(disposed) return
        if(!current) detach(undefined)
        else setLive(current.active)
      } catch { if(!disposed) setLive(undefined) }
      finally { reading=false }
    }
    void refresh()
    const timer=setInterval(refresh,8000)
    window.addEventListener('focus',refresh)
    return ()=>{disposed=true;clearInterval(timer);window.removeEventListener('focus',refresh)}
  },[room,token,detach])
  return <div className="circle-session">
    <button onClick={live?()=>join(live.code):open}>
      {live?<Play/>:<Users/>}<span>{live?t('Rejoindre la séance')+' · '+display(live.media):room.name+' · '+(room.owner?t('Hôte'):t('En groupe'))}</span>
    </button>
    <button className="icon" aria-label={t('Annuler')+' · '+room.name} onClick={()=>detach(undefined)}><X/></button>
  </div>
}

type Section = 'overview'|'items'|'events'|'history'|'members'
type Confirm = {label:string; action:string; fields?:object}
type Props = {
  token:string; seed?:PartySeed; invite?:string; initialId?:string; onClose:()=>void
  bound?:BoundCircle; onBind:(circle?:BoundCircle)=>void
  planning?:boolean
  onStart:(id:string, media:Media,permanent?:boolean)=>Promise<void>; onJoin:(code:string)=>void
}

function selectedMedia(seed?:PartySeed):Media|undefined {
  if (!seed) return
  const {name,id,type}=episodeOrigin(seed.meta,seed.videoId)
  if (type==='movie'||type==='series'||type==='anime') return {id,type,name:name.slice(0,240),videoId:seed.videoId}
}
function display(media:Media) {
  const match=media.type!=='movie' && /:(\d+):(\d+)$/.exec(media.videoId)
  return match ? media.name+' · S'+match[1]+' E'+match[2] : media.name
}
const dateLabel=(ms:number)=>new Date(ms).toLocaleString(locale(),{dateStyle:'medium',timeStyle:'short'})
export function localDate(date:Date) {
  return new Date(date.getTime()-date.getTimezoneOffset()*60_000).toISOString().slice(0,16)
}
export function eventTime(input:string,now:number) {
  const date=new Date(input)
  const ms=date.getTime()
  if (ms>now && ms<=now+366*86400_000 && localDate(date)===input) return ms
}

export function Circles({token,seed,planning,invite,initialId,bound,onBind,onClose,onJoin,onStart}:Props) {
  const [rooms,setRooms]=useState<Circle[]>()
  const [id,setId]=useState(initialId ?? (!seed && !invite ? bound?.id : undefined))
  const [section,setSection]=useState<Section>(initialId?'events':'overview')
  const [name,setName]=useState('')
  const [input,setInput]=useState(invite??'')
  const [form,setForm]=useState<'join'|'create'>(invite?'join':'create')
  const [plan,setPlan]=useState<Media>()
  const [when,setWhen]=useState('')
  const [confirm,setConfirm]=useState<Confirm>()
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const revision=useRef(0), locked=useRef(false), scroll=useRef<HTMLDivElement>(null)
  const room=rooms?.find(c=>c.id===id)
  useEffect(()=>{
    if(rooms && bound && !rooms.some(r=>r.id===bound.id)) onBind()
  },[rooms,bound,onBind])
  const media=selectedMedia(seed)
  const code=circleCode(input)
  const liveCode=partyCode(input)
  const link=room?.invite?'https://primio.azks.fr/watch#circle-'+room.invite:''
  const startsAt=eventTime(when,Date.now())
  const sections=[
    ['items', ListVideo,t('Liste commune')], ['events',CalendarPlus,t('Soirées')],
    ['history',History,t('Historique')], ['members',Users,t('Membres')],
  ] as const

  function select(next?:string,tab:Section=seed?'items':'overview') {
    setId(next);setSection(tab);setPlan(undefined);setConfirm(undefined);setError('')
  }
  useEffect(()=>{scroll.current?.scrollTo(0,0)},[id,section,plan,confirm])
  useEffect(()=>{
    let reading=false
    async function read() {
      if(locked.current||reading||document.hidden) return
      reading=true
      const gen=++revision.current
      try {
        const response=await api<Reply>('/account/circles','POST',{action:'list'},token)
        if(gen===revision.current) setRooms(response.circles)
      } catch {
        if(gen===revision.current) setError(t('Vérifiez votre connexion et actualisez le salon.'))
      } finally { reading=false }
    }
    void read()
    const timer=setInterval(read,15_000)
    window.addEventListener('focus',read)
    return ()=>{revision.current++;clearInterval(timer);window.removeEventListener('focus',read)}
  },[token])
  async function send(action:string,fields:object={}) {
    if(locked.current) return
    locked.current=true
    const gen=++revision.current
    setBusy(true);setError('')
    try {
      const result=await api<Reply>('/account/circles','POST',{action,...(room?{circleId:room.id}:{}),...fields},token)
      if(action!=='list') window.dispatchEvent(new Event('primio-agenda'))
      if(gen!==revision.current) return
      setRooms(result.circles);setConfirm(undefined)
      if(action==='create'||action==='join') {
        setName('');setInput('');select(result.circleId,!seed?'overview':'items')
        if(planning&&media)schedule(media)
      }
      if(action==='schedule') select(id,'events')
      if(action==='follow'||action==='unfollow')select(id,'overview')
      if(action==='leave'||action==='delete') select()
    } catch (e) {
      if(gen!==revision.current) return
      const status=(e as {status?:number}).status
      setError(status===404||status===403?t('Ce salon ou ce lien n’est plus disponible.'):
        status===409&&(action==='follow'||action==='unfollow')?t('La série a changé. Actualisez le salon.'):
        status===409?t('Limite du salon atteinte.'): status===400?t('Vérifiez les informations saisies.'):
        t('Vérifiez votre connexion et actualisez le salon.'))
      setConfirm(undefined)
    } finally {locked.current=false;setBusy(false)}
  }
  function schedule(item:Media) {
    const next=new Date()
    next.setHours(20,30,0,0)
    if(next.getTime()<=Date.now()) next.setDate(next.getDate()+1)
    setWhen(localDate(next));setPlan(item);setError('')
  }
  async function resume(){
    if(!room?.resume||room.active||locked.current)return
    locked.current=true;setBusy(true)
    try{await onStart(room.id,room.resume.media,true)}
    finally{locked.current=false;setBusy(false)}
  }
  const follow=(item:Media,extended=false)=>room?.owner&&item.type!=='movie'&&!room.active&&
    !(room.resume?.media.id===item.id&&room.resume.media.type===item.type&&room.resume.media.videoId===item.videoId)&&
    <button className={extended?'secondary':'icon'} title={t('Séance permanente')} aria-label={t('Séance permanente')+' · '+display(item)}
      onClick={()=>setConfirm({label:(room.resume?t('Remplacer la série du salon ?'):t('Mémoriser la progression du salon ?'))+' · '+display(item),
        action:'follow',fields:{media:item,expected:room.resume?.updatedAt}})}>
      <Repeat2/>{extended&&t('Séance permanente')}</button>
  const start=(item:Media)=>room && !room.active && <button className="icon" aria-label={t('Lancer la séance')+' · '+display(item)}
    title={t('Lancer la séance')} onClick={async()=>{
      if(locked.current)return
      locked.current=true;setBusy(true)
      try { await onStart(room.id,item) } finally { locked.current=false;setBusy(false) }
    }}><Play/></button>
  const calendar=(item:Media)=><button className="icon" aria-label={t('Planifier une soirée')+' · '+display(item)}
    title={t('Planifier une soirée')} onClick={()=>schedule(item)}><CalendarPlus/></button>
  const title=t('Salons entre amis')
  const goBack=()=>{if(confirm||plan) select(id,section);else if(room&&section!=='overview'&&!seed) select(id,'overview');else if(room) select();else onClose()}
  const added=media && room?.items.some(({media:m})=>m.id===media.id&&m.videoId===media.videoId&&m.type===media.type)
  return <DialogShell title={title} className="circles-dialog" onClose={()=>{if(!busy) goBack()}}>
    {!room && <div className="watch-banner"><div><img src="/brand/mark.svg" alt=""/>primio</div><strong>Watch<span>Party</span></strong></div>}
    <div className="dialog-head">
      {room?<button className="icon" disabled={busy} onClick={goBack} aria-label={t('Retour')}><ArrowLeft/></button>:<Users/>}
      <h2>{room?.name??title}</h2>
      <button className="icon" disabled={busy} onClick={()=>void send('list')} aria-label={t('Actualiser')}><RefreshCw/></button>
      <button className="icon" disabled={busy} aria-label={t('Fermer')} onClick={onClose}><X/></button>
    </div>
    {error&&<p role="alert">{error}</p>}
    <div ref={scroll} className="circle-scroll">
    <fieldset disabled={busy} aria-busy={busy}>
      {!rooms ? !error&&<p role="status">{t('Chargement…')}</p> : !room ? <>
        {media&&<div className="circle-feature"><small>{t(planning?'Programmer une séance':'Ajouter au salon')}</small><strong>{display(media)}</strong></div>}
        {rooms.map(c=><button key={c.id} className="circle-row" onClick={()=>{select(c.id);if(planning&&media)schedule(media)}}>
          <Users/><span><strong>{c.name}</strong><small>{c.members.length}/8 · {c.active?t('En cours de lecture'):c.events.length?t('Soirées')+' · '+dateLabel(c.events[0].startsAt):t('Liste commune')+' · '+c.items.length}</small></span><ChevronRight/>
        </button>)}
        <div className="circle-nav">
          <button aria-pressed={form==='create'} onClick={()=>setForm('create')}>{t('Créer un salon')}</button>
          <button aria-pressed={form==='join'} onClick={()=>setForm('join')}>{t('Rejoindre')}</button>
        </div>
        {form==='create'?<form onSubmit={e=>{e.preventDefault();if(name.trim()) void send('create',{name:name.trim()})}}>
          <label>{t('Nom du salon')}<input maxLength={80} required value={name} onChange={e=>setName(e.target.value)}/></label>
          <small>{t('Salon privé sur invitation, jusqu’à 8 personnes.')}</small>
          <button className="primary" disabled={!name.trim()}><Plus/>{t('Créer un salon')}</button>
        </form>:<form onSubmit={e=>{e.preventDefault();if(code) void send('join',{invite:code}); else if(liveCode) onJoin(liveCode)}}>
          <JoinField value={input} change={setInput}/>
          <button className="primary" disabled={!code&&!liveCode}><Users/>{t('Rejoindre le salon')}</button>
        </form>}
      </>:confirm?<>
        <h3>{confirm.label}</h3>
        {confirm.action==='follow'&&<p className="muted">{t('Tous les membres verront l’épisode et le point de reprise communs. La progression personnelle reste indépendante.')}</p>}
        <button className="primary" onClick={()=>void send(confirm.action,confirm.fields)}>{t('Confirmer')}</button>
        <button className="secondary" onClick={goBack}>{t('Annuler')}</button>
      </>:plan?<form onSubmit={e=>{
        e.preventDefault()
        const time=eventTime(when,Date.now())
        if(time) void send('schedule',{media:plan,startsAt:time})
        else setError(t('Vérifiez les informations saisies.'))
      }}>
        <h3>{display(plan)}</h3>
        <label>{t('Date et heure locales')}<input type="datetime-local" value={when} required min={localDate(new Date())}
          max={localDate(new Date(Date.now()+366*86400_000))} onChange={e=>setWhen(e.target.value)}/></label>
        <p className="muted">{t('Tous les membres sont invités. Rappel 15 min avant pour les participants confirmés.')}</p>
        <button className="primary" disabled={!startsAt}><CalendarPlus/>{t('Planifier une soirée')}</button>
      </form>:<>
        {room.active&&<div className="circle-feature"><strong>{display(room.active.media)}</strong>
          <button className="primary" onClick={()=>onJoin(room.active!.code)}><Play/>{t('Rejoindre la séance')}</button></div>}
        {media&&!added&&section==='items'&&<div className="circle-feature"><strong>{display(media)}</strong>
          <div className="circle-tools">
            <button className="secondary" onClick={()=>{setSection('items');void send('add',{media})}}>
              <Plus/>{t('Ajouter au salon')}
            </button>{calendar(media)}{start(media)}{follow(media,true)}
          </div></div>}
        {room.resume&&(section==='overview'||section==='items')&&<article className="circle-resume">
          <small><Repeat2 size={17}/>{t('Séance permanente')}</small>
          <strong>{display(room.resume.media)}</strong>
          <p>{t('Point de reprise commun')} · {Math.floor(room.resume.position/60)}:{String(Math.floor(room.resume.position%60)).padStart(2,'0')}</p>
          <div className="circle-tools">
            {room.owner&&!room.active&&<button className="primary" onClick={()=>void resume()}><Play/>{t('Reprendre ensemble')}</button>}
            {calendar(room.resume.media)}
            {room.owner&&<button className="icon" aria-label={t('Arrêter le suivi du salon')}
              onClick={()=>setConfirm({label:t('Effacer le point de reprise commun ?'),action:'unfollow',fields:{expected:room.resume!.updatedAt}})}><X/></button>}
          </div>
        </article>}
        {section==='overview'&&<>
          {!seed && <div className="circle-feature">
            <strong>{room.owner?t('Hôte'):t('Membres')} · Watch Party</strong>
            <button className={bound?.id===room.id?'secondary':'primary'} onClick={()=>{
              onBind(bound?.id===room.id ? undefined : {id:room.id,name:room.name,owner:room.owner})
              onClose()
            }}>{bound?.id===room.id?<><X/>{t('Annuler')}</>:<><Users/>{t('Explorer')} · {t('En groupe')}</>}</button>
          </div>}
          <button className="circle-summary" onClick={()=>select(id,'members')}>
            <Users/><span>{room.members.length} / 8</span><strong>{room.owner?t('Inviter'):t('Membres')}</strong><ChevronRight/>
          </button>
          <div className="circle-title"><h3>{t('Soirées')}</h3>
            <button className="icon" aria-label={t('Planifier une soirée')} onClick={()=>select(id,'items')}><CalendarPlus/></button>
          </div>
          {room.events.length===0?<p className="muted">{t('Planifiez une soirée depuis la liste commune.')}</p>:
            <button className="circle-row" onClick={()=>select(id,'events')}>
              <span><small>{dateLabel(room.events[0].startsAt)}</small><strong>{display(room.events[0].media)}</strong>
              <small>{t('Participations confirmées')+' · '+room.events[0].going}</small></span><ChevronRight/>
            </button>}
          {sections.filter(([key])=>key!=='events'||room.events.length>1).map(([key,Icon,label])=> <button key={key} className="circle-row" onClick={()=>select(id,key)}>
            <Icon/><strong>{label}</strong>
            {key==='items'&&<small>{room.items.length}</small>}{key==='events'&&<small>{room.events.length}</small>}<ChevronRight/>
          </button>)}
        </>}
        {section!=='overview'&&<div className="circle-nav">{sections.map(([key,Icon,label])=><button key={key} aria-pressed={section===key}
          onClick={()=>select(id,key)}><Icon/>{label}</button>)}</div>}
        {section==='items'&&<>
          {!room.items.length&&<p className="muted">{t('Sur une fiche, ouvrez le menu puis choisissez « Salons entre amis ».')}</p>}
          {room.items.map(item=><div className="circle-row" key={item.id}>
            <strong>{display(item.media)}</strong>{start(item.media)}{calendar(item.media)}{follow(item.media)}
            <button className="icon" aria-label={t('Supprimer')+' · '+display(item.media)} onClick={()=>setConfirm({label:t('Supprimer')+' · '+display(item.media)+' ?',action:'remove',fields:{itemId:item.id}})}><Trash2/></button>
          </div>)}
        </>}
        {section==='events'&&<>
          {!room.events.length&&<p className="muted">{t('Planifiez une soirée depuis la liste commune.')}</p>}
          {room.events.map(event=><article key={event.id}>
            <div className="circle-row"><span><small>{dateLabel(event.startsAt)}</small><strong>{display(event.media)}</strong>
              <small>{t('Participations confirmées')+' · '+event.going}</small></span>{start(event.media)}
              {(room.owner||event.organizer)&&<button className="icon" aria-label={t('Annuler la soirée')} onClick={()=>setConfirm({label:t('Annuler la soirée')+' ?',action:'cancel',fields:{eventId:event.id}})}><Trash2/></button>}
            </div>
            <div className="circle-tools">{[true,false].map(attending=><button key={String(attending)} aria-pressed={event.attending===attending}
              onClick={()=>{if(event.attending!==attending) void send('rsvp',{eventId:event.id,attending})}}>
              {event.attending===attending&&<Check/>}{attending?t('Je participe'):t('Je décline')}</button>)}</div>
          </article>)}
        </>}
        {section==='history'&&<>
          {!room.history.length&&<p className="muted">{t('Aucune séance pour le moment.')}</p>}
          {room.history.map(entry=><div key={entry.id} className="circle-row"><span><strong>{display(entry.media)}</strong><small>{dateLabel(entry.startedAt)}</small></span>{start(entry.media)}{calendar(entry.media)}{follow(entry.media)}</div>)}
        </>}
        {section==='members'&&<>
          {link&&<InviteCode key={link} code={room.joinCode} link={link} circle
            onRotate={()=>setConfirm({label:t('Invalider le code et le lien actuels ?'),action:'rotate'})}/>}
          {room.members.map(m=><div className="circle-row" key={m.id}><Users/><strong>{m.name}</strong>
            {m.owner?<small>{t('Hôte')}</small>:room.owner&&<button className="icon" aria-label={t('Exclure')+' · '+m.name} onClick={()=>setConfirm({label:t('Exclure')+' · '+m.name+' ? '+t('Le code et le lien seront renouvelés.'),action:'kick',fields:{memberId:m.id}})}><X/></button>}
          </div>)}
          <button className="secondary" onClick={()=>setConfirm(room.owner
            ?{action:'delete',label:t('Supprimer ce salon, sa liste et son historique pour tous ?')}
            :{action:'leave',label:t('Quitter le salon')+' ?'})}>{room.owner?t('Supprimer le salon'):t('Quitter le salon')}</button>
        </>}
      </>}
    </fieldset>
    </div>
  </DialogShell>
}
