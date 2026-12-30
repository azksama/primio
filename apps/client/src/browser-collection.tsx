import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Bookmark, Check, FolderPlus, Search } from 'lucide-react'
import { Dialog } from './app-ui'
import { MediaImage } from './media-image'
import { t } from './i18n'
import { isAnime } from './preferences'
import { lookup, searchIndex } from './search-index'
import { discoveryPool } from './discovery'
import { metadata } from './addons'
import {
  collectionKey,
  collectionLimit,
  collectionNameLimit,
  libraryLimit,
  validTitle,
} from './library-key'
import type { CollectLink } from './deeplinks'
import type { Addon, Meta, UserState } from './types'
import './browser-collection.css'

export function commitCollection(
  state: UserState,
  profileId: string,
  m: Meta,
  dest: string,
  newName?: string,
): UserState {
  if (state.activeProfileId !== profileId || !validTitle(m) || dest.length > 64) return state
  const key = collectionKey(m)
  const groups = state.collections ?? []
  const found = groups.find((g) => g.id === dest)
  if (
    dest &&
    !newName &&
    (!found || found.rules || (found.items.length >= 2000 && !found.items.includes(key)))
  )
    return state
  if (
    newName !== undefined &&
    (!dest ||
      groups.length >= collectionLimit ||
      !newName.trim() ||
      newName.trim().length > collectionNameLimit ||
      found)
  )
    return state
  if (
    state.library.length >= libraryLimit &&
    !state.library.some((existing) => collectionKey(existing) === key)
  )
    return state
  const library = state.library.some((existing) => collectionKey(existing) === key)
    ? state.library
    : [
        {
          id: m.id,
          type: m.type,
          name: m.name,
          poster: m.poster,
          category: isAnime(m) ? ('anime' as const) : undefined,
        },
        ...state.library,
      ]
  if (!dest) return { ...state, library }
  const collections = newName
    ? [...groups, { id: dest, name: newName.trim(), items: [key] }]
    : groups.map((g) =>
        g.id !== dest
          ? g
          : {
              ...g,
              items: g.items.includes(key) ? g.items : [...g.items, key],
              excluded: g.excluded?.filter((k) => k !== key),
            },
      )
  return { ...state, library, collections }
}

export function BrowserCollection({
  link,
  state,
  profile,
  items,
  addons,
  save,
  close,
  done,
}: {
  link: CollectLink
  state: UserState
  profile: string
  items: Meta[]
  addons: Addon[]
  save: Dispatch<SetStateAction<UserState>>
  close: () => void
  done: () => void
}) {
  const [query, setQuery] = useState(link.name)
  const [list, setList] = useState<Meta[]>([])
  const [busy, working] = useState(false)
  const [failed, fail] = useState(false)
  const [selected, select] = useState<Meta>()
  const [destination, setDestination] = useState('')
  const [name, setName] = useState('')
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const matches = useMemo(() => {
    const all = searchIndex([...items, ...list])
    const ranked = new Map(
      lookup(all, query, 'Titres').map((hit) => [collectionKey(hit.m), hit.score]),
    )
    function score(m: Meta) {
      const exact = link.id && query === link.name && m.id === link.id
      const base = ranked.get(collectionKey(m))
      if (!base && !exact) return 0
      return (
        (base ?? 0) +
        (exact ? 250 : 0) +
        (link.type === (isAnime(m) ? 'anime' : m.type) ? 22 : 0) +
        (link.year && m.releaseInfo?.startsWith(link.year) ? 28 : 0)
      )
    }
    return all
      .map((m) => ({ m, score: score(m) }))
      .filter((c) => c.score)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
  }, [items, list, query, link])
  async function search() {
    if (!query.trim() || busy) return
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    working(true)
    fail(false)
    // A deep link never triggers an outgoing query without an explicit confirmation.
    const all = await Promise.allSettled([
      discoveryPool(
        addons,
        query.trim(),
        [],
        undefined,
        'all',
        true,
        undefined,
        undefined,
        request.signal,
      ),
      link.id && query === link.name
        ? metadata(
            addons,
            {
              name: link.name,
              id: link.id,
              type: link.type === 'anime' ? 'series' : link.type,
            },
            { signal: request.signal, lane: 'search' },
          ).then((m) => (m.metadataStatus === 'unavailable' ? [] : [m]))
        : Promise.resolve([]),
    ])
    if (request.signal.aborted) return
    const next = all.flatMap((v) => (v.status === 'fulfilled' ? v.value : []))
    setList(next)
    fail(!next.length)
    working(false)
  }
  const creating = destination === 'new:'
  const groups = (state.collections ?? []).filter((g) => !g.rules)
  const added = selected && state.library.some((m) => collectionKey(m) === collectionKey(selected))
  const full = selected && !added && state.library.length >= libraryLimit
  const blocked =
    !!full ||
    !selected ||
    !validTitle(selected) ||
    !!(destination && !creating && !groups.some((g) => g.id === destination)) ||
    (creating && (groups.length >= collectionLimit || !name.trim()))
  return (
    <Dialog title={t('Ajouter à Primio')} className="browser-collection" onClose={close}>
      <p className="collect-identity">
        <Bookmark size={18} />
        {profile} · {link.name} {link.year && '(' + link.year + ')'}
      </p>
      {!selected ? (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void search()
            }}
          >
            <input
              aria-label={t('Titre')}
              maxLength={150}
              value={query}
              onChange={(event) => {
                controller.current?.abort()
                working(false)
                fail(false)
                setList([])
                setQuery(event.target.value)
              }}
            />
            <button className="secondary" disabled={!query.trim() || busy}>
              <Search size={18} />
              {busy ? t('Recherche…') : t('Rechercher')}
            </button>
          </form>
          <p role="status" className="muted">
            {failed
              ? t('Aucun résultat')
              : matches.length
                ? t('Vérifiez la fiche à ajouter.')
                : t('Recherchez ce titre dans vos catalogues.')}
          </p>
          <div className="collect-list">
            {matches.map(({ m }) => (
              <button
                key={collectionKey(m)}
                onClick={() => {
                  controller.current?.abort()
                  working(false)
                  select(m)
                }}
              >
                <MediaImage src={m.poster} fallback={m.background} poster />
                <span>
                  <strong>{m.name}</strong>
                  <small>
                    {[
                      isAnime(m) ? t('Anime') : m.type === 'movie' ? t('Film') : t('Série'),
                      m.releaseInfo,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="collect-list">
            <button onClick={() => select(undefined)}>
              <MediaImage src={selected.poster} fallback={selected.background} poster />
              <strong>{selected.name}</strong>
              <small>{t('Modifier')}</small>
            </button>
          </div>
          <div className="collect-targets">
            {[
              { id: '', name: t('Ma liste') },
              ...groups,
              ...((state.collections ?? []).length < collectionLimit
                ? [{ id: 'new:', name: t('Nouvelle collection') }]
                : []),
            ].map((group) => (
              <button
                key={group.id}
                aria-pressed={destination === group.id}
                disabled={
                  'items' in group &&
                  Array.isArray(group.items) &&
                  group.items.length >= 2000 &&
                  !group.items.includes(collectionKey(selected))
                }
                onClick={() => setDestination(group.id)}
              >
                {group.id === 'new:' ? <FolderPlus /> : <Bookmark />}
                {group.name}
                {destination === group.id && <Check />}
              </button>
            ))}
          </div>
          {creating && (
            <input
              autoFocus
              aria-label={t('Nom de la collection')}
              placeholder={t('Nom de la collection')}
              maxLength={collectionNameLimit}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
          {full && <p role="alert">{t('Limite de 2 000 titres atteinte.')}</p>}
          {!validTitle(selected) && <p role="alert">{t('Fiche invalide.')}</p>}
          <button
            className="primary"
            disabled={blocked}
            onClick={() => {
              const id = creating ? crypto.randomUUID() : destination
              save((s) =>
                commitCollection(
                  s,
                  state.activeProfileId,
                  selected,
                  id,
                  creating ? name.trim() : undefined,
                ),
              )
              done()
            }}
          >
            <Check size={18} />
            {added && !destination ? t('Déjà dans ma liste') : t('Confirmer')}
          </button>
        </>
      )}
    </Dialog>
  )
}
