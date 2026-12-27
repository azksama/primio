import { useState, useRef, useEffect, useMemo } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { Bookmark, LogOut, ChevronLeft, Play, Search } from 'lucide-react'
import { DialogShell } from './dialog-shell'
import { MediaImage } from './media-image'
import { metadata, streams, subtitles, playbackUrl } from './addons'
import { playbackMeta, playbackTitle } from './episodes'
import { discoveryPool } from './discovery'
import { lookup, searchIndex } from './search-index'
import { collectionKey } from './library-key'
import { t } from './i18n'
import { defaults } from './preferences'
import { playerOptions } from './downloads'
import type { NativeProgress } from './progress'
import type { Addon, Meta, Stream } from './types'

// Guest data lives solely in this mounted tree. No account token, personal
// catalogue, synced profile, downloads or administrator UI is accessible.
export function GuestSession({
  addons,
  language,
  close,
}: {
  addons: Addon[]
  language: string
  close: () => void
}) {
  const [id] = useState(() => 'primio-guest-' + crypto.randomUUID())
  const [query, search] = useState(''),
    [pool, show] = useState<Meta[]>([]),
    [busy, loading] = useState(true)
  const [list, save] = useState<Meta[]>([]),
    [only, filter] = useState(false)
  const [title, select] = useState<Meta>(),
    [episode, choose] = useState<string>()
  const [sources, display] = useState<Stream[]>([]),
    [message, notify] = useState(''),
    [playing, setPlaying] = useState(false)
  const sequence = useRef(0),
    progress = useRef(new Map<string, number>())
  useEffect(() => {
    const request = new AbortController()
    loading(true)
    const timer = setTimeout(
      () => {
        void discoveryPool(
          addons,
          query.trim(),
          [],
          undefined,
          'all',
          false,
          (items) => {
            if (!request.signal.aborted) show(items)
          },
          undefined,
          request.signal,
        )
          .then((items) => {
            if (!request.signal.aborted) show(items)
          })
          .catch(() => {})
          .finally(() => {
            if (!request.signal.aborted) loading(false)
          })
      },
      query ? 180 : 0,
    )
    return () => {
      clearTimeout(timer)
      request.abort()
    }
  }, [addons, query])
  useEffect(() => {
    const off = isTauri()
      ? listen<NativeProgress>('player-progress', ({ payload: e }) => {
          if (e.context?.profileId !== id) return
          if (e.duration > 0)
            progress.current.set(e.context.videoId, e.position / e.duration > 0.92 ? 0 : e.position)
          if (e.closed) setPlaying(false)
        })
      : undefined
    return () => {
      sequence.current++
      void off?.then((fn) => fn())
    }
  }, [id])
  const cards = useMemo(() => {
    const index = searchIndex(only ? list : [...list, ...pool])
    return query ? lookup(index, query).map((r) => r.m) : index
  }, [pool, list, only, query])
  function back() {
    if (playing) return
    sequence.current++
    notify('')
    if (episode) {
      choose(undefined)
      display([])
    } else if (title) select(undefined)
    else close()
  }
  async function open(m: Meta) {
    const seq = ++sequence.current
    select(m)
    notify(t('Chargement…'))
    try {
      const meta = await metadata(addons, m)
      if (seq !== sequence.current) return
      select(meta)
      notify('')
      if (!meta.videos?.length && meta.type === 'movie') void load(meta, meta.id)
    } catch {
      if (seq === sequence.current) notify(t('Fiche indisponible'))
    }
  }
  async function load(m: Meta, videoId: string) {
    const seq = ++sequence.current
    choose(videoId)
    notify(t('Chargement…'))
    display([])
    const result = await streams(addons, m.type, videoId)
    if (seq !== sequence.current) return
    const playable = result.items.filter((s) => s.url && /^https?:\/\//i.test(s.url))
    display(playable)
    notify(playable.length ? '' : t('Aucune source disponible'))
  }
  async function play(m: Meta, videoId: string, stream: Stream) {
    const seq = ++sequence.current
    if (playing) return
    setPlaying(true)
    notify('')
    try {
      const options = await playerOptions({ ...defaults, uiLanguage: language })
      const subs = await subtitles(addons, m.type, videoId).catch(() => [])
      if (seq !== sequence.current) return
      const mediaSession = crypto.randomUUID()
      await invoke('play_media', {
        ...options,
        url: playbackUrl(stream),
        title: playbackTitle(m, videoId),
        external: false,
        position: progress.current.get(videoId) ?? 0,
        subtitles: subs,
        headers: stream.behaviorHints?.proxyHeaders?.request ?? {},
        playerExtra: JSON.stringify({
          ...options,
          mediaSession,
          autoNextEpisode: false,
          displayTitle: m.name,
        }),
        progressContext: JSON.stringify({
          guest: true,
          profileId: id,
          accountId: 'guest',
          sessionId: mediaSession,
          videoId,
          meta: playbackMeta(m, videoId),
        }),
        skipSegments: [],
      })
    } catch {
      setPlaying(false)
      notify(t('Lecture impossible'))
    }
  }
  const inList = title && list.some((m) => collectionKey(m) === collectionKey(title))
  return (
    <DialogShell title={t('Invité')} onClose={back} className="guest-cinema">
      <div className="guest-head">
        <h2>{t('Invité')}</h2>
        <button className="secondary" disabled={playing} onClick={back}>
          {title ? <ChevronLeft /> : <LogOut />}
          {t(title ? 'Retour' : 'Terminer la session')}
        </button>
      </div>
      {!title ? (
        <>
          <p className="muted">
            {t('Votre liste et votre progression seront effacées en quittant.')}
          </p>
          <div className="guest-head">
            <label className="search-box">
              <Search />
              <input
                placeholder={t('Rechercher')}
                autoComplete="off"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <button className="secondary" aria-pressed={only} onClick={() => filter(!only)}>
              <Bookmark />
              {t('Ma liste')}
            </button>
          </div>
          {busy && !cards.length ? (
            <p role="status">{t('Chargement…')}</p>
          ) : (
            <div className="guest-cards">
              {cards.slice(0, 60).map((m) => (
                <button key={collectionKey(m)} onClick={() => void open(m)}>
                  <MediaImage src={m.poster} poster />
                  <strong>{m.name}</strong>
                </button>
              ))}
            </div>
          )}
          {!busy && !cards.length && <p>{t('Aucun résultat')}</p>}
        </>
      ) : (
        <>
          <h2>{title.name}</h2>
          <p>{title.description}</p>
          <button
            className="secondary"
            onClick={() =>
              save(
                inList
                  ? list.filter((m) => collectionKey(m) !== collectionKey(title))
                  : [title, ...list],
              )
            }
          >
            <Bookmark />
            {t(inList ? 'Retirer de ma liste' : 'Ajouter à ma liste')}
          </button>
          {message && <p role="status">{message}</p>}
          {!episode &&
            title.videos?.map((v) => (
              <button className="family-control" key={v.id} onClick={() => void load(title, v.id)}>
                <Play size={18} />
                {v.season && 'S' + v.season} E{v.episode} · {v.title}
              </button>
            ))}
          {!episode && title.type === 'movie' && (
            <button className="primary" onClick={() => void load(title, title.id)}>
              {t('Choisir une source')}
            </button>
          )}
          {episode &&
            sources.map((s, i) => (
              <button
                className="family-control"
                key={i}
                disabled={playing}
                onClick={() => void play(title, episode, s)}
              >
                <Play size={18} />
                {s.name || s.addonName} · {s.title?.slice(0, 110)}
              </button>
            ))}
        </>
      )}
    </DialogShell>
  )
}
