import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowUp, AudioLines, ChevronRight, Mic, MicOff, ShieldCheck, Square, Volume2, X } from 'lucide-react'
import { invoke } from '@tauri-apps/api/core'
import { DialogShell } from './dialog-shell'
import { locale,t } from './i18n'
import { availableModels,request,problem,type Model,type Connection,type Sharing } from './chatgpt'
import { isAndroid } from './platform'
import { profileContext,sections,suggestions } from './conversation'
import { indexTitles,preferredVoice,spokenReply } from './conversation-replies'
import { ConversationReply } from './conversation-reply'
import type {Meta,UserState} from './types'

type Props={state:UserState;scope:string;enriched:Meta[];items:Meta[];configure:()=>void;open:(m:Meta)=>void;search:(title:string)=>void}
export function ChatButton(props:Props){
  const [open,toggle]=useState(false)
  return <>
    <button className="conversation-launch" aria-label="ChatGPT" title="ChatGPT" aria-haspopup="dialog" onClick={()=>toggle(true)}><img alt="" src="/brand/openai-blossom.svg"/></button>
    {open&&<Conversation {...props} close={()=>toggle(false)}/>}
  </>
}
function Conversation({state,scope,enriched,items,open,search,configure,close}:Props&{close:()=>void}){
  const [profile]=useState(()=>profileContext(state,enriched))
  const index=useMemo(()=>indexTitles(items),[items])
  const selectTitle=useCallback((title:string,meta?:Meta)=>{
    close()
    if(meta)open(meta)
    else search(title)
  },[close,open,search])
  const [models,setModels]=useState<Model[]>([]),[model,select]=useState('')
  const [login,setLogin]=useState(false),[error,fail]=useState('')
  const [attempt,retry]=useState(0),[stream,updateStream]=useState('')
  const [lines,setLines]=useState<string[]>([]),[text,write]=useState('')
  const [page,show]=useState<'chat'|'privacy'|'mic'|'voice'>('chat')
  const [context,share]=useState<string[]>(),[enabled,setEnabled]=useState<number[]>([])
  const [hidden,hide]=useState<string[]>([]),[pending,wait]=useState(false)
  const [remember,setRemember]=useState(false),[saved,setSaved]=useState(false)
  const [saving,setSaving]=useState(false),[readAloud,setReadAloud]=useState(false)
  const [preferenceError,setPreferenceError]=useState('')
  const [audio,setAudio]=useState<'idle'|'listening'|'speaking'>('idle')
  const [voiceOk,allow]=useState(false),[queue,enqueue]=useState<'send'|'voice'>()
  const operation=useRef(0), voice=useRef(0), field=useRef<HTMLInputElement>(null), end=useRef<HTMLDivElement>(null)
  const busy=useRef(false)
  const confirmed=useRef<Sharing>({sections:[],hidden:[]})
  const selectedLabels=(choice:Sharing)=>profile
    .filter(r=>choice.sections.includes(r.section)&&!choice.hidden.includes(r.key)).map(r=>r.description)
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
    fail('');setLogin(false)
    void (async()=>{
      const c=await request<Connection>(scope,'status')
      if(!live)return
      if(!c?.connected||!c.allowed){setLogin(true);return}
      if(c.sharing){
        confirmed.current=c.sharing
        setEnabled(c.sharing.sections);hide(c.sharing.hidden)
        share(selectedLabels(c.sharing));setRemember(true);setSaved(true)
      }
      setReadAloud(!!c.readAloud)
      const list=await availableModels(scope)
      if(!live)return
      setModels(list);select(list[0].id)
    })().catch(e=>{if(live){fail(problem(e));setLogin(e==='login'||e==='permission')}})
    return ()=>{live=false;++operation.current;stop()}
  },[scope,attempt])
  useEffect(()=>{
    const last=end.current?.parentElement?.querySelector<HTMLElement>('.reply:last-of-type')
    if(!pending && !error && last) last.scrollIntoView({block:'nearest'})
    else end.current?.scrollIntoView({block:'nearest'})
  },[lines,pending,page,error])
  const back=()=>{
    if(saving)return
    if(page==='privacy'){
      setEnabled(confirmed.current.sections);hide(confirmed.current.hidden);setRemember(saved)
    }
    stop();enqueue(undefined);show('chat');setPreferenceError('')
  }
  const speak=(answer:string)=>{
    const v=++voice.current
    setAudio('speaking')
    const done=(bad=false)=>{if(v===voice.current){setAudio('idle');if(bad)fail(t('Synthèse vocale indisponible.'))}}
    const message=spokenReply(answer)
    if(isAndroid())void invoke('voice_reply',{language:locale(),text:message}).then(()=>done(),()=>done(true))
    else if(window.speechSynthesis){
      const speech=new SpeechSynthesisUtterance(message)
      const voice=preferredVoice(window.speechSynthesis.getVoices(),locale())
      if(voice)speech.voice=voice
      speech.lang=voice?.lang??locale();speech.onend=()=>done();speech.onerror=()=>done(true)
      window.speechSynthesis.speak(speech)
    }else done(true)
  }
  async function toggleSpeech(enabled:boolean){
    if(saving)return
    if(!enabled&&audio==='speaking')stop()
    setSaving(true);setPreferenceError('')
    try{
      await request(scope,'speech',{enabled})
      setReadAloud(enabled)
    }catch{setPreferenceError(t('Ce choix n’a pas pu être enregistré.'))}
    finally{setSaving(false)}
  }
  const ask=async(question:string,shared:string[],spoken=false)=>{
    if(!model||busy.current||!question.trim())return
    const id=++operation.current,v=voice.current
    busy.current=true;wait(true);fail('');write('');updateStream('')
    const next=[...lines,question.trim()]
    setLines(next)
    try{
      const answer=await request<string>(scope,'chat',{model,messages:next.slice(-13),context:shared},chunk=>{
        if(id===operation.current&&busy.current)updateStream(previous=>previous+chunk)
      })
      if(id!==operation.current)return
      if(!answer)throw Error()
      setLines([...next,answer])
      if(spoken&&readAloud&&v===voice.current)speak(answer)
    }catch(e){if(id===operation.current){setLines(lines);write(question);fail(problem(e));if(e==='login'||e==='permission')setLogin(true)}}
    finally{if(id===operation.current){busy.current=false;wait(false);updateStream('')}}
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
    if(!model||busy.current||saving)return
    if(!shared){enqueue(mode);show('privacy');return}
    if(mode==='voice'){if(voiceOk)void listen(shared);else show('mic')}
    else void ask(text,shared)
  }
  const consent=async(choice:Sharing)=>{
    if(saving)return
    const shared=selectedLabels(choice)
    if(remember||saved){
      setSaving(true);setPreferenceError('')
      const id=operation.current
      try{
        await request(scope,'sharing',{choice:remember?choice:null})
        if(id!==operation.current)return
        setSaved(remember)
      }catch{setPreferenceError(t('Ce choix n’a pas pu être enregistré.'));return}
      finally{setSaving(false)}
    }
    confirmed.current=choice
    setEnabled(choice.sections);hide(choice.hidden)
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
      <section><h2>{t('Données du profil')}</h2><p>{name} · {t('Chaque message et les titres cochés sont envoyés à OpenAI. Les échanges ne sont pas enregistrés par Primio.')}</p>
      {sections.map((s,i)=><label className="chat-check" key={s}>{t(s)}
        <input type="checkbox" disabled={saving} checked={enabled.includes(i)} onChange={()=>setEnabled(enabled.includes(i)?enabled.filter(k=>k!==i):[...enabled,i])}/></label>)}
      <small>{t('Coups de cœur à partir de 8/10. Titres détestés jusqu’à 3/10.')}</small>
      <details><summary>{t('Vérifier les titres avant l’envoi')} ({selected.length})</summary>
        {profile.filter(r=>enabled.includes(r.section)).map(r=><label key={r.key} className="chat-check">{r.description}
          <input type="checkbox" disabled={saving} checked={!hidden.includes(r.key)} onChange={()=>hide(hidden.includes(r.key)?hidden.filter(k=>k!==r.key):[...hidden,r.key])}/></label>)}</details>
      {!!lines.length&&<p>{t('Modifier le partage efface la conversation en cours.')}</p>}</section>
      <div className="chat-remember"><label className="chat-check">{t('Mémoriser pour ce profil sur cet appareil')}
        <input type="checkbox" checked={remember} disabled={saving} onChange={e=>setRemember(e.target.checked)}/></label>
        <small>{t(remember?'Les nouvelles entrées des rubriques autorisées seront incluses. Vous pouvez modifier ce choix dans Données partagées.':saved?'Valider effacera le choix mémorisé.':'Votre choix vaut pour cette discussion.')}</small></div>
      {preferenceError&&<span role="alert">{preferenceError}</span>}
      <button className="primary" disabled={saving||!selected.length} onClick={()=>void consent({sections:enabled,hidden})}>{t(remember?'Enregistrer et autoriser':'Autoriser pour cette discussion')}</button>
      <button className="secondary" disabled={saving} onClick={()=>void consent({sections:[],hidden:[]})}>{t('Continuer sans partager')}</button>
    </>:page==='mic'?<>
      <section className="voice-view"><Mic size={42}/><h2>{t('Mode vocal')}</h2><p>{t('Votre appareil transcrit la question et coupe le micro. Seul le texte est envoyé à ChatGPT. La lecture vocale utilise la voix de votre appareil.')}</p>
        <label className="chat-check">{t('Lire les réponses à voix haute')}<input type="checkbox" disabled={saving} checked={readAloud} onChange={e=>void toggleSpeech(e.target.checked)}/></label>
        {preferenceError&&<p role="alert">{preferenceError}</p>}</section>
      <button className="primary" disabled={saving} onClick={()=>{allow(true);void listen(context??[])}}>{t('Activer le micro')}</button><button className="secondary" onClick={back}>{t('Revenir au clavier')}</button>
    </>:page==='voice'?<>
      <section className="voice-view"><div className={'voice-orb '+audio}>{icon}</div>
        <h2>{t(audio==='listening'?'Je vous écoute':pending?'Un instant…':audio==='speaking'?'Réponse vocale':'Micro coupé')}</h2>
        <p aria-live="polite">{pending?stream||lines.at(-1):lines.at(-1)?.replace(/\*\*/g,'')}</p>{error&&<p role="alert">{error}</p>}
        {!pending&&audio==='idle'&&!!lines.length&&!error&&<button className="secondary" onClick={()=>speak(lines.at(-1)!)}><Volume2/>{t('Écouter')}</button>}</section>
      <div className="voice-actions"><button className="secondary" disabled={pending} onClick={()=>audio==='idle'?void listen(context??[]):stop()}>{audio==='speaking'?<Square/>:audio==='listening'?<MicOff/>:<Mic/>}{t(audio==='idle'?'Parler':'Arrêter')}</button>
      <button className="secondary" onClick={back}>{t('Transcription')}</button><button className="icon" aria-label={t('Terminer')} onClick={close}><X/></button></div>
    </>:<>
      <section aria-live="polite">
        {!lines.length&&<><h2>{t('Une idée pour ce soir ?')}</h2><p>{t('Suggestions pour')} {name}</p>
          {suggestions(context ? profile.filter(r=>context.includes(r.description)) : profile).map(p=><button key={p.question} className="chat-prompt" onClick={()=>{write(p.question);field.current?.focus()}}>
            <span>{p.label&&<small>{p.label}</small>}{p.question}</span><ChevronRight/></button>)}</>}
        {lines.map((line,i)=>i%2?<ConversationReply key={i} text={line} index={index} select={selectTitle}/>:<p key={i} className="question">{line}</p>)}
        {pending&&<p role="status" className="chat-stream" aria-live="off">{stream.replace(/\*\*/g,'')||t('Un instant…')}</p>}
        {error&&<p role="alert">{error}</p>}
        {!model&&!login&&error&&<button className="secondary" onClick={()=>retry(v=>v+1)}>{t('Réessayer')}</button>}
        {login&&<button className="primary" onClick={()=>{close();configure()}}>{t('Continuer avec ChatGPT')}</button>}
        <div ref={end}/></section>
      <div className="chat-tools"><button disabled={pending||!model} onClick={()=>show('privacy')}><ShieldCheck size={16}/>{t('Données partagées')} {context?.length??0}</button>
        {!!models.length&&<select aria-label={t('Modèle')} value={model} disabled={pending} onChange={e=>select(e.target.value)}>{models.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>}</div>
      <form onSubmit={e=>{e.preventDefault();if(text.trim())start('send')}}><input ref={field} readOnly={pending} maxLength={1800} placeholder={t('Poser une question…')} aria-label={t('Poser une question…')} value={text} onChange={e=>write(e.target.value)}/>
      <button type="button" className="icon" disabled={!model||pending} aria-label={t('Mode vocal')} onClick={()=>start('voice')}><AudioLines/></button>
      {text.trim()&&<button className="icon" aria-label={t('Envoyer')} disabled={!model||pending}><ArrowUp/></button>}</form>
    </>}
  </DialogShell>
}
