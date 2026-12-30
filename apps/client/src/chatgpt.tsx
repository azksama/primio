import { useEffect, useState } from 'react'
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
