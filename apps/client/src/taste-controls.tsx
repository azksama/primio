import { useState,useRef,useEffect,type MouseEvent,type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Ban, Undo2, Clock3, Ellipsis, ThumbsDown, ThumbsUp, CircleHelp, Play, Info } from 'lucide-react'
import { Dialog } from './app-ui'
import { RecommendationMenu } from './recommendation-menu'
import { t } from './i18n'
import { causes,express } from './taste'
import { collectionKey } from './library-key'
import { MediaImage } from './media-image'
import type {Meta,Settings,UserState} from './types'

export function PosterPreview({meta,open,play,why,render}:{meta:Meta;play:(m:Meta)=>void;why?:()=>void;open:(m:Meta)=>void;render:(events:{enter:(e:MouseEvent<HTMLButtonElement>)=>void;leave:()=>void})=>ReactNode}){
  const [point,setPoint]=useState<{top:number;left:number}>()
  const timer=useRef<number>(0)
  const cancel=()=>{clearTimeout(timer.current)}
  const hide=()=>{cancel();setPoint(undefined)}
  const leave=()=>{cancel();timer.current=window.setTimeout(hide,110)}
  useEffect(()=>cancel,[])
  useEffect(()=>{
    if(!point)return
    const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')hide()}
    document.addEventListener('scroll',hide,true);window.addEventListener('resize',hide);window.addEventListener('keydown',esc)
    return ()=>{document.removeEventListener('scroll',hide,true);window.removeEventListener('resize',hide);window.removeEventListener('keydown',esc)}
  },[point])
  const enter=(e:MouseEvent<HTMLButtonElement>)=>{
    if(document.documentElement.classList.contains('tv-mode') || !matchMedia('(hover:hover) and (pointer:fine)').matches || innerWidth<640||innerHeight<430)return
    cancel()
    const node=e.currentTarget
    timer.current=window.setTimeout(()=>{
      if(!node.isConnected||!node.matches(':hover')||document.querySelector('dialog[open]'))return
      const r=node.getBoundingClientRect()
      setPoint({top:Math.max(14,Math.min(innerHeight-414,r.y+r.height/2-188)),left:Math.max(14,Math.min(innerWidth-374,r.x+r.width/2-180))})
    },520)
  }
  return <>{render({enter,leave})}{point&&createPortal(<aside className="movie-peek" style={point} aria-label={meta.name}
    onMouseEnter={cancel} onMouseLeave={leave} onFocus={cancel}
    onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))leave()}}>
    <MediaImage src={meta.background||meta.poster}/><strong>{meta.name}</strong>
    <small>{[meta.releaseInfo,meta.runtime,...(meta.genres??[]).slice(0,2)].filter(Boolean).join(' · ')}</small>
    {meta.description&&<span>{meta.description}</span>}
    <div>
      <button onClick={()=>{hide();play(meta)}}><Play size={16} fill="currentColor"/>{t('Regarder')}</button>
      <button className="peek-details" onClick={()=>{hide();open(meta)}}><Info size={16}/>{t('Fiche')}</button>
      {why&&<button title={t('Pourquoi ce titre ?')} aria-label={t('Pourquoi ce titre ?')} onClick={()=>{hide();why()}}><CircleHelp size={18}/></button>}
    </div>
    </aside>,document.body)}</>
}
export function TasteButtons({meta,settings,change}:{meta:Meta;settings:Settings;change:(s:Settings)=>void}){
  const current=settings.opinions?.find(p=>collectionKey(p)===collectionKey(meta))
  return <div className="opinion">{[true,false].map(like=><button key={String(like)} aria-pressed={current?.like===like}
    onClick={()=>change(express(settings,meta,like))}>{like?<ThumbsUp/>:<ThumbsDown/>}{t(like?'J’aime':'Je déteste')}</button>)}</div>
}
const fields:Record<string,string>={title:'Ce titre',actor:'Distribution',director:'Réalisation',genre:'Genre',saga:'Toute la saga'}
export function Why({meta,evidence,reasons,dismiss,postpone,dislike,children}:{postpone:()=>void;dislike:()=>void;children:(open:()=>void)=>ReactNode;meta:Meta;evidence:{seed:Meta}[];reasons:string[];dismiss:(key:string)=>void}){
  const [mode,set]=useState<'why'|'exclude'>()
  const [anchor, setAnchor] = useState<HTMLButtonElement>()
  const close = () => setAnchor(undefined)
  const [selected,choose]=useState('')
  const options=causes(meta)
  return <>
    {children(()=>set('why'))}
    <button className="recommendation-more" aria-label={t('Options')+' · '+meta.name}
      aria-haspopup="dialog" aria-expanded={!!anchor} onClick={e => setAnchor(e.currentTarget)}>
      <Ellipsis />
    </button>
    {anchor && <RecommendationMenu anchor={anchor} title={meta.name} onClose={close}>
      <button onClick={() => { close(); set('why') }}><CircleHelp />{t('Pourquoi ce titre ?')}</button>
      <button onClick={() => { close(); postpone() }}><Clock3 />
        <span>{t('Pas maintenant')}<small>{t('Masquer pendant 7 jours')}</small></span>
      </button>
      <button onClick={() => { close(); dislike() }}><ThumbsDown />
        <span>{t('Pas intéressé')}<small>{t('Ne plus proposer ce titre')}</small></span>
      </button>
    </RecommendationMenu>}
    {mode&&<Dialog className="extension-sheet why" title={t(mode==='why'?'Pourquoi ce titre ?':'Exclure des suggestions')} onClose={()=>set(undefined)}>
      <h3>{meta.name}</h3>
      {mode==='why'?<>
        <p>{t(evidence.length?'Votre sélection s’appuie sur ces titres du profil.':'Une découverte issue de vos catalogues.')}</p>
        {evidence.slice(0,3).map(({seed})=><div key={collectionKey(seed)} className="seed-row"><MediaImage src={seed.poster} fallback={seed.background} poster/><span>{seed.name}<small>{seed.genres?.filter(g=>meta.genres?.includes(g)).join(' · ')}</small></span></div>)}
        <p>{reasons.map(r=>t(r)).join(' · ')}</p>
        <button className="secondary" onClick={()=>set('exclude')}><Ban/>{t('Exclure…')}</button>
      </>:<>
        <p>{t('Ce choix restera actif pour ce profil. Les titres resteront accessibles par la recherche.')}</p>
        {options.map(o=><label key={o.key} className="chat-check"><input type="radio" name="exclusion" checked={(selected||options[0]?.key)===o.key} onChange={()=>choose(o.key)}/>
          {t(fields[o.field])} {o.field!=='title'&&' · '+o.value}</label>)}
        <button className="primary" onClick={()=>{dismiss(selected||options[0].key);set(undefined)}}>{t('Exclure')}</button>
      </>}
    </Dialog>}
  </>
}
export function ManageExclusions({state,items,restore}:{state:UserState;items:Meta[];restore:(key:string)=>void}){
  const [open,show]=useState(false)
  const keys=state.settings.dismissedRecommendations??[]
  const known=new Map([...items,...state.progress,...state.library].map(m=>[m.type+':'+m.id,m.name]))
  return <>
    <button className="settings-link glass" onClick={()=>show(true)}><Ban/><span><strong>{t('Mes exclusions')}</strong><small>{keys.length} · {t('Suggestions')}</small></span></button>
    {open&&<Dialog className="extension-sheet" title={t('Mes exclusions')} onClose={()=>show(false)}>
      {!keys.length&&<p>{t('Aucune exclusion')}</p>}
      {keys.map(key=>{
        const parts=key.match(/^@(actor|director|genre|saga):(.+)$/)
        return <button className="row" key={key} onClick={()=>restore(key)}><Undo2/>{parts?t(fields[parts[1]])+' · '+parts[2]:known.get(key)??key}</button>
      })}
    </Dialog>}
  </>
}
