import { useState, useEffect } from 'react'
import { Dialog } from './app-ui'
import { MediaImage } from './media-image'
import { t } from './i18n'
import { tmdbToken } from './metadata-provider'
import { collectionKey } from './library-key'
import { normalizeName, provider } from './screen-credits'
import type { Meta } from './types'

type Person = { photo?: string; bio?: string; credits: Meta[] }
type Role = 'cast' | 'director'
const image = (s: unknown) =>
  typeof s === 'string' && /^\/[\w.-]+$/.test(s) ? 'https://image.tmdb.org/t/p/w342' + s : undefined
export function People({
  names,
  role,
  account,
  current,
  known,
  open,
}: {
  names: string[]
  role: Role
  account: string
  current: Meta
  known: Meta[]
  open: (m: Meta) => void
}) {
  const [name, setName] = useState('')
  return (
    <>
      {names.map((n, i) => (
        <span key={n + i}>
          {i > 0 ? ', ' : ''}
          <button className="person-link" onClick={() => setName(n)}>
            {n}
          </button>
        </span>
      ))}
      {name && (
        <PersonSheet {...{ name, role, account, current, known, open }} close={() => setName('')} />
      )}
    </>
  )
}
function PersonSheet({
  name,
  role,
  account,
  current,
  known,
  open,
  close,
}: {
  name: string
  role: Role
  account: string
  current: Meta
  known: Meta[]
  open: (m: Meta) => void
  close: () => void
}) {
  const [person, setPerson] = useState<Person>()
  const [status, setStatus] = useState('loading')
  const [retry, setRetry] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [opening, setOpening] = useState(false)
  const [request] = useState(() => ({ live: true }))
  const local = known.filter(
    (m) =>
      collectionKey(m) !== collectionKey(current) &&
      [...(m.cast ?? []), ...(m.director ?? [])].includes(name),
  )
  useEffect(() => {
    let active = true
    request.live = true
    const controller = new AbortController()
    setStatus('loading')
    void (async () => {
      const key = await tmdbToken(account)
      if (!active) return
      if (!key) {
        setStatus('local')
        return
      }
      const get = provider(key, controller.signal)
      const result = await get('search/person', { query: name, include_adult: 'false' })
      if (!active) return
      const people = result.results.filter(
        (p: any) =>
          Number.isSafeInteger(p.id) &&
          [p.name, p.original_name].some((n) => n && normalizeName(n) === normalizeName(name)),
      )
      const match = people.filter((p: any) =>
        p.known_for?.some(
          (m: any) => normalizeName(m.title || m.name || '') === normalizeName(current.name),
        ),
      )
      const candidates =
        match.length === 1
          ? match
          : people.length === 1
            ? people
            : people.filter(
                (p: any) => p.known_for_department === (role === 'cast' ? 'Acting' : 'Directing'),
              )
      if (candidates.length !== 1) {
        setStatus('ambiguous')
        return
      }
      const id = candidates[0].id
      const detail = await get('person/' + id, { append_to_response: 'combined_credits' })
      if (!active) return
      const credits = detail.combined_credits ?? {}
      const entries = [
        ...(credits.cast ?? []),
        ...(credits.crew ?? []).filter((c: any) => c.job === 'Director'),
      ]
      const films: Meta[] = entries
        .filter(
          (m) =>
            !m.adult &&
            ['tv', 'movie'].includes(m.media_type) &&
            Number.isSafeInteger(m.id) &&
            typeof (m.title || m.name) === 'string',
        )
        .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
        .map((m) => ({
          id: 'tmdb:' + m.id,
          type: m.media_type === 'movie' ? 'movie' : 'series',
          name: m.title || m.name,
          releaseInfo: (m.release_date || m.first_air_date)?.slice(0, 4),
          poster: image(m.poster_path),
          description: typeof m.overview === 'string' ? m.overview : undefined,
        }))
      setPerson({
        photo: image(detail.profile_path),
        bio: typeof detail.biography === 'string' ? detail.biography : undefined,
        credits: films,
      })
      setStatus('ready')
    })().catch(() => {
      if (active) setStatus('error')
    })
    return () => {
      active = false
      request.live = false
      controller.abort()
    }
  }, [account, name, role, retry, current.name, request])
  const entries = [
    ...new Map(
      [...(person?.credits ?? []), ...local].map((m) => [
        m.type + normalizeName(m.name) + (m.releaseInfo ?? '').slice(0, 4),
        m,
      ]),
    ).values(),
  ]
  async function select(meta: Meta) {
    setOpening(true)
    let next = meta
    try {
      if (/^tmdb:\d+$/.test(meta.id)) {
        const key = await tmdbToken(account)
        if (key && request.live) {
          const details = await provider(key)(
            (meta.type === 'movie' ? 'movie' : 'tv') + '/' + meta.id.slice(5),
            { append_to_response: 'external_ids' },
          )
          const id = details.imdb_id ?? details.external_ids?.imdb_id
          if (/^tt\d+$/.test(id)) next = { ...meta, id }
        }
      }
    } catch {
      /* Addons can also accept TMDB IDs. */
    }
    if (request.live) {
      close()
      open(next)
    }
  }
  return (
    <Dialog title={name} onClose={close} className="person-sheet">
      {status === 'loading' && <p role="status">{t('Chargement…')}</p>}
      {status === 'local' && (
        <p className="muted">
          {t('Connectez TMDB pour afficher la biographie et la filmographie.')}
        </p>
      )}
      {status === 'ambiguous' && <p className="muted">{t('Identité non confirmée')}</p>}
      {status === 'error' && (
        <button className="secondary" onClick={() => setRetry((n) => n + 1)}>
          {t('Réessayer')}
        </button>
      )}
      {person && (
        <div className="person-bio">
          {person.photo && <MediaImage src={person.photo} poster />}
          {person.bio && <div className="bio-copy">
            <p>{expanded || person.bio.length <= 280 ? person.bio : person.bio.slice(0,280).replace(/\s+\S*$/, '') + '…'}</p>
            {person.bio.length > 280 && <button className="text-button" aria-expanded={expanded} onClick={() => setExpanded(v=>!v)}>
              {expanded ? t('Voir moins') : t('Voir plus')}
            </button>}
          </div>}
        </div>
      )}
      {entries.length > 0 && <h3>{t('Filmographie')}</h3>}
      <div className="credit-grid">
        {entries.slice(0, 120).map((m) => (
          <button key={collectionKey(m)} disabled={opening} onClick={() => void select(m)}>
            <MediaImage src={m.poster} fallback={m.background} poster />
            <strong title={m.name}>{m.name}</strong>
            <small>
              {m.type === 'movie' ? t('Film') : t('Série')} {m.releaseInfo?.slice(0,4)}
            </small>
          </button>
        ))}
      </div>
    </Dialog>
  )
}
