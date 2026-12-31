import { useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { UserState } from './types'
import { backup, decodeBackup, restore, sections, type Part, type Portable } from './portable'
import { Download, X } from './icons'
import { DialogShell } from './dialog-shell'
import { Toggle } from './components'
import { t } from './i18n'
import { isAndroid } from './platform'

export function BackupPanel({
  state,
  change,
}: {
  state: UserState
  change: (s: UserState) => void
}) {
  const [open, show] = useState(false)
  const [parts, select] = useState<Part[]>(['preferences', 'home', 'collections'])
  const [allowed, allow] = useState<readonly Part[]>(sections)
  const [incoming, load] = useState<Portable>()
  const [message, tell] = useState(''),
    [busy, wait] = useState(false)
  const labels = {
    preferences: 'Préférences',
    home: 'Disposition de l’accueil',
    collections: 'Ma liste et collections manuelles',
    addons: 'Extensions publiques',
  }
  async function save() {
    wait(true)
    tell('')
    try {
      const snapshot = backup(state)
      const content = JSON.stringify({
        ...snapshot,
        ...(!parts.includes('preferences') && { preferences: {} }),
        ...(!parts.includes('home') && { home: [] }),
        ...(!parts.includes('collections') && { collections: [], library: [] }),
        ...(!parts.includes('addons') && { addons: [] }),
        parts,
      })
      if (isTauri()) {
        if (!(await invoke<boolean>('export_preferences', { content }))) return
      } else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
        a.download = 'Primio.json'
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 1000)
      }
      tell(t(isAndroid() ? 'Sauvegarde enregistrée' : 'Sauvegarde dans les téléchargements'))
    } catch {
      tell(t('Export impossible. Vérifiez le dossier ou la taille de la sauvegarde.'))
    } finally {
      wait(false)
    }
  }
  async function file(f: File) {
    tell('')
    wait(true)
    try {
      if (f.size > 2_000_000) throw Error()
      const text = await f.text(),
        b = decodeBackup(text)
      const requested = JSON.parse(text).parts
      if (!Array.isArray(requested) || !requested.some((k) => sections.includes(k))) throw Error()
      const available = sections.filter((k) => requested.includes(k))
      allow(available)
      select(available.filter((k) => k !== 'addons' || available.length === 1))
      load(b)
    } catch {
      tell(t('Sauvegarde Primio invalide ou trop grande.'))
    } finally {
      wait(false)
    }
  }
  const close = () => {
    if (!busy) {
      load(undefined)
      tell('')
      show(false)
    }
  }
  return (
    <>
      <button className="secondary home-customize media-backup-open" aria-haspopup="dialog" onClick={() => show(true)}>
        <Download size={18} />
        {t('Sauvegarde locale')}
      </button>
      {open && (
        <DialogShell className="media-extra" title={t('Sauvegarde locale')} onClose={close}>
          <header className="media-dialog-head">
            <h2>{t('Sauvegarde locale')}</h2>
            <button className="icon" aria-label={t('Fermer')} disabled={busy} onClick={close}>
              <X />
            </button>
          </header>
          <p className="muted">
            {t(
              'Les identifiants, les liens privés, les règles de collections et les jetons sont exclus. Les extensions sont communes aux profils.',
            )}
          </p>
          {incoming && (
            <p role="status">
              {t('Aperçu de la restauration')} · {incoming.library.length} {t('titres')} ·{' '}
              {incoming.collections.length} {t('collections')} · {incoming.home.length}{' '}
              {t('rangées')} · {incoming.addons.length} {t('extensions')}
            </p>
          )}
          {(incoming ? allowed : sections).map((k) => (
            <Toggle
              key={k}
              label={t(labels[k])}
              checked={parts.includes(k)}
              onChange={(v) => select((prev) => (v ? [...prev, k] : prev.filter((x) => x !== k)))}
            />
          ))}
          {incoming && (
            <>
              <p>
                {t(
                  'Les réglages sélectionnés seront remplacés. Les titres, collections et extensions seront fusionnés.',
                )}
              </p>
              {parts.includes('addons') && incoming.addons.map((a) => <p key={a.url}>{a.url}</p>)}
            </>
          )}
          <div className="collection-actions">
            {incoming ? (
              <>
                <button
                  className="primary"
                  disabled={!parts.length}
                  onClick={() => {
                    try {
                      change(restore(state, incoming, parts))
                      load(undefined)
                      tell(t('Restauration terminée'))
                    } catch {
                      tell(t('La sauvegarde dépasse les limites du profil.'))
                    }
                  }}
                >
                  {t('Restaurer la sélection')}
                </button>
                <button className="secondary" onClick={() => load(undefined)}>
                  {t('Annuler')}
                </button>
              </>
            ) : (
              <>
                <button
                  disabled={busy || !parts.length}
                  className="primary"
                  onClick={() => void save()}
                >
                  {t('Exporter')}
                </button>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => document.getElementById('load-primio')?.click()}
                >
                  {t('Restaurer')}
                </button>
                <input
                  hidden
                  type="file"
                  id="load-primio"
                  accept=".json,application/json"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (f) void file(f)
                  }}
                />
              </>
            )}
          </div>
          {message && <p role="status">{message}</p>}
        </DialogShell>
      )}
    </>
  )
}
