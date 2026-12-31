import { useEffect, useState, useRef } from 'react'
import { openLink } from './platform'
import { t } from './i18n'
import {
  acceptChanges,
  deviceCode,
  disconnect,
  exchange,
  getConnection,
  mergeSimkl,
  pullSimkl,
  type Changes,
} from './simkl'
import type { UserState } from './types'

export type SyncProps = {
  scope: string
  change: (fn: (s: UserState) => UserState) => void
  enabled: boolean
}
export function SimklPanel({
  scope,
  clientId,
  change,
  enabled,
}: SyncProps & { clientId?: string | null }) {
  const [connected, setConnected] = useState(false),
    [busy, setBusy] = useState(false)
  const [note, tell] = useState(''),
    [code, show] = useState(''),
    [preview, display] = useState<Changes>()
  const ticket = useRef(0)
  useEffect(() => {
    let active = true
    void getConnection(scope)
      .then((link) => {
        if (active) setConnected(!!link && link.clientId === clientId)
      })
      .catch(() => {
        if (active) tell('Stockage local indisponible.')
      })
    return () => {
      active = false
      ticket.current++
    }
  }, [scope, clientId])
  if (!enabled) return null
  function announce() {
    window.dispatchEvent(new Event('primio-simkl'))
  }
  async function run(action: 'connect' | 'sync' | 'accept' | 'disconnect') {
    if (busy) return
    const seq = ++ticket.current,
      active = () => ticket.current === seq
    setBusy(true)
    tell('')
    try {
      if (action === 'disconnect') {
        await disconnect(scope)
        if (active()) {
          setConnected(false)
          display(undefined)
          announce()
        }
        return
      }
      if (!clientId) return
      if (action === 'connect') {
        const grant = await deviceCode(clientId)
        if (!active() || !grant?.user_code || !grant.device_code) throw Error()
        show(grant.user_code)
        const end = Date.now() + 1000 * Math.min(1800, grant.expires_in)
        let interval = Math.max(grant.interval || 5, 2)
        while (active()) {
          await new Promise((resolve) => setTimeout(resolve, interval * 1000))
          if (!active()) return
          if (Date.now() > end) throw Error()
          const result = await exchange(scope, clientId, grant.device_code, active)
          if (!active()) return
          if (!result) break
          if (result === 5) interval += 5
        }
        if (!active()) return
        show('')
        setConnected(true)
        announce()
      }
      if (action === 'accept' && preview) {
        change((s) => mergeSimkl(s, preview))
        await acceptChanges(scope, clientId, preview.cursor)
        if (active()) {
          display(undefined)
          tell('Synchronisation activée sur cet appareil.')
        }
      } else {
        const changes = await pullSimkl(scope, clientId)
        if (active()) display(changes)
      }
    } catch {
      if (active())
        tell('Connexion SIMKL impossible. Vérifiez le réseau ou reconnectez votre compte.')
    } finally {
      if (active()) {
        setBusy(false)
        show('')
      }
    }
  }
  return (
    <article className="glass integration-card simkl-settings">
      <h3>SIMKL</h3>
      <p className="muted">
        {t(
          !clientId
            ? 'Configuration de SIMKL en attente dans l’administration.'
            : connected
              ? 'Connecté à ce profil sur cet appareil. Les nouveaux visionnages terminés et ajouts à Ma liste sont envoyés à SIMKL.'
              : 'Retrouvez vos films, séries et animes sur cet appareil.',
        )}
      </p>
      {note && <p role="status">{t(note)}</p>}
      {code && (
        <>
          <p>{t('Saisissez ce code sur simkl.com/pin')}</p>
          <strong className="simkl-pin">{code}</strong>
        </>
      )}
      {preview && (
        <p>
          {t('Titres détectés')} · {preview.library.length} &nbsp; {t('Visionnages')} ·{' '}
          {preview.progress.length}
          <br />
          {t(
            'Les suppressions et les lectures locales plus récentes sont préservées. Les prochaines mises à jour seront automatiques.',
          )}
        </p>
      )}
      <div className="collection-actions">
        {code ? (
          <>
            <button
              className="primary"
              onClick={() =>
                void openLink('https://simkl.com/pin').catch(() =>
                  tell('Ouvrez simkl.com/pin sur un autre appareil.'),
                )
              }
            >
              {t('Ouvrir SIMKL')}
            </button>
            <button
              className="secondary"
              onClick={() => {
                ticket.current++
                show('')
                setBusy(false)
              }}
            >
              {t('Annuler')}
            </button>
          </>
        ) : (
          <>
            {clientId && (
              <button
                disabled={busy}
                className="primary"
                onClick={() => void run(!connected ? 'connect' : preview ? 'accept' : 'sync')}
              >
                {t(
                  busy
                    ? 'Chargement…'
                    : !connected
                      ? 'Connecter'
                      : preview
                        ? 'Confirmer la synchronisation'
                        : 'Synchroniser',
                )}
              </button>
            )}
            {preview && (
              <button className="secondary" disabled={busy} onClick={() => display(undefined)}>
                {t('Annuler')}
              </button>
            )}
            {connected && (
              <button className="secondary" disabled={busy} onClick={() => void run('disconnect')}>
                {t('Déconnecter')}
              </button>
            )}
          </>
        )}
      </div>
    </article>
  )
}
