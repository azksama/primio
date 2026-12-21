import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { api, isAndroid, isDesktop, readSecure, writeSecure } from './platform'
import { t } from './i18n'
import { playbackTitle } from './episodes'
import type { Meta } from './types'

type Privacy = 'off' | 'app' | 'title'
type Config = { mode: Privacy; relay: boolean }
const defaults: Config = { mode: 'off', relay: false }
const storage = 'discordConfig'
async function configs(): Promise<Record<string,Config>> {
  return JSON.parse(await readSecure(storage) || '{}')
}

// Older profiles also stored a custom clientId. Only carry consent and relay forward.
function preferences(value?: Config): Config {
  const mode = value?.mode
  return { mode: mode === 'app' || mode === 'title' ? mode : 'off', relay: value?.relay === true }
}

// Keep native calls ordered when the active profile changes during playback.
let pending = Promise.resolve()
function presence(enabled: boolean, title: string | null, invite?: string, applicationId?: string) {
  const command = pending.then(() => invoke<void>('discord_presence', { enabled, title, ...(applicationId ? {applicationId} : {}), ...(invite ? {invite} : {}) }))
  pending = command.catch(() => {})
  return command
}

export function useDiscord(scope: string, token: string, active: boolean, playback: {meta: Meta; videoId: string; party?: {advertise?:boolean; code:string; host:boolean}} | null) {
  const [stored, set] = useState<{ scope: string; config: Config }>()
  const [remote, setRemote] = useState<{ scope: string; title: string }>()
  const [failed, setFailed] = useState(false)
  const config = stored?.scope === scope ? stored.config : defaults
  const desktop = isDesktop()
  useEffect(() => {
    let current = true
    void configs().then(all => {
      if (current) set({ scope, config: preferences(all[scope]) })
    }).catch(() => { if (current) setFailed(true) })
    return () => { current = false }
  }, [scope])

  const consent = active && config.mode !== 'off'
  const [policy, setPolicy] = useState<{enabled:boolean; invitations:boolean; applicationId:string}>()
  useEffect(() => {
    setPolicy(undefined)
    if (!consent) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      const next = await api<NonNullable<typeof policy>>('/discord','GET').catch(() => undefined)
      if (cancelled) return
      const valid = next && /^[1-9][0-9]{16,19}$/.test(next.applicationId)
      setPolicy(valid ? next : undefined)
      setFailed(!valid || next?.enabled !== true)
      timer = setTimeout(poll, valid ? 300000 : 30000)
    }
    void poll()
    return () => { cancelled = true; clearTimeout(timer) }
  }, [consent, scope])
  const enabled = consent && policy?.enabled === true

  const relay = enabled && isAndroid() && token ? config.mode : undefined
  const listen = enabled && desktop && config.relay && !!token && !playback
  useEffect(() => {
    setRemote(undefined)
    if (!listen) return
    let current = true
    let id: ReturnType<typeof setTimeout>
    const poll = async () => {
      const result = await api<{active: boolean; title?: string}>('/account/presence','POST',
        { profileId: JSON.parse(scope)[1] }, token).catch(() => null)
      if (!current) return
      setRemote(result?.active ? { scope, title: result.title ?? '' } : undefined)
      id = setTimeout(poll, 8000)
    }
    void poll()
    return () => {current = false; clearTimeout(id)}
  }, [listen, scope, token])
  const title = playback ? playbackTitle(playback.meta, playback.videoId)
    : listen && remote?.scope === scope ? remote.title : undefined
  const sharing = enabled && desktop && title !== undefined
  const invite = policy?.invitations === true && playback?.party?.advertise && playback.party.host ? playback.party.code : undefined
  const shared = config.mode === 'title' && title ? title : null
  useEffect(() => {
    if (!sharing) return
    let current = true
    void presence(true, shared, invite, policy?.applicationId).then(() => { if (current) setFailed(false) })
      .catch(() => { if (current) setFailed(true) })
    return () => {
      current = false
      void presence(false, null)
    }
  }, [sharing, shared, scope, invite, policy?.applicationId])
  const save = async (value: Config) => {
    const all = await configs()
    await writeSecure(storage, JSON.stringify({ ...all, [scope]:value }))
    set({ scope, config:value })
    setFailed(false)
  }
  return { config, save, failed, relay, desktop, account: !!token, ready: stored?.scope === scope }
}

export function DiscordSettings({ service }: {service: ReturnType<typeof useDiscord>}) {
  const { config, save, failed, desktop, account } = service
  const [draft, setDraft] = useState(config)
  const [result, setResult] = useState('')
  useEffect(() => { setDraft(config) }, [config])
  const invalid = draft.mode !== 'off' && !desktop && !account
  return <section className="metadata-settings integration-card connected-service">
    <h2>Discord Rich Presence</h2>
    {desktop && <p className="muted">{t('Une fois le partage activé, Primio se connecte automatiquement à Discord sur ce PC pendant la lecture.')}</p>}
    {(!desktop || draft.relay) && <p className="muted">{t('Le relais Android nécessite Primio et Discord ouverts sur Windows avec le même profil Primio.')}</p>}
    <form onSubmit={async e => {
      e.preventDefault()
      if (invalid) return
      try { await save(draft); setResult(t('Enregistré')) } catch { setResult(t('Impossible d’enregistrer')) }
    }} onChange={() => setResult('')}>
      <label>{t('Activité partagée')}
        <select value={draft.mode} onChange={e => setDraft({...draft,mode:e.target.value as Privacy})}>
          <option value="off">{t('Désactivé')}</option>
          <option value="app">{t('Primio uniquement')}</option>
          <option value="title">{t('Afficher le titre')}</option>
        </select>
      </label>
      {desktop && <label className="relay-option"><input type="checkbox" checked={draft.relay} disabled={!account}
        onChange={e => setDraft({...draft,relay:e.target.checked})}/>{t('Relayer mes lectures Android')}</label>}
      {!account && <small>{t('Connectez-vous pour utiliser le relais Android.')}</small>}
      <div className="metadata-actions"><button className="primary" disabled={!service.ready || invalid}>{t('Enregistrer')}</button>
      {result && <span role="status">{result}</span>}</div>
    </form>
    {failed && <small role="alert">{t('Discord indisponible')}</small>}
  </section>
}
