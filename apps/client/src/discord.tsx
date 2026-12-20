import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { api, isAndroid, isDesktop, readSecure, writeSecure } from './platform'
import { t } from './i18n'
import { playbackTitle } from './episodes'
import type { Meta } from './types'

type Privacy = 'off' | 'app' | 'title'
type Config = { mode: Privacy; clientId: string; relay: boolean }
const defaults: Config = { mode: 'off', clientId: '', relay: false }
const storage = 'discordConfig'
const valid = (id: string) => /^[1-9]\d{16,19}$/.test(id) && BigInt(id) <= 18446744073709551615n
async function configs(): Promise<Record<string,Config>> {
  return JSON.parse(await readSecure(storage) || '{}')
}

export function useDiscord(scope: string, token: string, active: boolean, playback: {meta: Meta; videoId: string} | null) {
  const [stored, set] = useState<{ scope: string; config: Config }>()
  const [remote, setRemote] = useState<{ scope: string; title: string }>()
  const [failed, setFailed] = useState(false)
  const config = stored?.scope === scope ? stored.config : defaults
  const desktop = isDesktop()
  useEffect(() => {
    let current = true
    void configs().then(all => {
      if (current) set({ scope, config: all[scope] ?? defaults })
    }).catch(() => { if (current) setFailed(true) })
    return () => { current = false }
  }, [scope])
  const enabled = active && config.mode !== 'off'
  const relay = enabled && isAndroid() && token ? config.mode : undefined
  const listen = enabled && desktop && config.relay && !!token && !playback && valid(config.clientId)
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
  const id = enabled && desktop && title !== undefined && valid(config.clientId) ? config.clientId : ''
  const shared = config.mode === 'title' ? title : undefined
  useEffect(() => {
    if (!id) return
    let current = true
    void invoke<boolean>('discord_presence', { clientId: id, title: shared || null })
      .then(ok => { if (current) setFailed(!ok) }).catch(() => { if (current) setFailed(true) })
    return () => {
      current = false
      void invoke('discord_presence', { clientId: null, title: null }).catch(() => {})
    }
  }, [id, shared, scope])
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
  const invalid = draft.mode !== 'off' && (desktop ? !valid(draft.clientId) : !account)
  return <section className="metadata-settings integration-card connected-service">
    <h2>Discord Rich Presence</h2>
    <p className="muted">{t('Le relais Android nécessite Primio et Discord ouverts sur Windows avec le même profil Primio.')}</p>
    <form onSubmit={async e => {
      e.preventDefault()
      if (invalid) return
      try { await save(draft); setResult(t('Enregistré')) } catch { setResult(t('Impossible d’enregistrer')) }
    }} onChange={() => setResult('')}>
      {desktop && <label>Discord Application ID
        <input inputMode="numeric" autoComplete="off" maxLength={20} value={draft.clientId}
          placeholder={t('Identifiant public de l’application')} onChange={e => setDraft({...draft, clientId:e.target.value.trim()})} />
      </label>}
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
      {invalid && desktop && <small>{t('Identifiant Discord invalide')}</small>}
      <div className="metadata-actions"><button className="primary" disabled={!service.ready || invalid}>{t('Enregistrer')}</button>
      {result && <span role="status">{result}</span>}</div>
    </form>
    {failed && <small role="alert">{t('Discord indisponible')}</small>}
  </section>
}
