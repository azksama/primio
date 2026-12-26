import { Choice } from './components'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Channel, invoke } from '@tauri-apps/api/core'
import { Dialog } from './app-ui'
import { t } from './i18n'
import { openLink } from './platform'
import type { Meta } from './types'

export type Sharing = { sections: number[]; hidden: string[] }
export type Connection = { connected: boolean; email?: string; allowed?: boolean; revoked?: boolean; welcome?: boolean; sharing?: Sharing | null; readAloud?: boolean }
export type Model = { id: string; name: string }
export const request = <T,>(scope: string, action: string, data?: object, onText?: (chunk: string) => void) =>
  invoke<T>('chatgpt', { scope, action, data: data ?? null, channel: new Channel<string>(onText) })

// Never cache credentials, chat text or a failed model request. Always check
// the native session before using this short-lived catalog.
let catalog: { scope: string; expires: number; list: Promise<Model[]> } | undefined
export function availableModels(scope: string) {
  if (catalog?.scope === scope && catalog.expires > Date.now()) return catalog.list
  const list = request<Model[]>(scope, 'models').then(models => {
    if (!models.length) throw Error()
    return models
  })
  catalog = { scope, expires: Date.now()+120000, list }
  void list.catch(() => { if (catalog?.list === list) catalog = undefined })
  return list
}
export function problem(error: unknown) {
  switch (error) {
    case 'limit': return t('Limite ChatGPT atteinte')
    case 'network':
    case 'incomplete': return t('Réponse interrompue. Vérifiez votre connexion avant de réessayer.')
    case 'ineligible': return t('Ce compte ne permet pas l’utilisation de ChatGPT dans Primio.')
    case 'model': return t('Ce modèle est indisponible. Choisissez un autre modèle.')
    case 'login': return t('Reconnectez-vous à ChatGPT.')
    case 'permission': return t('Autorisez l’utilisation de votre forfait ChatGPT.')
    case 'denied': return t('Connexion annulée')
    default: return t('ChatGPT indisponible. Réessayez.')
  }
}
function Usage() {
  return <button className="metadata-help" onClick={() => void openLink('https://chatgpt.com/settings/usage')}>
    {t('Gérer mon utilisation')}</button>
}

export function ChatSettings({ scope }: { scope: string }) {
  const [account,setAccount] = useState<Connection>()
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')
  useEffect(() => {
    let current = true
    void request<Connection>(scope,'status').then(c => {if (current) setAccount(c)})
      .catch(e => { if (current) setNotice(problem(e)) })
    return () => {current = false}
  }, [scope])
  async function change(action: string) {
    catalog = undefined
    setBusy(true)
    setNotice('')
    try {
      const result = await request<Connection>(scope,action)
      setAccount(result)
      if (result.revoked === false) setNotice(t('Déconnecté ici. Vérifiez la révocation dans ChatGPT.'))
      if (result.connected && !result.allowed) setNotice(problem('permission'))
    } catch (e) {setNotice(problem(e))}
    finally {setBusy(false)}
  }
  return <section className="metadata-settings integration-card connected-service">
    <div className="metadata-heading"><h2>ChatGPT</h2>{account?.connected && <span>{account.email || t('Connecté')}</span>}</div>
    <p className="muted">{t('Les recommandations à la demande utilisent votre forfait ChatGPT. Choisissez les titres à partager depuis l’accueil.')}</p>
    <div className="metadata-actions">
      {(!account?.connected || !account.allowed || !!notice) && <button className="secondary chat-signin" disabled={busy || !account} onClick={() => void change('login')}>
        {t(busy ? 'Connexion…' : 'Continuer avec ChatGPT')}</button>}
      {account?.connected && <button className="secondary" disabled={busy} onClick={() => void change('logout')}>{t('Déconnecter')}</button>}
      <Usage/>
    </div>
    {notice && <p role="status">{notice}</p>}
    {account?.welcome && <Dialog title={t('Votre forfait ChatGPT est activé')} onClose={() => setAccount({...account,welcome:false})}>
      <p>{t('Les recommandations à la demande utilisent votre forfait ChatGPT. Choisissez les titres à partager depuis l’accueil.')}</p>
      <div className="metadata-actions"><button className="primary" onClick={() => setAccount({...account,welcome:false})}>{t('Compris')}</button><Usage/></div>
    </Dialog>}
  </section>
}

const names = (items: Meta[]) => [...new Set(items.map(m => m.name.trim().slice(0,120)).filter(n => n && !n.includes('://')))]
export function ChatPicks({scope,seeds,options,renderItem,configure}: {
  scope:string; seeds:Meta[]; options:Meta[]; renderItem:(m: Meta) => ReactNode; configure:()=>void
}) {
  const [selection,setSelection] = useState<{liked:string[];options:Meta[]; covers:Meta[]}>()
  if (!names(seeds).length || !options.length) return null
  return <>
    <button className="chat-action" title={t('Suggestions de ChatGPT')} aria-haspopup="dialog" onClick={() => setSelection({
      liked:names(seeds).slice(0,8), covers:seeds, options:options.filter(m => names([m]).length).slice(0,30)
    })}><span className="openai-mark" aria-hidden="true"/>ChatGPT</button>
    {selection && <PickDialog scope={scope} {...selection} renderItem={renderItem}
      onClose={() => setSelection(undefined)} configure={() => {setSelection(undefined); configure()}}/>}
  </>
}

function PickDialog({ scope,liked,covers,options,renderItem,configure,onClose }: {
  scope:string; liked:string[]; covers:Meta[]; options:Meta[];renderItem:(m:Meta)=>ReactNode;configure:()=>void;onClose:()=>void
}) {
  const [models,setModels] = useState<Model[]>()
  const [model,setModel] = useState('')
  const [selected,setSelected] = useState(liked)
  const [notice,setNotice] = useState('')
  const [config,setConfig] = useState(false)
  const [busy,setBusy] = useState(false)
  const [results,setResults] = useState<Meta[]>()
  const resultsRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (results) resultsRef.current?.querySelector<HTMLButtonElement>('.poster')?.focus() }, [results])
  const candidates = options.map(m => m.name.trim().slice(0,120))
  useEffect(() => {
    let current = true
    void (async () => {
      const account = await request<Connection>(scope, 'status')
      if (!current) return
      if (!account?.connected || !account.allowed) {setConfig(true); return}
      const list = await availableModels(scope)
      if (!current) return
      if (!list.length) throw Error()
      setModels(list)
      setModel(list[0].id)
    })().catch(e => { if (current) {setNotice(problem(e));setConfig(true)} })
    return () => {current = false}
  }, [scope])
  const submit = async () => {
    setBusy(true)
    setNotice('')
    try {
      const ids = await request<number[]>(scope, 'recommend', { model, liked:selected, options:candidates })
      const chosen=[...new Set(ids)].map(id=>options[id]).filter(Boolean)
      if(!chosen.length){setNotice(t('Aucune suggestion disponible pour le moment.'));return}
      setResults(chosen)
    } catch(e) {setNotice(problem(e));if (e === 'login' || e === 'permission') setConfig(true)}
    finally {setBusy(false)}
  }
  return <Dialog title={t('Suggestions de ChatGPT')} onClose={onClose} className="chat-picks">
    {results ? <div ref={resultsRef} className="chat-results" onClick={e => {
      if ((e.target as Element).closest('.poster')) onClose()
    }}>{results.map(renderItem)}</div> : <>
      <p className="muted">{t('Seuls les titres sélectionnés et les candidats ci-dessous seront envoyés à OpenAI. Cette demande utilise votre forfait ChatGPT.')}</p>
      {config ? <button className="primary" onClick={configure}>{t('Services connectés')}</button>
        : models ? <>
          <div className="chat-seeds">
            {liked.map(name=>{
              const cover=covers.find(m=>m.name.trim().slice(0,120)===name)?.poster
              return <label key={name}>
                {cover && <img alt="" src={cover} referrerPolicy="no-referrer"/>}
                <span>{name}</span>
                <input type="checkbox" checked={selected.includes(name)} disabled={busy}
                  onChange={e=>setSelected(e.target.checked?[...selected,name]:selected.filter(n=>n!==name))}/>
              </label>
            })}
          </div>
          <details><summary>{t('{n} titres à classer',{n:candidates.length})}</summary><p>{candidates.join(' · ')}</p></details>
          <Choice label={t('Modèle')} value={model} disabled={busy} onChange={setModel}
            options={models.map(m=>[m.id,m.name])} />
          <button className="primary" disabled={!selected.length || !candidates.length || busy || !model} onClick={() => void submit()}>
            {t(busy ? 'Chargement…' : 'Obtenir mes suggestions')}</button>
        </> : <p>{t('Chargement…')}</p>}
    </>}
    {results && <button className="secondary" onClick={()=>setResults(undefined)}>{t('Retour')}</button>}
    {notice && <p role="alert">{notice}</p>}
    <Usage/>
  </Dialog>
}
