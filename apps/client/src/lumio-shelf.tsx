import {QueueButton} from './play-queue'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Search, X, Link2, LoaderCircle, Unlink } from 'lucide-react'
import { Dialog } from './app-ui'
import { MediaImage } from './media-image'
import { addonQueue } from './addon-queue'
import { catalog } from './addons'
import { createCatalogPager } from './catalog-pager'
import { t } from './i18n'
import { changeLocal, loadLocal } from './local-scope'
import {
  lumioFolders,
  lumioCollection,
  lumioLibrary,
  lumioTitles,
  publicLumio,
  type LumioLine,
  lumioMember,
  lumioPage,
  lumioThemes,
  type Folder,
  type LumioSession,
} from './lumio'
import { CatalogFeed, ProgressiveList } from './progressive'
import type { Addon, Meta } from './types'
import './lumio.css'

const request = <T,>(operation: string, body: object) =>
  invoke<T>('provider_request', { operation, body })
type Browse = {
  open: (f: Folder) => void
  poster: (m: Meta) => ReactNode
  details: (m: Meta) => void
}
type Matches = (title: string) => boolean
type Session = LumioSession
type Page = ReturnType<typeof lumioPage>

// Anonymous responses only. Sessions, profile catalogs and their artwork never
// enter this cache. All network calls use the native, fixed-host adapter.
function publicCache<T>(op: string, parse: (data: unknown) => T, lifetime: number) {
  const values = new Map<string, { at: number; read: Promise<T> }>()
  return (body: object) => {
    const key = JSON.stringify(body)
    const old = values.get(key)
    if (old && Date.now() - old.at < lifetime) return old.read
    const read = addonQueue
      .schedule('https://mylumio.tv', op === 'lumioLibrary' ? 'catalog' : 'search', () =>
        request(op, body),
      )
      .then(parse)
      .catch((error) => {
        if (values.get(key)?.read === read) values.delete(key)
        throw error
      })
    values.set(key, { at: Date.now(), read })
    if (values.size > 18) values.delete(values.keys().next().value!)
    return read
  }
}
const library = publicCache('lumioLibrary', lumioLibrary, 30 * 60_000)
const family = publicCache('lumioCollection', lumioCollection, 15 * 60_000)
const line = publicCache('lumioLine', lumioTitles, 2 * 60_000)

function usePublicRead<T>(load: (body: object) => Promise<T>, body?: object) {
  const [result, set] = useState<{ value?: T; key: string; error?: boolean }>()
  const [attempt, retry] = useState(0)
  const key = JSON.stringify([body, attempt])
  useEffect(() => {
    if (!body) return
    let live = true
    load(body).then(
      (value) => {
        if (live) set({ key, value })
      },
      () => {
        if (live) set({ key, error: true })
      },
    )
    return () => {
      live = false
    }
  }, [key, load])
  const current = result?.key === key ? result : undefined
  return {
    items: current?.value,
    pending: !!body && !current,
    retry: current?.error && (
      <button className="secondary" onClick={() => retry((n) => n + 1)}>
        {t('Réessayer')}
      </button>
    ),
  }
}

function PublicFamily({
  folder,
  open,
  matches,
}: {
  folder: Folder
  open: Browse['open']
  matches: Matches
}) {
  const result = usePublicRead(family, { group: folder.family })
  return (
    <>
      {result.retry}
      {result.pending ? (
        <p role="status">{t('Chargement…')}</p>
      ) : (
        <Tiles folders={result.items ?? folder.children ?? []} open={open} matches={matches} />
      )}
    </>
  )
}

function PublicTitles({
  lines,
  poster,
  matches,
}: {
  lines: LumioLine[]
  poster: Browse['poster']
  matches: Matches
}) {
  const [index, select] = useState(0)
  const result = usePublicRead(line, lines[index].body)
  const items = result.items?.filter((m) => matches(m.name))
  return (
    <>
      <div className="lumio-actions">
      {lines.length > 1 && (
        <div className="lumio-lines chips" role="group" aria-label={t('Catalogue')}>
          {lines.map(({ label }, i) => (
            <button
              key={i}
              type="button"
              className={index === i ? 'selected' : ''}
              aria-pressed={index === i}
              onClick={() => select(i)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {items && <QueueButton items={items}/>}
      </div>
      {result.retry}
      {items?.length === 0 && <p>{t('Aucun résultat')}</p>}
      <ProgressiveList
        key={index}
        items={items ?? []}
        loading={result.pending}
        renderItem={poster}
        className="poster-grid"
      />
    </>
  )
}

// Some profile catalogs have no image in the manifest. Reuse their first
// page, lazily and at the lowest priority, only while the tile is visible.
function CatalogArt({ folder }: { folder: Folder }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [cover, setCover] = useState<Meta>()
  const example = folder.children?.[0] ?? folder
  const target = example.targets?.[0]
  useEffect(() => {
    if (!target || target.catalog.showInHome === false || !ref.current) return
    const controller = new AbortController()
    const { signal } = controller
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      const { addon, catalog: c } = target
      void catalog(
        addon,
        c.type,
        c.id,
        example.genre ? { genre: example.genre } : undefined,
        true,
        signal,
        'prefetch',
      )
        .then((items) => {
          if (!signal.aborted)
            setCover(
              (folder.facet && [...items].reverse().find((m) => m.background || m.poster)) ||
                items.find((m) => m.background) ||
                items.find((m) => m.poster),
            )
        })
        .catch(() => {})
    })
    observer.observe(ref.current)
    return () => {
      observer.disconnect()
      controller.abort()
    }
  }, [target, example.genre, folder.facet])
  const art = example.items?.find((m) => m.background || m.poster) ?? cover
  return (
    <span ref={ref} className="lumio-art">
      <MediaImage
        src={folder.image ?? art?.background}
        fallback={art?.poster ?? '/brand/orbit.webp'}
      />
    </span>
  )
}

function Tiles({
  folders,
  open,
  rail = false,
  session,
  matches,
}: {
  folders: Folder[]
  open: Browse['open']
  rail?: boolean
  session?: Session
  matches?: Matches
}) {
  const card = (f: Folder) => (
    <button
      type="button"
      className={'lumio-tile' + (f.portrait ? ' portrait' : '')}
      key={JSON.stringify([f.family, f.id, f.label, f.genre, !!f.children, !!f.facet])}
      onClick={() => open(f)}
    >
      {session && f.id ? <Cover session={session} id={f.id} /> : <CatalogArt folder={f} />}
      <strong>{f.label}</strong>
    </button>
  )
  if (rail) return <div className="poster-rail lumio-rail">{folders.map(card)}</div>
  const items = matches ? folders.filter((f) => matches(f.label)) : folders
  return items.length || !folders.length ? (
    <ProgressiveList items={items} className="lumio-grid" renderItem={card} />
  ) : (
    <p>{t('Aucun résultat')}</p>
  )
}

function Themes({
  folder,
  open,
  matches,
}: {
  folder: Folder
  open: Browse['open']
  matches: Matches
}) {
  const [state, set] = useState<{
    items: Meta[]
    loading: boolean
    failed: boolean
    more: boolean
  }>({ items: [], loading: true, failed: false, more: false })
  const next = useRef(() => {})
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const pager = createCatalogPager(folder.targets ?? [], '', (addon, type, id, extra) =>
      catalog(addon, type, id, extra, true, signal, 'search'),
    )
    let busy = false
    next.current = async () => {
      if (busy || signal.aborted) return
      busy = true
      set((s) => ({ ...s, loading: true }))
      // Bounded work even for a profile with hundreds of catalogues.
      const page = await pager.load((items) => {
        if (!signal.aborted) set((s) => ({ ...s, items }))
      })
      busy = false
      if (!signal.aborted)
        set({ items: page.items, loading: false, more: page.hasMore, failed: page.failed })
    }
    next.current()
    return () => controller.abort()
  }, [folder])
  const folders = useMemo(() => lumioThemes(state.items), [state.items])
  return (
    <>
      <p className="muted">{t('Thèmes issus des titres chargés depuis Lumio.')}</p>
      <Tiles folders={folders} open={open} matches={matches} />
      {!state.loading && !folders.length && !state.more && <p>{t('Aucun résultat')}</p>}
      {(state.loading || state.more) && (
        <button className="secondary" disabled={state.loading} onClick={() => next.current()}>
          {state.loading ? t('Chargement…') : state.failed ? t('Réessayer') : t('Charger plus')}
        </button>
      )}
    </>
  )
}

// Protected art stays in this view. Neither image URLs nor tokens become Meta fields.
function Cover({ session, id }: { session: Session; id: string }) {
  const el = useRef<HTMLSpanElement>(null)
  const [src, set] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      void addonQueue
        .schedule(
          new URL(session.server).hostname,
          'catalog',
          () => request<string>('lumioImage', { ...session, id }),
          controller.signal,
        )
        .then(set)
        .catch(() => {})
    })
    observer.observe(el.current!)
    return () => {
      controller.abort()
      observer.disconnect()
    }
  }, [session, id])
  return (
    <span className="lumio-art" ref={el}>
      <MediaImage src={src} fallback="/brand/orbit.webp" />
    </span>
  )
}

function RemoteFolder({
  session,
  folder,
  open,
  details,
  matches,
}: { session: Session; folder: Folder; matches: Matches } & Pick<Browse, 'open' | 'details'>) {
  const [page, setPage] = useState<Page>({ rows: [], next: undefined })
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(true)
  const [attempt, retry] = useState(0)
  const [start, offset] = useState(0)
  const [opening, select] = useState('')
  const [unavailable, missing] = useState(false)
  const live = useRef(false)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  useEffect(() => {
    let active = true
    setBusy(true)
    setError(false)
    void request('lumioItems', { ...session, id: folder.id, start })
      .then((data) => {
        if (!active) return
        const result = lumioPage(data, start)
        setPage((prev) => {
          const combined = new Map((start ? prev.rows : []).map((r) => [r.id, r]))
          for (const row of result.rows) combined.set(row.id, row)
          return {
            rows: [...combined.values()],
            next: start && combined.size === prev.rows.length ? undefined : result.next,
          }
        })
      })
      .catch(() => {
        if (active) setError(true)
      })
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false
    }
  }, [start, folder, session, attempt])
  async function choose(row: Page['rows'][number]) {
    if (row.folder) return open({ label: row.label, id: row.id })
    if (row.meta) return details(row.meta)
    if (opening) return
    select(row.id)
    missing(false)
    try {
      const meta = lumioMember(await request('lumioDetail', { ...session, id: row.id }))?.meta
      if (!live.current) return
      if (meta) details(meta)
      else missing(true)
    } catch {
      if (live.current) missing(true)
    } finally {
      if (live.current) select('')
    }
  }
  return (
    <>
      <QueueButton items={page.rows.flatMap(row=>row.meta&&matches(row.label)?[row.meta]:[])}/>
      {unavailable && <p role="status">{t('Ce titre ne fournit pas d’identifiant compatible.')}</p>}
      <div className="lumio-grid">
        {page.rows
          .filter((row) => matches(row.label))
          .map((row) => (
            <button
              key={row.id}
              type="button"
              className="lumio-tile"
              onClick={() => void choose(row)}
            >
              {row.image ? (
                <Cover session={session} id={row.id} />
              ) : (
                <span className="lumio-art">
                  <MediaImage src="/brand/orbit.webp" />
                </span>
              )}
              <strong>
                {opening === row.id && <LoaderCircle className="spin" />}
                {row.label}
              </strong>
            </button>
          ))}
      </div>
      {!busy && !page.rows.some((row) => matches(row.label)) && !error && !page.next && (
        <p>{t('Aucun résultat')}</p>
      )}
      {busy ? (
        <p role="status">{t('Chargement…')}</p>
      ) : error ? (
        <button className="secondary" onClick={() => retry((n) => n + 1)}>
          {t('Réessayer')}
        </button>
      ) : (
        page.next !== undefined && (
          <button className="secondary" onClick={() => offset(page.next!)}>
            {t('Charger plus')}
          </button>
        )
      )}
    </>
  )
}

function Connection({
  session,
  save,
}: {
  session?: Session
  save: (s?: Session) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const alive = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  return (
    <form
      className="lumio-login"
      autoComplete="off"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        const form = new FormData(e.currentTarget)
        setBusy(true)
        setFailed(false)
        try {
          if (session) await save()
          else {
            const server = String(form.get('server')).trim()
            const device = crypto.randomUUID()
            const result = await request<{ user: string; token: string }>('lumioLogin', {
              device,
              server,
              password: form.get('password'),
            })
            if (!alive.current) return
            if (
              !result ||
              !result.user ||
              !result.token ||
              typeof result.user !== 'string' ||
              typeof result.token !== 'string'
            )
              throw Error()
            await save({ server, device, user: result.user, token: result.token })
          }
        } catch {
          if (alive.current) setFailed(true)
        } finally {
          if (alive.current) setBusy(false)
        }
      }}
    >
      {session ? (
        <p>{t('Retirer les collections privées de cet appareil ?')}</p>
      ) : (
        <>
          <p>
            {t(
              'Pour retrouver vos dossiers privés, copiez les informations de Lumio → Installation → Jellyfin. Aucun compte Jellyfin à créer.',
            )}
          </p>
          <label>
            {t('Adresse du serveur Lumio')}
            <input
              required
              type="url"
              pattern="https://.+"
              name="server"
              autoCapitalize="off"
              placeholder="https://…"
            />
          </label>
          <label>
            {t('Mot de passe Lumio')}
            <input required type="password" maxLength={1024} autoComplete="off" name="password" />
          </label>
        </>
      )}
      {failed && <p role="alert">{t('Connexion impossible. Vérifiez les informations Lumio.')}</p>}
      <button className="primary" disabled={busy}>
        {session ? <Unlink /> : <Link2 />}
        {busy ? t('Chargement…') : session ? t('Déconnecter') : t('Connecter')}
      </button>
    </form>
  )
}

function LumioShelf({
  addon,
  scope,
  title,
  active,
  browse,
  allowPrivate,
}: {
  addon: Addon
  scope: string
  title: string
  active: boolean
  allowPrivate: boolean
  browse: (folder: Folder, session?: Session) => void
}) {
  const [setup, configure] = useState(false)
  const [session, setSession] = useState<Session>()
  const [roots, setRoots] = useState<Folder[]>([])
  const [error, failed] = useState(false)
  const [attempt, retry] = useState(0)
  const publicRows = usePublicRead(library, allowPrivate && publicLumio(addon) ? {} : undefined)
  const folders = useMemo(() => lumioFolders(addon), [addon])
  const open = (folder: Folder) => browse(folder, folder.id ? session : undefined)
  useEffect(() => {
    if (!allowPrivate) return
    let live = true
    void loadLocal<Session>('lumioSessions', scope)
      .then((value) => {
        if (live) setSession(value)
      })
      .catch(() => {
        if (live) failed(true)
      })
    return () => {
      live = false
    }
  }, [scope, allowPrivate])
  useEffect(() => {
    setRoots([])
    failed(false)
    if (!allowPrivate || !session) return
    let live = true
    void request('lumioViews', session)
      .then((data) => {
        if (!live) return
        const roots = lumioPage(data, 0).rows.filter((r) => r.folder)
        setRoots(roots.map((r) => ({ label: r.label, id: r.id })))
        if (!roots.length) failed(true)
      })
      .catch(() => {
        if (live) failed(true)
      })
    return () => {
      live = false
    }
  }, [session, allowPrivate, attempt])
  return (
    <section className="shelf lumio">
      <div className="section-head">
        <h2>{title}</h2>
        {allowPrivate && (
          <button onClick={() => configure(true)}>
            {session ? <Unlink size={16} /> : <Link2 size={16} />}
            {session ? t('Déconnecter') : t('Collections privées')}
          </button>
        )}
      </div>
      {error && (
        <button className="secondary" onClick={() => retry((n) => n + 1)}>
          {t('Réessayer')}
        </button>
      )}
      {publicRows.retry}
      {!folders.length && !roots.length && !publicRows.pending && !publicRows.items?.length && (
        <p className="muted">{t('Activez les catalogues dans les réglages de Lumio.')}</p>
      )}
      {!!publicRows.items?.length && <Tiles folders={publicRows.items} rail open={open} />}
      <Tiles folders={[...roots, ...folders]} rail open={open} session={session} />
      {active && setup && allowPrivate && (
        <Dialog
          className="lumio-dialog lumio-setup"
          title={t('Collections privées')}
          onClose={() => configure(false)}
        >
          <Connection
            session={session}
            save={async (value) => {
              await changeLocal('lumioSessions', scope, () => value)
              setSession(value)
              configure(false)
            }}
          />
        </Dialog>
      )}
    </section>
  )
}

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

// Each level stays mounted under the next one, like Explorer under a detail
// page, so Back restores the query, current line, loaded pages and scroll.
function LumioCollection({
  folder,
  session,
  open,
  poster,
  details,
}: Browse & {
  folder: Folder
  session?: Session
}) {
  const [query, setQuery] = useState('')
  const term = normalize(query.trim())
  const matches = useMemo(() => (name: string) => !term || normalize(name).includes(term), [term])
  const filterItem = useMemo(() => (m: Meta) => matches(m.name), [matches])
  const local = folder.items?.filter(filterItem)
  return (
    <>
      <div className="search-box lumio-search">
        <Search />
        <input
          type="text"
          inputMode="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('Rechercher')}
          aria-label={t('Rechercher') + ' · ' + folder.label}
        />
        {query && (
          <button
            className="icon"
            aria-label={t('Effacer la recherche')}
            onClick={() => setQuery('')}
          >
            <X />
          </button>
        )}
      </div>
      {folder.family ? (
        <PublicFamily folder={folder} open={open} matches={matches} />
      ) : folder.lines ? (
        <PublicTitles lines={folder.lines} poster={poster} matches={matches} />
      ) : folder.facet ? (
        <Themes open={open} matches={matches} folder={folder} />
      ) : folder.id && session ? (
        <RemoteFolder
          folder={folder}
          open={open}
          matches={matches}
          session={session}
          details={details}
        />
      ) : folder.children ? (
        <Tiles folders={folder.children} open={open} matches={matches} />
      ) : local ? (
        local.length ? (
          <><QueueButton items={local}/><ProgressiveList items={local} className="poster-grid" renderItem={poster} /></>
        ) : (
          <p>{t('Aucun résultat')}</p>
        )
      ) : folder.targets ? (
        <CatalogFeed
          targets={folder.targets}
          toolbar={items=><QueueButton items={items}/>}
          filterItem={filterItem}
          genre={folder.genre}
          renderItem={poster}
          query=""
          empty={<p>{t('Aucun résultat')}</p>}
        />
      ) : null}
    </>
  )
}

// Reuse the shelf's already resolved lazy boundary on the first navigation.
export function Lumio(
  props: Parameters<typeof LumioCollection>[0] | Parameters<typeof LumioShelf>[0],
) {
  return 'folder' in props ? <LumioCollection {...props} /> : <LumioShelf {...props} />
}
