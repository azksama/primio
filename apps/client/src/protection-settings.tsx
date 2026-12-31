import { useLayoutEffect, useRef, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { Dialog } from './app-ui'
import { DialogShell } from './dialog-shell'
import { createPin } from './profile-pin'
import { t } from './i18n'
import type { Profile } from './types'
import type { Family } from './family'

export function FamilySettings({
  family,
  onProtected,
}: {
  family: Family
  onProtected: () => void
}) {
  const [open, show] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [pin, setPin] = useState(''),
    [repeat, confirm] = useState('')
  const [age, setAge] = useState(12),
    [quota, setQuota] = useState(2),
    [start, from] = useState('08:00'),
    [end, until] = useState('20:30'),
    [unrated, allow] = useState(false)
  const l = family.limit
  async function save(disable = false) {
    try {
      setBusy(true)
      setError('')
      if (!disable && (!start || !end || pin !== repeat))
        throw Error(t('Vérifiez les horaires et le code.'))
      const code = disable ? undefined : (l?.pin ?? (await createPin(pin)))
      await family.save(code ? { pin: code, age, start, end, quota, unrated } : undefined)
      show(false)
      setPin('')
      confirm('')
      if (!disable) onProtected()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section>
      <button
        className="secondary"
        disabled={!family.loaded}
        onClick={async () => {
          if (!(await family.authorize())) return
          setAge(l?.age ?? 12)
          setQuota(l?.quota ?? 2)
          from(l?.start ?? '08:00')
          until(l?.end ?? '20:30')
          allow(!!l?.unrated)
          setPin('')
          confirm('')
          setError('')
          show(true)
        }}
      >
        <ShieldCheck size={19} />
        {t('Contrôle parental')} · {t(l ? 'Activé' : 'Désactivé')}
      </button>
      {family.failed && <p role="alert">{t('Profil indisponible')}</p>}
      {open && (
        <Dialog
          className="extension-sheet"
          title={t('Contrôle parental')}
          onClose={() => show(false)}
          error={error}
        >
          <p className="muted">
            {t('Sur cet appareil, pour le profil actif. Utilisez un code responsable distinct.')}
          </p>
          <label className="family-control">
            <span>{t('Âge maximum')}</span>
            <select value={age} onChange={(e) => setAge(+e.target.value)}>
              {[0, 6, 8, 10, 12, 13, 14, 16, 17, 18].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label className="family-control">
            <span>{t('Autoriser les titres sans classification')}</span>
            <input type="checkbox" checked={unrated} onChange={(e) => allow(e.target.checked)} />
          </label>
          <div className="family-control">
            <span>
              {t('Horaires autorisés')}
              <small>{t('Horaires identiques pour autoriser toute la journée.')}</small>
            </span>
            <input
              aria-label={t('Début de la plage horaire')}
              type="time"
              value={start}
              onChange={(e) => from(e.target.value)}
            />
            <input
              aria-label={t('Fin de la plage horaire')}
              type="time"
              value={end}
              onChange={(e) => until(e.target.value)}
            />
          </div>
          <label className="family-control">
            <span>
              {t('Épisodes à la suite')}
              <small>{t('Compteur réinitialisé après 30 minutes de pause.')}</small>
            </span>
            <select value={quota} onChange={(e) => setQuota(+e.target.value)}>
              {[1, 2, 3, 4, 5, 6, 8, 10].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          {!l && (
            <>
              {[pin, repeat].map((v, i) => (
                <label className="family-control" key={i}>
                  <span>{t(i ? 'Confirmer le code' : 'Code responsable')}</span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={v}
                    inputMode="numeric"
                    maxLength={8}
                    onChange={(e) => (i ? confirm : setPin)(e.target.value.replace(/\D/g, ''))}
                  />
                </label>
              ))}
            </>
          )}
          <div className="family-actions">
            <button disabled={busy} className="primary" onClick={() => void save()}>
              {t('Enregistrer')}
            </button>
            {l && (
              <button disabled={busy} className="secondary" onClick={() => void save(true)}>
                {t('Désactiver')}
              </button>
            )}
          </div>
        </Dialog>
      )}
    </section>
  )
}
export function PinSettings({
  profile,
  unlock,
  onChange,
}: {
  profile: Profile
  unlock: (p: Profile) => Promise<boolean>
  onChange: (pin: Profile['pin']) => void
}) {
  const [open, setOpen] = useState(false),
    [pin, setPin] = useState(''),
    [confirmation, setConfirmation] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const operation = useRef(0)
  useLayoutEffect(() => {
    ++operation.current
    setOpen(false)
    setPin('')
    setConfirmation('')
    setBusy(false)
    return () => { ++operation.current }
  }, [profile.id, profile.pin?.hash])
  return (
    <section className="pin-settings">
      <button
        className="row"
        onClick={async () => {
          const sequence = operation.current
          if (await unlock(profile) && sequence === operation.current) {
            setOpen(true)
            setError('')
          }
        }}
      >
        {t(profile.pin ? 'Modifier le PIN du profil' : 'Protéger ce profil par un PIN')}
      </button>
      {open && (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (pin !== confirmation) {
              setError(t('Les codes ne correspondent pas.'))
              return
            }
            setBusy(true)
            const sequence = operation.current
            try {
              const created = await createPin(pin)
              if (sequence !== operation.current) return
              onChange(created)
              setOpen(false)
              setPin('')
              setConfirmation('')
            } catch (e) {
              if (sequence === operation.current) setError(String(e))
            } finally {
              if (sequence === operation.current) setBusy(false)
            }
          }}
        >
          <label className="field">
            {t('Nouveau PIN (4 à 8 chiffres)')}
            <input
              inputMode="numeric"
              type="password"
              pattern="[0-9]{4,8}"
              minLength={4}
              maxLength={8}
              required
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            />
          </label>
          <label className="field">
            {t('Confirmer le PIN')}
            <input
              inputMode="numeric"
              type="password"
              maxLength={8}
              required
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value.replace(/\D/g, ''))}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="dialog-actions">
            <button disabled={busy} className="primary">
              {t('Enregistrer')}
            </button>
            {profile.pin && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  onChange(null)
                  setOpen(false)
                }}
              >
                {t('Retirer le PIN')}
              </button>
            )}
            <button type="button" onClick={() => { ++operation.current; setBusy(false); setOpen(false) }}>
              {t('Annuler')}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
