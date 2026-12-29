import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { invoke } from '@tauri-apps/api/core'
import {
  ArrowLeft,
  ChevronRight,
  Clapperboard,
  Compass,
  FolderOpen,
  Layers,
  Link2,
  LoaderCircle,
  Unlink,
} from 'lucide-react'
import { Dialog } from './app-ui'
import { addonQueue } from './addon-queue'
import { catalog } from './addons'
import { createCatalogPager } from './catalog-pager'
import { t } from './i18n'
import { changeLocal, loadLocal } from './local-scope'
import {
  lumioFolders,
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
type Session = LumioSession
type Page = ReturnType<typeof lumioPage>

function Tiles({
  folders,
  open,
  rail = false,
  session,
}: {
  folders: Folder[]
  open: Browse['open']
  rail?: boolean
  session?: Session
}) {
  const card = (f: Folder) => {
    const Icon = f.facet ? Compass : f.children || f.id ? Layers : Clapperboard
    const cover = f.items?.find((m) => m.background || m.poster)
    const background = cover?.background || cover?.poster
    return (
      <button
        type="button"
        className="lumio-tile"
        key={JSON.stringify([f.id, f.label, f.genre, !!f.children, !!f.facet])}
        onClick={() => open(f)}
      >
        {session && f.id ? (
          <Cover session={session} id={f.id} />
        ) : (
          background && <img loading="lazy" src={background} alt="" referrerPolicy="no-referrer" />
        )}
        <Icon aria-hidden />
        <span>{f.label}</span>
        <ChevronRight size={17} aria-hidden />
      </button>
    )
  }
  return rail ? (
    <div className="poster-rail lumio-rail">{folders.map(card)}</div>
  ) : (
    <ProgressiveList items={folders} className="lumio-grid" renderItem={card} />
  )
}

function Themes({ folder, open }: { folder: Folder; open: Browse['open'] }) {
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
      catalog(addon, type, id, extra, false, signal),
    )
    let busy = false
    next.current = async () => {
      if (busy || signal.aborted) return
      busy = true
      set((s) => ({ ...s, loading: true }))
      // Bounded work even for a profile with hundreds of catalogues.
      let page = await pager.load()
      if (!signal.aborted && page.hasMore && !page.failed) page = await pager.load()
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
      <Tiles folders={folders} open={open} />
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
      {src && <img alt="" src={src} />}
    </span>
  )
}

function RemoteFolder({
  session,
  folder,
  open,
  details,
}: { session: Session; folder: Folder } & Pick<Browse, 'open' | 'details'>) {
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
      {unavailable && <p role="status">{t('Ce titre ne fournit pas d’identifiant compatible.')}</p>}
      <div className="lumio-grid">
        {page.rows.map((row) => (
          <button
            key={row.id}
            type="button"
            className="lumio-tile"
            onClick={() => void choose(row)}
          >
            {row.image && <Cover session={session} id={row.id} />}
            {opening === row.id ? (
              <LoaderCircle className="spin" />
            ) : row.folder ? (
              <FolderOpen />
            ) : (
              <Clapperboard />
            )}
            <span>{row.label}</span>
            <ChevronRight size={17} />
          </button>
        ))}
      </div>
      {!busy && !page.rows.length && !error && !page.next && <p>{t('Aucun résultat')}</p>}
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

export function LumioShelf({
  addon,
  scope,
  title,
  active,
  poster,
  details,
  allowPrivate,
}: {
  addon: Addon
  scope: string
  title: string
  active: boolean
  allowPrivate: boolean
} & Pick<Browse, 'poster' | 'details'>) {
  const [stack, setStack] = useState<Folder[]>([])
  const [setup, configure] = useState(false)
  const [session, setSession] = useState<Session>()
  const [roots, setRoots] = useState<Folder[]>([])
  const [error, failed] = useState(false)
  const [attempt, retry] = useState(0)
  const current = stack.at(-1)
  const folders = useMemo(() => lumioFolders(addon), [addon])
  const open = (f: Folder) =>
    setStack((prev) =>
      prev.length >= 16 || (f.id && prev.some((parent) => parent.id === f.id))
        ? prev
        : [...prev, f],
    )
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
  const up = () => setStack((s) => s.slice(0, -1))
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
      {!folders.length && !roots.length && (
        <p className="muted">{t('Activez les catalogues dans les réglages de Lumio.')}</p>
      )}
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
      {active && current && (
        <Dialog key={stack.length} className="lumio-dialog" title={current.label} onClose={up}>
          {stack.length > 1 && (
            <button className="lumio-up" onClick={up}>
              <ArrowLeft size={17} />
              {stack.at(-2)?.label}
            </button>
          )}
          <div>
            {current.facet ? (
              <Themes open={open} folder={current} />
            ) : current.id && session && allowPrivate ? (
              <RemoteFolder folder={current} open={open} session={session} details={details} />
            ) : current.children ? (
              <Tiles folders={current.children} open={open} />
            ) : current.items ? (
              <ProgressiveList items={current.items} className="poster-grid" renderItem={poster} />
            ) : current.targets ? (
              <CatalogFeed
                targets={current.targets}
                genre={current.genre}
                renderItem={poster}
                query=""
                empty={<p>{t('Aucun résultat')}</p>}
              />
            ) : null}
          </div>
        </Dialog>
      )}
    </section>
  )
}
