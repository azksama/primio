import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { Trash2, Undo2 } from 'lucide-react'
import { Dialog } from './app-ui'
import { t } from './i18n'
import { changeLocal, loadLocal } from './local-scope'
import { collectionKey, collectionLimit, libraryLimit, validTitle } from './library-key'
import { findProgress } from './progress'
import type { UserState, Collection, Progress } from './types'
type Payload =
  | { kind: 'collection'; value: Collection }
  | { kind: 'title'; value: UserState['library'][number]; groups: string[] }
  | { kind: 'history'; value: Progress }
type Deleted = Payload & { uid: string; at: number }
const day = 86400000
export const liveBin = (items: Deleted[] | undefined, now = Date.now()) =>
  Array.isArray(items) ? items.filter((v) => v?.value && v.at > now - day * 30) : []
export function archive(scope: string, payload: Payload) {
  return changeLocal<Deleted[]>('libraryBin', scope, (rows) =>
    [{ ...payload, uid: crypto.randomUUID(), at: Date.now() }, ...liveBin(rows)].slice(0, 200),
  )
}
export function recover(state: UserState, entry: Deleted, now = Date.now()): UserState {
  if (!liveBin([entry], now).length) return state
  const collections = state.collections ?? []
  if (entry.kind === 'collection') {
    if (collections.some((c) => c.id === entry.value.id) || collections.length >= collectionLimit)
      return state
    return { ...state, collections: [...collections, entry.value] }
  }
  if (entry.kind === 'title') {
    const key = collectionKey(entry.value)
    if (
      state.library.some((m) => collectionKey(m) === key) ||
      state.library.length >= libraryLimit ||
      !validTitle(entry.value)
    )
      return state
    return {
      ...state,
      library: [entry.value, ...state.library],
      collections: collections.map((c) =>
        entry.groups.includes(c.id) && c.items.length < libraryLimit && !c.items.includes(key)
          ? { ...c, items: [...c.items, key] }
          : c,
      ),
    }
  }
  const p = entry.value
  if (findProgress(state.progress, p.type, p.videoId)) return state
  const deleted = state.deletedProgress?.find((d) => d.type === p.type && d.videoId === p.videoId)
  const updatedAt = Math.max(now, (deleted?.updatedAt ?? 0) + 1)
  return { ...state, progress: [{ ...p, updatedAt }, ...state.progress].slice(0, 500) }
}
export function LibraryBin({
  scope,
  state,
  change,
}: {
  scope: string
  state: UserState
  change: Dispatch<SetStateAction<UserState>>
}) {
  const [rows, set] = useState<Deleted[]>(),
    [failed, error] = useState(false)
  useEffect(() => {
    let active = true
    void changeLocal<Deleted[]>('libraryBin', scope, (items) =>
      items?.length ? liveBin(items) : undefined,
    ).catch(() => {
      if (active) error(true)
    })
    return () => {
      active = false
    }
  }, [scope])
  function discard(id: string) {
    void changeLocal<Deleted[]>('libraryBin', scope, (items) =>
      liveBin(items).filter((x) => x.uid !== id),
    )
      .then(() => set((prev) => prev?.filter((v) => v.uid !== id)))
      .catch(() => error(true))
  }
  return (
    <>
      <button
        className="secondary bin-trigger"
        aria-label={t('Corbeille')} title={t('Corbeille')} aria-haspopup="dialog"
        onClick={() => {
          error(false)
          void loadLocal<Deleted[]>('libraryBin', scope)
            .then((saved) => set(liveBin(saved)))
            .catch(() => {
              set([])
              error(true)
            })
        }}
      >
        <Trash2 size={18} />
        <span>{t('Corbeille')}</span>
      </button>
      {rows && (
        <Dialog className="extension-sheet" title={t('Corbeille')} onClose={() => set(undefined)}>
          <p className="muted">{t('Éléments supprimés sur cet appareil, conservés 30 jours.')}</p>
          {failed && <p role="alert">{t('Opération impossible')}</p>}
          {!rows.length && !failed && <p>{t('La corbeille est vide.')}</p>}
          {rows.map((v) => (
            <div key={v.uid} className="archive-row">
              <span>
                <strong>{v.value.name}</strong>
                <small>
                  {t(
                    v.kind === 'title'
                      ? 'Ma liste'
                      : v.kind === 'history'
                        ? 'Historique'
                        : 'Collection',
                  )}{' '}
                  · {t('{n} jours restants', { n: Math.ceil(30 - (Date.now() - v.at) / day) })}
                </small>
              </span>
              <button
                className="secondary"
                disabled={recover(state, v) === state}
                onClick={() => {
                  change((s) => (s.activeProfileId === state.activeProfileId ? recover(s, v) : s))
                  discard(v.uid)
                }}
              >
                <Undo2 size={16} />
                {t('Restaurer')}
              </button>
              <button
                className="icon"
                aria-label={t('Supprimer définitivement') + ' ' + v.value.name}
                onClick={() => {
                  if (window.confirm(t('Supprimer définitivement ?'))) discard(v.uid)
                }}
              >
                <Trash2 size={17} />
              </button>
            </div>
          ))}
        </Dialog>
      )}
    </>
  )
}
