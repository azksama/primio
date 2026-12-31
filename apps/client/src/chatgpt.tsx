import { useEffect, useRef, useState } from 'react'
import { Channel, invoke } from '@tauri-apps/api/core'
import { Dialog } from './app-ui'
import { t } from './i18n'
import { openLink } from './platform'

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
    case 'identity':
    case 'issuer':
    case 'discovery': return t('Identité non vérifiée. Réessayez avec le même compte ChatGPT.')
    case 'registration': return t('Reconnectez-vous à ChatGPT.')
    case 'browser': return t('Choisissez un navigateur par défaut pour vous connecter à ChatGPT.')
    case 'timeout': return t('La connexion a expiré. Réessayez.')
    case 'vault': return t('Stockage local indisponible.')
    case 'denied': return t('Connexion annulée')
    default: return t('ChatGPT indisponible. Réessayez.')
  }
}
function Usage() {
  return <button className="metadata-help" onClick={() => void openLink('https://chatgpt.com/settings/usage')}>
    {t('Gérer mon utilisation')}</button>
}

export function ChatLogin({scope,authorize,onConnected}:{
  scope:string; authorize?:()=>Promise<boolean>; onConnected:(account:Connection)=>void
}) {
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')
  const attempt = useRef(0)
  const pending = useRef(false)
  const connected = useRef(onConnected)
  connected.current = onConnected

  useEffect(() => {
    let reading = false
    // Android can suspend the WebView while the browser is in the foreground.
    // The local callback is only a wake-up signal. Re-read this profile's vault
    // even if the original IPC reply never reaches this instance of the UI.
    const restore = async () => {
      if (reading || document.hidden) return
      const id = attempt.current
      reading = true
      try {
        const session = await request<Connection>(scope,'status')
        if (id !== attempt.current || !session?.connected) return
        if (!session.allowed) {
          setNotice(problem('permission'))
          return
        }
        ++attempt.current
        pending.current = false
        catalog = undefined
        setNotice('')
        setBusy(false)
        connected.current(session)
      } catch (e) {
        if (id === attempt.current) setNotice(problem(e))
      } finally { reading = false }
    }
    window.addEventListener('focus',restore)
    window.addEventListener('pageshow',restore)
    window.addEventListener('primio:chatgpt-return',restore)
    document.addEventListener('visibilitychange',restore)
    return () => {
      ++attempt.current
      if (pending.current && !document.hidden) void request(scope,'cancelLogin').catch(()=>{})
      window.removeEventListener('focus',restore)
      window.removeEventListener('pageshow',restore)
      window.removeEventListener('primio:chatgpt-return',restore)
      document.removeEventListener('visibilitychange',restore)
    }
  },[scope])
  async function connect() {
    if (busy) return
    const id = ++attempt.current
    setBusy(true)
    setNotice('')
    try {
      if (authorize && !await authorize()) return
      if (id !== attempt.current) return
      catalog = undefined
      pending.current = true
      const result = await request<Connection>(scope,'login')
      if (id !== attempt.current) return
      if (result.connected && (result.allowed || !authorize)) onConnected(result)
      else setNotice(problem('permission'))
    } catch (e) {
      if (id === attempt.current) setNotice(problem(e))
    } finally {
      if (id === attempt.current) {
        ++attempt.current
        pending.current=false
        setBusy(false)
      }
    }
  }
  return <div className="chat-connect">
    {authorize && <p>{t('Les recommandations à la demande utilisent votre forfait ChatGPT. Choisissez les titres à partager depuis l’accueil.')}</p>}
    <button className="secondary chat-signin" disabled={busy} onClick={()=>void connect()}>
      {t(busy ? 'Connexion…' : 'Continuer avec ChatGPT')}
    </button>
    {busy && <button className="secondary" onClick={()=>void request(scope,'cancelLogin').catch(e=>setNotice(problem(e)))}>{t('Annuler')}</button>}
    {notice && <p role="status">{notice}</p>}
  </div>
}

export function ChatSettings({ scope }: { scope: string }) {
  const [account,setAccount] = useState<Connection>()
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')
  const [attempt,retry] = useState(0)
  useEffect(() => {
    let current = true
    void request<Connection>(scope,'status').then(c => {if (current) setAccount(c)})
      .catch(e => { if (current) setNotice(problem(e)) })
    return () => {current = false}
  }, [scope,attempt])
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
      {!account && notice && <button className="secondary" onClick={()=>{setNotice('');retry(n=>n+1)}}>{t('Réessayer')}</button>}
      {account && (!account.connected || !account.allowed) && !busy &&
        <ChatLogin scope={scope} onConnected={result=>{setAccount(result);setNotice(result.allowed ? '' : problem('permission'))}}/>}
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
