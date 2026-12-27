import { useState, useRef, useEffect, useLayoutEffect } from 'react'
import { UsersRound, ShieldCheck } from 'lucide-react'
import { Dialog } from './app-ui'
import { createPin } from './profile-pin'
import { changeScopes, loadLocal } from './local-scope'
import { t } from './i18n'
import type { Meta, Profile, UserState } from './types'
import { collectionKey } from './library-key'
import { compareEpisodes, isEpisodeAvailable } from './episode-order'
import { recordProgress, isWatched, findProgress } from './progress'
type Pin = NonNullable<Profile['pin']>
type Limits = { pin: Pin; age: number; start: string; end: string; quota: number; unrated: boolean }
type Duo = { key: string; partner: string }
export type Rules = { limit?: Limits; episodes?: { id: string; at: number }[]; duos?: Duo[] }
type Authorize = (profile: Profile, fresh?: boolean) => Promise<boolean>
export function classifiedAge(value?: string) {
  const v = value?.toUpperCase().trim() ?? ''
  if (!v) return undefined
  const labels: Record<string, number> = {
    'TV-Y': 0,
    'TV-Y7': 7,
    'TV-G': 0,
    G: 0,
    'TOUS PUBLICS': 0,
    U: 0,
    PG: 8,
    'TV-PG': 10,
    'PG-13': 13,
    'TV-14': 14,
    R: 17,
    'TV-MA': 18,
    'NC-17': 18,
    '18+': 18,
  }
  if (Object.hasOwn(labels, v)) return labels[v]
  const match = v.match(/^(?:FR-?|AGE |FSK |[-])?(\d{1,2})\+?$/)
  return match ? Number(match[1]) : undefined
}
export function fitsTime(start: string, end: string, now = new Date()) {
  const time =
    String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0')
  return start === end || (start < end ? time >= start && time < end : time >= start || time < end)
}
export function endTime(limit?: Limits, now = new Date()) {
  if (!limit || limit.start === limit.end) return 0
  const until = new Date(now)
  const [h, m] = limit.end.split(':').map(Number)
  until.setHours(h, m, 0, 0)
  if (until <= now) until.setDate(until.getDate() + 1)
  return until.getTime()
}
const recent = (r: Rules, now: number) => {
  const events = r.episodes ?? []
  return events.some((ep) => now - ep.at < 30 * 60000) ? events : []
}
// A provider may number every series from "1". Scope the quota by title.
export const episodeKey = (m: Meta, id: string) => JSON.stringify([m.type, m.id, id])
export function restricted(r: Rules, m: Meta, id: string, now = Date.now()) {
  const limit = r.limit
  if (!limit) return ''
  if (!fitsTime(limit.start, limit.end, new Date(now))) return 'En dehors des horaires autorisés'
  const age = classifiedAge(m.ageRating ?? m.certification)
  if (age === undefined ? !limit.unrated : age > limit.age)
    return 'Classification non autorisée pour ce profil'
  const episodes = recent(r, now)
  if (
    m.type !== 'movie' &&
    limit.quota > 0 &&
    !episodes.some((e) => e.id === episodeKey(m, id)) &&
    episodes.length >= limit.quota
  )
    return 'Limite atteinte. Faites une pause de 30 minutes.'
  return ''
}
export function readRules(value?: Rules): Rules {
  if (value === undefined) return {}
  const limit = value?.limit
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    (limit !== undefined &&
      (!limit ||
        !time.test(limit.start) ||
        !time.test(limit.end) ||
        !Number.isInteger(limit.quota) ||
        limit.quota < 1 ||
        limit.quota > 10 ||
        !Number.isInteger(limit.age) ||
        limit.age < 0 ||
        limit.age > 18 ||
        typeof limit.unrated !== 'boolean' ||
        !/^[a-f0-9]{64}$/.test(limit.pin?.hash) ||
        !/^[a-f0-9]{32}$/.test(limit.pin?.salt))) ||
    (value.episodes !== undefined &&
      (!Array.isArray(value.episodes) ||
        value.episodes.some((v) => !Number.isFinite(v?.at) || typeof v.id !== 'string'))) ||
    (value.duos !== undefined &&
      (!Array.isArray(value.duos) ||
        value.duos.some((v) => typeof v?.key !== 'string' || typeof v.partner !== 'string')))
  )
    throw Error(t('Profil indisponible'))
  return value
}
function otherScope(scope: string, id: string) {
  return JSON.stringify([JSON.parse(scope)[0], id])
}
export function commonLimits(rules: Rules[], m: Meta, id: string, now = Date.now()) {
  const deadlines: number[] = []
  for (const entry of rules) {
    const reason = restricted(entry, m, id, now)
    if (reason) throw Error(t(reason))
    const until = endTime(entry.limit, new Date(now))
    if (until) deadlines.push(until)
  }
  return {
    controlled: rules.some((r) => r.limit),
    stopAt: deadlines.length ? Math.min(...deadlines) : 0,
  }
}
export function useFamily(scope: string, profile: Profile, ready: boolean, unlock: Authorize) {
  const [saved, replace] = useState<{ scope: string; rules: Rules }>()
  const [failed, setFailed] = useState(false)
  const identity = useRef(scope)
  useLayoutEffect(() => {
    identity.current = scope
  }, [scope])
  useEffect(() => {
    if (!ready) return
    let active = true
    setFailed(false)
    void loadLocal<Rules>('familyRules', scope)
      .then((r) => {
        if (active) replace({ scope, rules: readRules(r) })
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [scope, ready])
  const loaded = ready && !failed && saved?.scope === scope
  const rules = loaded ? saved.rules : {}
  const limit = rules.limit
  async function authorize() {
    if (!loaded || scope !== identity.current) return false
    if (!limit) return true
    return (
      (await unlock(
        { ...profile, id: 'responsible:' + profile.id, name: t('Responsable'), pin: limit.pin },
        true,
      )) && scope === identity.current
    )
  }
  async function commit(others: string[], update: (values: Rules[]) => Rules[]) {
    if (!loaded || identity.current !== scope) throw Error(t('Profil indisponible'))
    let rules: Rules = {}
    await changeScopes<Rules>(
      'familyRules',
      [scope, ...others.map((id) => otherScope(scope, id))],
      (values) => {
        if (identity.current !== scope) throw Error(t('Profil indisponible'))
        const next = update(values.map(readRules)).map(readRules)
        rules = next[0]
        return next
      },
    )
    if (identity.current === scope) replace({ scope, rules })
  }
  async function inspect(m: Meta, id: string, partner?: string) {
    if (!loaded || identity.current !== scope) throw Error(t('Profil indisponible'))
    const all = [rules]
    if (partner) {
      const other = readRules(await loadLocal<Rules>('familyRules', otherScope(scope, partner)))
      if (
        !other.duos?.some((d) => d.key === collectionKey(m) && d.partner === profile.id) ||
        identity.current !== scope
      )
        throw Error(t('Profil indisponible'))
      all.push(other)
    }
    return commonLimits(all, m, id)
  }
  async function count(m: Meta, id: string, partner?: string) {
    if ((!partner && !limit) || m.type === 'movie') return
    const at = Date.now()
    await commit(partner ? [partner] : [], (values) =>
      values.map((value) => {
        if (!value.limit) return value
        const key = episodeKey(m, id)
        const history = recent(value, at).filter((ep) => ep.id !== key)
        return { ...value, episodes: [{ id: key, at }, ...history].slice(0, 20) }
      }),
    )
  }
  const check = (m: Meta, id: string) => (loaded ? restricted(rules, m, id) : 'Profil indisponible')
  const pair = (m: Meta) => rules.duos?.find((x) => x.key === collectionKey(m))?.partner
  return {
    loaded,
    failed,
    authorize,
    limit,
    check,
    count,
    inspect,
    pair,
    save: (limit?: Limits) => commit([], ([prev]) => [{ ...prev, limit, episodes: [] }]),
    async link(m: Meta, partner?: string) {
      const key = collectionKey(m)
      const others = Array.from(new Set([partner, pair(m)].filter((v): v is string => !!v)))
      await commit(others, (values) =>
        values.map((entry, i) => {
          const id = i ? others[i - 1] : profile.id
          const current = entry.duos?.find((d) => d.key === key)?.partner
          if (i && current && current !== profile.id) {
            if (id === partner) throw Error(t('Série déjà suivie à deux sur ce profil.'))
            return entry
          }
          const target = i ? (id === partner ? profile.id : undefined) : partner
          const list = (entry.duos ?? []).filter((d) => d.key !== key)
          if (target && list.length >= 100) throw Error(t('Limite de séries atteinte.'))
          return { ...entry, duos: target ? [{ key, partner: target }, ...list] : list }
        }),
      )
    },
  }
}
export type Family = ReturnType<typeof useFamily>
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
export function commonEpisode(m: Meta, state: UserState, other: Profile) {
  const watched = (p: Profile['progress']) =>
    new Set(p.filter((v) => v.type === m.type && isWatched(v)).map((v) => v.videoId))
  const left = watched(state.progress),
    right = watched(other.progress)
  const episodes = m.videos?.filter((v) => isEpisodeAvailable(v)).sort(compareEpisodes) ?? []
  return episodes.find((v) => !left.has(v.id) || !right.has(v.id))?.id ?? episodes[0]?.id
}
export function alsoRecord(
  state: UserState,
  partner: string,
  m: Meta,
  id: string,
  pos: number,
  duration: number,
  at: number,
) {
  return {
    ...state,
    profiles: state.profiles.map((p) =>
      p.id !== partner || isWatched(findProgress(p.progress, m.type, id))
        ? p
        : {
            ...p,
            progress: recordProgress(
              p.progress,
              m,
              id,
              pos,
              duration,
              at,
              undefined,
              p.deletedProgress,
            ),
          },
    ),
  }
}
export function DuoButton({
  state,
  m,
  family,
  unlock,
  play,
}: {
  state: UserState
  m: Meta
  family: Family
  unlock: Authorize
  play: (partner: string, id: string) => void
}) {
  const [open, show] = useState(false),
    [error, fail] = useState('')
  const partner = state.profiles.find((p) => p.id === family.pair(m))
  if (!m.videos?.length || state.profiles.length < 2) return null
  return (
    <>
      <button className="secondary" onClick={() => show(true)}>
        <UsersRound />
        {t('Séries à deux')}
        {partner && ' · ' + partner.name}
      </button>
      {open && (
        <Dialog
          className="extension-sheet"
          title={t('Séries à deux')}
          error={error}
          onClose={() => show(false)}
        >
          <p className="muted">
            {t('Reprenez au premier épisode commun. La lecture avancera sur les deux profils.')}
          </p>
          {state.profiles
            .filter((p) => p.id !== state.activeProfileId)
            .map((p) => (
              <button
                key={p.id}
                className="family-control"
                onClick={async () => {
                  try {
                    if (!(await unlock(p, true))) return
                    const id = commonEpisode(m, state, p)
                    if (!id) throw Error(t('Aucun épisode disponible pour ce contenu.'))
                    await family.link(m, p.id)
                    show(false)
                    play(p.id, id)
                  } catch (e) {
                    fail((e as Error).message)
                  }
                }}
              >
                <UsersRound size={20} />
                {p.name}
              </button>
            ))}
          {partner && (
            <button
              className="secondary"
              onClick={() =>
                void family
                  .link(m)
                  .then(() => show(false))
                  .catch((e) => fail(e.message))
              }
            >
              {t('Dissocier')}
            </button>
          )}
        </Dialog>
      )}
    </>
  )
}
