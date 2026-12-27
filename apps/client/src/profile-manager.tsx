import { t } from './i18n'
import { useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Check, Plus, Trash2, Pencil } from './icons'
import type { UserState } from './types'
import {
  profileColors,
  avatarUrl,
  freeAvatar,
  switchProfile,
  snapshotState,
  defaults,
} from './preferences'
import { AvatarPicker } from './components'

export function Profiles({
  state,
  setState,
  connected,
  authorize,
  onSync,
  beforeRemove,
  onError,
}: {
  state: UserState
  setState: Dispatch<SetStateAction<UserState>>
  authorize: (profile: UserState['profiles'][number]) => Promise<boolean>
  connected: boolean
  onSync: () => void
  beforeRemove: (id: string) => Promise<void>
  onError: (error: unknown) => void
}) {
  const [deleting, setDeleting] = useState(false)
  const alive = useRef(true)
  useLayoutEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const [editing, setEditing] = useState<string | null>(null),
    [name, setName] = useState(''),
    [color, setColor] = useState(profileColors[0]),
    [avatar, setAvatar] = useState('14'),
    [removing, setRemoving] = useState<string | null>(null)
  const save = () => {
    if (!name.trim()) return
    setState((s) => {
      const current = snapshotState(s)
      const id = editing === 'new' ? crypto.randomUUID() : editing!
      if (current.profiles.some((p) => p.id !== id && p.avatar === avatar)) return s
      const profiles =
        editing === 'new'
          ? [
              ...current.profiles,
              {
                id,
                name: name.trim(),
                color,
                avatar,
                library: [],
                progress: [],
                settings: { ...defaults },
              },
            ]
          : current.profiles.map((p) =>
              p.id === id ? { ...p, name: name.trim(), color, avatar } : p,
            )
      return { ...current, profiles }
    })
    setEditing(null)
  }
  return (
    <section className="profiles">
      <div className="section-head">
        <h2>{t('Profils')}</h2>
        <small>{state.profiles.length}/6</small>
      </div>
      <div className="profile-grid">
        {state.profiles.map((p) => (
          <article
            className={'profile-card glass ' + (p.id === state.activeProfileId ? 'selected' : '')}
            key={p.id}
          >
            <button
              className="profile-pick"
              onClick={async () => {
                if (await authorize(p)) setState((s) => switchProfile(s, p.id))
              }}
              aria-pressed={p.id === state.activeProfileId}
            >
              <span className="avatar" style={{ background: p.color, color: '#101110' }}>
                <img src={avatarUrl(p.avatar)} alt="" />
              </span>
              <strong>{p.name}</strong>
              <small className="profile-status">
                {p.id === state.activeProfileId ? t('Actif') : '\u00a0'}
              </small>
            </button>
            <div className="profile-actions">
              <button
                className="icon"
                aria-label={t('Modifier ') + p.name}
                onClick={async () => {
                  if (!(await authorize(p))) return
                  setEditing(p.id)
                  setName(p.name)
                  setColor(p.color)
                  setAvatar(p.avatar ?? freeAvatar(state.profiles, p.id))
                }}
              >
                <Pencil size={17} />
              </button>
              {state.profiles.length > 1 && (
                <button
                  className="icon"
                  aria-label={t('Supprimer ') + p.name}
                  onClick={async () => {
                    if (await authorize(p)) setRemoving(p.id)
                  }}
                >
                  <Trash2 size={17} />
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {state.profiles.length < 6 && (
        <button
          className="secondary"
          onClick={() => {
            setEditing('new')
            setName('')
            setColor(profileColors[state.profiles.length % profileColors.length])
            setAvatar(freeAvatar(state.profiles))
          }}
        >
          <Plus />
          {t('Ajouter un profil')}
        </button>
      )}
      {editing && (
        <form
          className="profile-editor glass"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <label className="field">
            {t('Nom du profil')}
            <input
              autoFocus
              required
              maxLength={32}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <AvatarPicker
            value={avatar}
            profiles={state.profiles}
            editing={editing}
            onChange={setAvatar}
          />
          <button className="primary">{t('Enregistrer')}</button>
          <button type="button" className="secondary" onClick={() => setEditing(null)}>
            {t('Annuler')}
          </button>
        </form>
      )}
      {removing && (
        <div className="profile-editor glass" role="alert">
          <p>{t('Supprimer ce profil, sa liste et ses téléchargements sur cet appareil ?')}</p>
          <button
            className="secondary danger"
            disabled={deleting}
            onClick={async () => {
              setDeleting(true)
              try {
                await beforeRemove(removing)
                if (!alive.current) return
                setState((s) => {
                  const remaining = s.profiles.filter((p) => p.id !== removing)
                  if (!remaining.length || remaining.length === s.profiles.length) return s
                  const next =
                    s.activeProfileId === removing
                      ? switchProfile(s, remaining[0].id)
                      : snapshotState(s)
                  return { ...next, profiles: next.profiles.filter((p) => p.id !== removing) }
                })
                setRemoving(null)
              } catch (error) {
                if (alive.current) onError(error)
              } finally {
                if (alive.current) setDeleting(false)
              }
            }}
          >
            {t('Supprimer le profil')}
          </button>
          <button className="secondary" disabled={deleting} onClick={() => setRemoving(null)}>
            {t('Annuler')}
          </button>
        </div>
      )}
      {connected && (
        <button className="row" onClick={onSync}>
          {t('Synchroniser les profils')}
          <Check />
        </button>
      )}
    </section>
  )
}
