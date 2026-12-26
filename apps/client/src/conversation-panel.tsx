import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUp, AudioLines, ChevronRight, Mic, MicOff, ShieldCheck, Square, X } from 'lucide-react'
import { invoke } from '@tauri-apps/api/core'
import { DialogShell } from './dialog-shell'
import { locale,t } from './i18n'
import { request,problem,type Model,type Connection } from './chatgpt'
import { isAndroid } from './platform'
import { profileContext,sections,suggestions } from './conversation'
import type {Meta,UserState} from './types'

type Props={state:UserState;scope:string;enriched:Meta[];configure:()=>void}
export function ChatButton(props:Props){
  const [open,toggle]=useState(false)
  return <>
    <button className="conversation-launch" aria-label="ChatGPT" title="ChatGPT" aria-haspopup="dialog" onClick={()=>toggle(true)}><img alt="" src="/brand/openai-blossom.svg"/></button>
    {open&&<Conversation {...props} close={()=>toggle(false)}/>}
  </>
}
function Conversation({state,scope,enriched,configure,close}:Props&{close:()=>void}){
  const [profile]=useState(()=>profileContext(state,enriched))
  const [models,setModels]=useState<Model[]>([]),[model,select]=useState('')
  const [login,setLogin]=useState(false),[error,fail]=useState('')
  const [lines,setLines]=useState<string[]>([]),[text,write]=useState('')
  const [page,show]=useState<'chat'|'privacy'|'mic'|'voice'>('chat')
  const [context,share]=useState<string[]>(),[enabled,setEnabled]=useState<number[]>([])
  const [hidden,hide]=useState<string[]>([]),[pending,wait]=useState(false)
  const [audio,setAudio]=useState<'idle'|'listening'|'speaking'>('idle')
  const [voiceOk,allow]=useState(false),[queue,enqueue]=useState<'send'|'voice'>()
  const operation=useRef(0), voice=useRef(0), field=useRef<HTMLInputElement>(null), end=useRef<HTMLDivElement>(null)
  const name=state.profiles.find(p=>p.id===state.activeProfileId)?.name
  const stop=()=>{
    if(!voice.current)return
    ++voice.current
    if(isAndroid())void invoke('voice_reply',{text:'',language:locale()}).catch(()=>{})
    else {window.speechSynthesis?.cancel();void invoke('stop_dictation').catch(()=>{})}
    setAudio('idle')
  }
  useEffect(()=>{
    let live=true
    void (async()=>{
      const c=await request<Connection>(scope,'status')
      if(!live)return
      if(!c?.connected||!c.allowed){setLogin(true);return}
      const list=await request<Model[]>(scope,'models')
      if(!live)return
      if(!list.length)throw Error()
      setModels(list);select(list[0].id)
    })().catch(e=>{if(live){fail(problem(e));setLogin(true)}})
    return ()=>{live=false;++operation.current;stop()}
  },[scope])
  useEffect(()=>{end.current?.scrollIntoView({block:'nearest'})},[lines,pending,page])
  const back=()=>{stop();enqueue(undefined);show('chat');fail('')}
  const ask=async(question:string,shared:string[],spoken=false)=>{
    if(!model||pending||!question.trim())return
    const id=++operation.current,v=voice.current
    wait(true);fail('');write('')
    const next=[...lines,question.trim()]
    setLines(next)
    try{
      const answer=await request<string>(scope,'chat',{model,messages:next.slice(-13),context:shared})
      if(id!==operation.current)return
      if(!answer)throw Error()
      setLines([...next,answer])
      if(spoken&&v===voice.current){
        setAudio('speaking')
        const done=(bad=false)=>{if(v===voice.current){setAudio('idle');if(bad)fail(t('Synthèse vocale indisponible.'))}}
        if(isAndroid())void invoke('voice_reply',{language:locale(),text:answer.slice(0,3800)}).then(()=>done(),()=>done(true))
        else if(window.speechSynthesis){
          const speech=new SpeechSynthesisUtterance(answer)
          speech.lang=locale();speech.onend=()=>done();speech.onerror=()=>done(true)
          window.speechSynthesis.speak(speech)
        }else done(true)
      }
    }catch(e){if(id===operation.current){setLines(lines);write(question);fail(problem(e));if(e==='login'||e==='permission')setLogin(true)}}
    finally{if(id===operation.current)wait(false)}
  }
  async function listen(shared:string[]){
    if(pending||!model)return
    const v=++voice.current
    fail('');show('voice');setAudio('listening')
    try{
      const q=await invoke<string>('voice_search',{language:locale()})
      if(v!==voice.current)return
      setAudio('idle')
      if(q?.trim())await ask(q,shared,true)
    }catch{if(v===voice.current){setAudio('idle');fail(t('Vérifiez le micro et la langue de dictée.'))}}
  }
  const start=(mode:'voice'|'send',shared=context)=>{
    if(!shared){enqueue(mode);show('privacy');return}
    if(mode==='voice'){if(voiceOk)void listen(shared);else show('mic')}
    else void ask(text,shared)
  }
  const consent=(shared:string[])=>{
    if(context&&JSON.stringify(context)!==JSON.stringify(shared)){setLines([]);++operation.current}
    share(shared);show('chat');enqueue(undefined)
    if(queue)start(queue,shared)
  }
  const selected=profile.filter(r=>enabled.includes(r.section)&&!hidden.includes(r.key))
  const icon=<img className="chat-logo" alt="" src="/brand/openai-blossom.svg"/>
  return <DialogShell title="ChatGPT" className="conversation" onClose={page==='chat'?close:back}>
    <header>{page!=='chat'&&<button className="icon" aria-label={t('Retour')} onClick={back}><ArrowLeft/></button>}{icon}<strong>ChatGPT</strong>
      <button className="icon" aria-label={t('Fermer')} onClick={close}><X/></button></header>
    {page==='privacy'?<>
      <section><h2>{t('Données du profil')}</h2><p>{name} · {t('Uniquement pour cette discussion. Chaque message et les données cochées seront envoyés à OpenAI.')}</p>
      {sections.map((s,i)=><label className="chat-check" key={s}>{t(s)}
        <input type="checkbox" checked={enabled.includes(i)} onChange={()=>setEnabled(enabled.includes(i)?enabled.filter(k=>k!==i):[...enabled,i])}/></label>)}
      <small>{t('Coups de cœur à partir de 8/10. Titres détestés jusqu’à 3/10.')}</small>
      <details><summary>{t('Vérifier les titres avant l’envoi')} ({selected.length})</summary>
        {profile.filter(r=>enabled.includes(r.section)).map(r=><label key={r.key} className="chat-check">{r.description}
          <input type="checkbox" checked={!hidden.includes(r.key)} onChange={()=>hide(hidden.includes(r.key)?hidden.filter(k=>k!==r.key):[...hidden,r.key])}/></label>)}</details>
      {!!lines.length&&<p>{t('Modifier le partage efface la conversation en cours.')}</p>}</section>
      <button className="primary" disabled={!selected.length} onClick={()=>consent(selected.map(r=>r.description))}>{t('Autoriser pour cette discussion')}</button>
      <button className="secondary" onClick={()=>{setEnabled([]);consent([])}}>{t('Continuer sans partager')}</button>
    </>:page==='mic'?<>
      <section className="voice-view"><Mic size={42}/><h2>{t('Mode vocal')}</h2><p>{t('La dictée de votre appareil transcrit votre question. Le texte est envoyé à ChatGPT et la réponse est lue à voix haute. Le micro s’arrête après chaque question.')}</p></section>
      <button className="primary" onClick={()=>{allow(true);void listen(context??[])}}>{t('Activer le micro')}</button><button className="secondary" onClick={back}>{t('Revenir au clavier')}</button>
    </>:page==='voice'?<>
      <section className="voice-view"><div className={'voice-orb '+audio}>{icon}</div>
        <h2>{t(audio==='listening'?'Je vous écoute':pending?'Un instant…':audio==='speaking'?'Réponse vocale':'Micro coupé')}</h2>
        <p aria-live="polite">{lines.at(-1)}</p>{error&&<p role="alert">{error}</p>}</section>
      <div className="voice-actions"><button className="secondary" disabled={pending} onClick={()=>audio==='idle'?void listen(context??[]):stop()}>{audio==='speaking'?<Square/>:audio==='listening'?<MicOff/>:<Mic/>}{t(audio==='idle'?'Parler':'Arrêter')}</button>
      <button className="secondary" onClick={back}>{t('Transcription')}</button><button className="icon" aria-label={t('Terminer')} onClick={close}><X/></button></div>
    </>:<>
      <section aria-live="polite">
        {!lines.length&&<><h2>{t('Une idée pour ce soir ?')}</h2><p>{t('Suggestions pour')} {name}</p>
          {suggestions(context ? profile.filter(r=>context.includes(r.description)) : profile).map(p=><button key={p.question} className="chat-prompt" onClick={()=>{write(p.question);field.current?.focus()}}>
            <span>{p.label&&<small>{p.label}</small>}{p.question}</span><ChevronRight/></button>)}</>}
        {lines.map((line,i)=><p key={i} className={i%2?'reply':'question'}>{line}</p>)}
        {pending&&<p role="status">{t('Un instant…')}</p>}
        {error&&<p role="alert">{error}</p>}
        {login&&<button className="primary" onClick={()=>{close();configure()}}>{t('Continuer avec ChatGPT')}</button>}
        <div ref={end}/></section>
      <div className="chat-tools"><button disabled={pending} onClick={()=>show('privacy')}><ShieldCheck size={16}/>{t('Données partagées')} {context?.length??0}</button>
        {!!models.length&&<select aria-label={t('Modèle')} value={model} disabled={pending} onChange={e=>select(e.target.value)}>{models.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>}</div>
      <form onSubmit={e=>{e.preventDefault();if(text.trim())start('send')}}><input ref={field} maxLength={1800} placeholder={t('Poser une question…')} aria-label={t('Poser une question…')} value={text} onChange={e=>write(e.target.value)}/>
      <button type="button" className="icon" disabled={!model||pending} aria-label={t('Mode vocal')} onClick={()=>start('voice')}><AudioLines/></button>
      {text.trim()&&<button className="icon" aria-label={t('Envoyer')} disabled={!model||pending}><ArrowUp/></button>}</form>
    </>}
  </DialogShell>
}
