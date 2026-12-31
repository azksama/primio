import { useEffect, useMemo, useRef, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Settings } from './types'
import { Ellipsis, TvMinimalPlay } from 'lucide-react'
import { Bell, Play, Star, Plus, Search, X, Trash2, Upload, CalendarDays } from './icons'
import { DialogShell } from './dialog-shell'
import { changeLocal, loadLocal } from './local-scope'
import { playerOptions } from './downloads'
import {
  currentGuide,
  emptyGuide,
  parseEpg,
  parsePlaylist,
  reminderId,
  type LiveData,
  type Channel,
  type Programme,
} from './live-guide'
import { t } from './i18n'
const time = (x: number) =>
  new Date(x).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const hours = (p: Programme) => time(p.start) + ' – ' + time(p.end)
export function LiveReminders({ scope, notify }: { scope: string; notify: (s: string) => void }) {
  const ref = useRef(notify)
  ref.current = notify
  useEffect(() => {
    let timer: number | undefined,
      revision = 0
    async function check() {
      const seq = ++revision
      clearTimeout(timer)
      const data = await loadLocal<LiveData>('liveChannels', scope)
      if (seq !== revision || !data?.reminders.length) return
      const now = Date.now(),
        reminders = data.programmes.filter((p) => data.reminders.includes(reminderId(p)))
      const due = reminders.filter((p) => p.start <= now + 120000)
      if (due.length) {
        const labels = due
          .filter((p) => p.end > now)
          .map(
            (p) =>
              data.channels.find((c) => c.id === p.channel)?.name +
              ' · ' +
              p.name +
              ' · ' +
              time(p.start),
          )
        if (labels.length) ref.current(labels.join(' / '))
        const ids = new Set(due.map(reminderId))
        await changeLocal<LiveData>(
          'liveChannels',
          scope,
          (d) => d && { ...d, reminders: d.reminders.filter((x) => !ids.has(x)) },
        )
        if (seq !== revision) return
        window.dispatchEvent(new Event('live-reminded'))
      }
      const next = reminders.find((p) => p.start > now + 120000)
      if (next) timer = window.setTimeout(schedule, next.start - now - 120000)
    }
    const schedule = () => void check().catch(() => {})
    schedule()
    window.addEventListener('live-updated', schedule)
    window.addEventListener('focus', schedule)
    return () => {
      revision++
      clearTimeout(timer)
      window.removeEventListener('live-updated', schedule)
      window.removeEventListener('focus', schedule)
    }
  }, [scope])
  return null
}
export function LiveTv({
  scope,
  settings,
  header,
}: {
  scope: string
  settings: Settings
  header: (more: import('react').ReactNode) => import('react').ReactNode
}) {
  const [menu, manage] = useState(false)
  const [data, set] = useState<LiveData>(emptyGuide),
    [busy, wait] = useState(true),
    [message, tell] = useState('')
  const m3u = useRef<HTMLInputElement>(null),
    epg = useRef<HTMLInputElement>(null)
  const [filter, select] = useState('all'),
    [query, search] = useState(''),
    [now, tick] = useState(Date.now)
  const [detail, view] = useState<Channel>(),
    [limit, more] = useState(80),
    [confirm, ask] = useState<Channel[]>()
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    function load() {
      void loadLocal<LiveData>('liveChannels', scope)
        .then((r) => {
          if (active.current) set(r ?? emptyGuide())
        })
        .catch(() => tell('Impossible de lire la liste locale.'))
        .finally(() => wait(false))
    }
    load()
    window.addEventListener('live-reminded', load)
    const timer = setInterval(() => tick(Date.now()), 20000)
    return () => {
      active.current = false
      clearInterval(timer)
      window.removeEventListener('live-reminded', load)
    }
  }, [scope])
  const guide = useMemo(() => currentGuide(data.programmes, now), [data.programmes, now])
  const groups = [...new Set(data.channels.map((c) => c.group).filter(Boolean))]
  const filtered = data.channels.filter(
    (c) =>
      (filter === 'all' ||
        (filter === 'fav' && data.favorites.includes(c.id)) ||
        filter === 'g:' + c.group) &&
      (c.name + ' ' + (guide.get(c.id)?.current?.name ?? ''))
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase().trim()),
  )
  async function save(next: LiveData) {
    wait(true)
    tell('')
    try {
      if (new TextEncoder().encode(JSON.stringify(next)).length > 1900000) throw Error()
      await changeLocal<LiveData>('liveChannels', scope, () =>
        next.channels.length ? next : undefined,
      )
      set(next)
      tick(Date.now())
      window.dispatchEvent(new Event('live-updated'))
      return true
    } catch {
      tell('Enregistrement impossible. Essayez une liste ou un guide plus petit.')
      return false
    } finally {
      wait(false)
    }
  }
  async function replace(channels: Channel[]) {
    const keep = new Set(channels.map((c) => c.id))
    if (
      await save({
        ...emptyGuide(),
        channels,
        favorites: data.favorites.filter((id) => keep.has(id)),
      })
    ) {
      select('all')
      search('')
      ask(undefined)
      more(80)
    }
  }
  async function loadFile(f: File, xml = false) {
    manage(false)
    wait(true)
    tell('')
    try {
      if (f.size > (xml ? 16000000 : 4000000)) throw Error()
      const raw = await f.text()
      if (!active.current) return
      if (xml) {
        const programmes = parseEpg(raw, data.channels)
        const keys = new Set(programmes.map(reminderId))
        if (
          await save({
            ...data,
            programmes,
            reminders: data.reminders.filter((id) => keys.has(id)),
          })
        )
          tell('')
      } else {
        const channels = parsePlaylist(raw)
        if (data.channels.length) ask(channels)
        else await replace(channels)
      }
    } catch {
      tell(
        xml
          ? 'Guide XMLTV invalide, trop volumineux ou sans programme correspondant.'
          : 'Liste M3U invalide ou trop volumineuse. Vérifiez les adresses HTTP ou HTTPS des chaînes.',
      )
    } finally {
      wait(false)
    }
  }
  async function play(c: Channel) {
    if (busy) return
    wait(true)
    tell('')
    tick(Date.now())
    try {
      if (!isTauri()) throw Error()
      const options = await playerOptions(settings),
        mediaSession = crypto.randomUUID()
      if (!active.current || !mediaSession) return
      await invoke('play_media', {
        ...options,
        position: 0,
        url: c.url,
        title: c.name,
        external: false,
        headers: {},
        subtitles: [],
        skipSegments: [],
        playerExtra: JSON.stringify({
          ...options,
          mediaSession,
          displayTitle: c.name,
          autoNextEpisode: false,
          playbackSpeed: 1,
        }),
        playbackSpeed: 1,
        progressContext: JSON.stringify({
          guest: true,
          profileId: 'live',
          accountId: 'guest',
          sessionId: mediaSession,
          meta: { id: c.id, type: 'tv', name: c.name },
          videoId: c.id,
        }),
      })
      view(undefined)
    } catch {
      tell('Cette chaîne est indisponible sur cet appareil.')
    } finally {
      wait(false)
    }
  }
  const toggle = (items: string[], id: string) =>
    items.includes(id) ? items.filter((x) => x !== id) : [...items, id]
  const close = () => view(undefined)
  const titleBar = (title: string, exit: () => void) => (
    <header className="media-dialog-head">
      <h2>{title}</h2>
      <button className="icon" aria-label={t('Fermer')} onClick={exit}>
        <X />
      </button>
    </header>
  )
  return (
    <>
      {header(
        data.channels.length ? (
          <button
            className="icon glass live-manage"
            onClick={() => manage(true)}
            aria-label={t('Gérer le direct')}
          >
            <Ellipsis />
          </button>
        ) : null,
      )}
      <section className="page-content live-tv">
        <input
          type="file"
          hidden
          ref={m3u}
          accept=".m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void loadFile(f)
          }}
        />
        <input
          type="file"
          hidden
          ref={epg}
          accept=".xml,application/xml,text/xml"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void loadFile(f, true)
          }}
        />
        {message && !detail && !confirm && <p role="status">{t(message)}</p>}
        {menu && (
          <DialogShell
            className="live-menu"
            title={t('Gérer le direct')}
            onClose={() => manage(false)}
          >
            {titleBar(t('Gérer le direct'), () => manage(false))}
            <button disabled={busy} onClick={() => epg.current?.click()}>
              <CalendarDays />
              {t('Importer un guide XMLTV')}
            </button>
            <button disabled={busy} onClick={() => m3u.current?.click()}>
              <Upload />
              {t('Remplacer la liste M3U')}
            </button>
            <button
              disabled={busy}
              onClick={() => {
                manage(false)
                ask([])
              }}
            >
              <Trash2 />
              {t('Retirer la liste')}
            </button>
          </DialogShell>
        )}
        {!data.channels.length ? (
          <div className="live-empty">
            {busy ? (
              <p role="status">{t('Chargement…')}</p>
            ) : (
              <>
                <TvMinimalPlay size={56} strokeWidth={1.4} />
                <h2>{t('Vos chaînes en direct')}</h2>
                <p>{t('Ajoutez un fichier M3U autorisé. Il restera sur cet appareil.')}</p>
                <button className="primary" onClick={() => m3u.current?.click()}>
                  <Plus size={18} />
                  {t('Importer une liste')}
                </button>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="live-filters">
              <div className="chips">
                {[
                  ['all', t('Toutes')],
                  ['fav', t('Favoris')],
                  ...groups.map((g) => ['g:' + g, g]),
                ].map(([key, label]) => (
                  <button
                    key={key}
                    className={filter === key ? 'selected' : ''}
                    aria-pressed={filter === key}
                    onClick={() => {
                      select(key)
                      more(80)
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label className="live-search">
                <Search size={18} />
                <input
                  type="search"
                  aria-label={t('Chercher une chaîne')}
                  placeholder={t('Chercher une chaîne')}
                  value={query}
                  onChange={(e) => {
                    search(e.target.value)
                    more(80)
                  }}
                />
              </label>
            </div>
            <div className="live-column-labels">
              <span>{t('Chaînes')}</span>
              <span>{t('En ce moment')}</span>
              <span>{t('Ensuite')}</span>
            </div>
            {filtered.slice(0, limit).map((c) => {
              const { current, next } = guide.get(c.id) ?? {},
                favorite = data.favorites.includes(c.id)
              return (
                <article className="live-row" key={c.id}>
                  <div className="live-title">
                    <button
                      className="live-star"
                      aria-pressed={favorite}
                      disabled={busy}
                      aria-label={t('Favoris') + ' · ' + c.name}
                      onClick={() =>
                        void save({ ...data, favorites: toggle(data.favorites, c.id) })
                      }
                    >
                      <Star size={19} />
                    </button>
                    <strong>{c.name}</strong>
                  </div>
                  <button
                    className="live-channel"
                    aria-label={t('Regarder en direct') + ' · ' + c.name}
                    disabled={busy}
                    onClick={() => void play(c)}
                  >
                    <Play size={18} />
                  </button>
                  {current && <small className="live-hours">{hours(current)}</small>}
                  <button
                    className="live-now"
                    onClick={() => (current || next ? view(c) : void play(c))}
                  >
                    {current ? (
                      <>
                        <strong>{current.name}</strong>
                        <progress max={current.end - current.start} value={now - current.start} />
                      </>
                    ) : (
                      t('Regarder en direct')
                    )}
                  </button>
                  {next ? (
                    <button className="live-next" onClick={() => view(c)}>
                      <small>{time(next.start)}</small>
                      <span>{next.name}</span>
                    </button>
                  ) : (
                    <span className="live-next muted">{t('Programme indisponible')}</span>
                  )}
                </article>
              )
            })}
            {!filtered.length && (
              <p>
                {t(
                  filter === 'fav' && !query
                    ? 'Touchez l’étoile d’une chaîne pour l’ajouter aux favoris.'
                    : 'Aucun résultat',
                )}
              </p>
            )}
            {filtered.length > limit && (
              <button className="secondary" onClick={() => more(limit + 80)}>
                {t('Afficher plus')}
              </button>
            )}
          </>
        )}
        {detail && (
          <DialogShell className="live-detail" title={detail.name} onClose={close}>
            {titleBar(detail.name, close)}
            <button className="primary" disabled={busy} onClick={() => void play(detail)}>
              <Play size={18} />
              {t('Regarder en direct')}
            </button>
            {message && <p role="status">{t(message)}</p>}
            {data.programmes
              .filter((p) => p.channel === detail.id && p.end > now)
              .map((p) => {
                const id = reminderId(p),
                  on = data.reminders.includes(id)
                return (
                  <div key={id}>
                    <span>
                      <small>
                        {new Date(p.start).toDateString() === new Date(now).toDateString()
                          ? ''
                          : new Date(p.start).toLocaleDateString() + ' · '}
                        {hours(p)}
                      </small>
                      {p.name}
                    </span>
                    {p.start > now && (
                      <button
                        disabled={busy}
                        className="icon"
                        aria-pressed={on}
                        aria-label={t(on ? 'Annuler le rappel' : 'Me rappeler') + ' · ' + p.name}
                        onClick={() =>
                          void save({ ...data, reminders: toggle(data.reminders, id) })
                        }
                      >
                        <Bell size={20} />
                      </button>
                    )}
                  </div>
                )
              })}
            <p className="muted">
              {t('Rappel deux minutes avant le début si Primio est ouvert sur ce profil.')}
            </p>
          </DialogShell>
        )}
        {confirm && (
          <DialogShell
            className="live-confirm"
            title={t('Gérer le direct')}
            onClose={() => ask(undefined)}
          >
            {titleBar(t(confirm.length ? 'Remplacer la liste ?' : 'Retirer la liste ?'), () =>
              ask(undefined),
            )}
            <p>{t('Le guide et les rappels de cette liste seront supprimés sur cet appareil.')}</p>
            {message && <p role="alert">{t(message)}</p>}
            <button disabled={busy} className="primary" onClick={() => void replace(confirm)}>
              {t(confirm.length ? 'Remplacer' : 'Retirer')}
            </button>
          </DialogShell>
        )}
      </section>
    </>
  )
}
