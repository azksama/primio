import { useState, useEffect } from 'react'
import { listen } from '@tauri-apps/api/event'
import { isTauri } from '@tauri-apps/api/core'
import { BookOpen, Languages, Trash2 } from 'lucide-react'
import { changeLocal, loadLocal } from './local-scope'
import { Dialog } from './app-ui'
import { t } from './i18n'
import { openLink } from './platform'

type Entry = { word: string; at: number }
type Action = { profileId: string; accountId: string; word: string; translate?: boolean }
export function normalizedWord(value: unknown) {
  if (typeof value !== 'string') return ''
  const word = value.normalize('NFC').trim()
  return /^[\p{L}\p{M}][\p{L}\p{M}’'-]{0,62}[\p{L}\p{M}]?$/u.test(word) ? word : ''
}
function translate(word: string, language: string) {
  const u = new URL('https://translate.google.com/')
  u.search = new URLSearchParams({
    sl: 'auto',
    tl: language.split('-')[0] || 'fr',
    text: word,
    op: 'translate',
  }).toString()
  return openLink(u.href)
}
export function useLearning(scope: string, enabled: boolean, language: string) {
  useEffect(() => {
    if (!enabled || !isTauri()) return
    let live = true
    const handle = listen<Action>('primio-lesson', ({ payload }) => {
      const word = normalizedWord(payload?.word)
      if (
        !live ||
        !word ||
        JSON.stringify([payload.accountId || 'local', payload.profileId]) !== scope
      )
        return
      if (payload.translate === true) {
        void translate(word, language).catch(() => {})
        return
      }
      void changeLocal<Entry[]>('profileTools', scope, (rows) =>
        [
          { word, at: Date.now() },
          ...(rows ?? []).filter((r) => r.word.toLowerCase() !== word.toLowerCase()),
        ].slice(0, 500),
      ).catch(() => {})
    })
    return () => {
      live = false
      void handle.then((off) => off()).catch(() => {})
    }
  }, [scope, enabled, language])
}
export function Vocabulary({ scope, language }: { scope: string; language: string }) {
  const [list, set] = useState<Entry[]>(),
    [failed, error] = useState(false)
  const open = () => {
    error(false)
    void loadLocal<Entry[]>('profileTools', scope)
      .then((rows) => set(rows ?? []))
      .catch(() => error(true))
  }
  return (
    <section className="vocabulary">
      <h2>{t('Mode apprentissage')}</h2>
      <p className="muted">
        {t(
          'Dans le lecteur, ouvrez Audio et sous-titres pour répéter une réplique, choisir une deuxième piste et retenir un mot.',
        )}
      </p>
      <button className="secondary" onClick={open}>
        <BookOpen size={19} />
        {t('Mon vocabulaire')}
      </button>
      {failed && <p role="alert">{t('Profil indisponible')}</p>}
      {list && (
        <Dialog
          title={t('Mon vocabulaire')}
          onClose={() => set(undefined)}
          className="vocabulary-list"
        >
          <small className="muted">
            {t('Seul le mot sélectionné est transmis à Google Traduction à votre demande.')}
          </small>
          {!list.length && <p>{t('Aucun mot enregistré.')}</p>}
          {list.map((entry) => (
            <div key={entry.word} className="saved-word">
              <strong>{entry.word}</strong>
              <button
                className="icon"
                aria-label={t('Traduire') + ' · ' + entry.word}
                onClick={() => void translate(entry.word, language).catch(() => error(true))}
              >
                <Languages />
              </button>
              <button
                className="icon"
                aria-label={t('Supprimer') + ' · ' + entry.word}
                onClick={() =>
                  void changeLocal<Entry[]>('profileTools', scope, (rows) =>
                    (rows ?? []).filter((row) => row.word !== entry.word),
                  )
                    .then(() => set((old) => old?.filter((r) => r.word !== entry.word)))
                    .catch(() => error(true))
                }
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </Dialog>
      )}
    </section>
  )
}
