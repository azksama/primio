import { ratedTitles, type PersonalRating } from './profile-media'
import { ChatPicks } from './chatgpt'
import { groupAnimeCards } from './anime-seasons'
import { t } from './i18n'
import { ThumbsDown } from './icons'
import { useEffect, useState, type ReactNode } from 'react'
import { collectionKey } from './library-key'
import { metadata } from './addons'
import { isAnimation, isAnime, isJapaneseAnimation, isRelatedAnime, needsAnimeMetadata, matchesCategory } from './preferences'
import { Deferred } from './progressive'
import { affinity, discoveryPool, enrichDiscovery } from './discovery'
import type { Addon, Meta, Progress, UserState } from './types'
type Props = {
  ratings?: PersonalRating[]
  heading?: string
  chatScope?: string
  configureChat?: () => void
  category: string
  addons: Addon[]
  library: UserState['library']
  progress: Progress[]
  dismissed: string[]
  onDismiss: (m: Meta) => void
  renderItem: (m: Meta) => ReactNode
  onExplore: () => void
}
export function Recommendations(props: Props) {
  return (
    <Deferred>
      <RecommendationShelf {...props} />
    </Deferred>
  )
}
function RecommendationShelf({
  chatScope, configureChat, category, ratings, heading,
  addons,
  library,
  progress,
  dismissed,
  onDismiss,
  renderItem,
  onExplore,
}: Props) {
  const [items, setItems] = useState<Meta[]>([]),
    [seeds, setSeeds] = useState<Meta[]>([]),
    [busy, setBusy] = useState(true),
    [mood, setMood] = useState('similar'),
    [watched, setWatched] = useState(false)
  const historyKey = JSON.stringify(progress.map((p) => [p.id, p.type, p.position > 0, p.watched]))
  const libraryKey = JSON.stringify(library.map(m => [m.type, m.id, m.name, m.category]))
  const addonKey = JSON.stringify(addons.map(a => [a.url, a.enabled, a.manifest.version]))
  useEffect(() => {
    let active = true
    setBusy(true)
    void (async () => {
      const history = [
        ...new Map(
          progress
            .filter((p) => (p.position > 0 || p.watched) && matchesCategory(p, category))
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .map((p) => [p.id, p]),
        ).values(),
      ].slice(0, 4)
      const ratingsByTitle=ratedTitles(ratings)
      const favorites=ratingsByTitle.filter(r=>r.score>=7 && matchesCategory(r.meta,category)).map(r=>r.meta)
      const low=new Set(ratingsByTitle.filter(r=>r.score<5).map(r=>collectionKey(r.meta)))
      const usual = history.length
        ? history
        : library.filter((m) => matchesCategory(m, category)).slice(0, 4)
      const selected = [...new Map([...favorites,...usual].filter(m=>!low.has(collectionKey(m))).map(m=>[collectionKey(m),m])).values()].slice(0,4)
      const display = (pool: Meta[]) => {
        if (!active) return
        const seen = new Set([...selected, ...library, ...ratingsByTitle.map(r=>r.meta)].map(m => m.type + ':' + m.id))
        setItems(pool.filter(m => {
          const key = m.type + ':' + m.id
          if (!(category === 'anime' ? isJapaneseAnimation(m) : matchesCategory(m, category)) || seen.has(key)) return false
          seen.add(key)
          return true
        }))
      }
      setSeeds(selected)
      setWatched(history.length > 0)
      const seedDetails = Promise.all(selected.map(m => metadata(addons, m).catch(() => m)))
        .then(full => { if (active) setSeeds(full) })
      const candidates = await discoveryPool(addons, '', [], category, 'all', true, display)
      if (!active) return
      display(candidates)
      const pending = category === 'anime'
        ? candidates.filter(needsAnimeMetadata)
        : candidates
      const enriched = await enrichDiscovery(addons, pending, 24, () => active, category === 'anime')
      await seedDetails
      display(category === 'anime' ? [...candidates.filter(isJapaneseAnimation), ...enriched] : enriched)
    })()
      .catch(() => {})
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false
    }
  }, [category, addonKey, libraryKey, historyKey, ratings])
  const available = groupAnimeCards(items.filter(m => !dismissed.includes(m.type + ':' + m.id)))
  const sharedCast = available.some(m => m.cast?.some(actor => seeds.some(s => s.cast?.includes(actor))))
  const currentMood = mood === 'cast' && !sharedCast ? 'similar' : mood
  const ranked = available
    .map((m) => ({ meta: m, ...affinity(m, seeds, currentMood) }))
    .filter(m => currentMood !== 'cast' || m.reasons.includes('Acteurs en commun'))
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
  if (!busy && !ranked.length) return null
  return (
    <section className="shelf">
      <div className="section-head">
        <h2>
          {heading || t(
            category === 'movie'
              ? 'Films pour vous'
              : category === 'anime'
                ? 'Animes pour vous'
                : 'Séries pour vous',
          )}
        </h2>
        <button onClick={onExplore}>{t('Tout voir')}</button>
      </div>
      {!!seeds.length && (
        <p className="recommendation-hint">
          {t(ratings?.length ? 'Inspiré par' : watched ? 'Parce que vous avez regardé' : 'Parce que vous avez ajouté')}
          {' : '}
          {seeds.slice(0, 2).map((m) => m.name).join(', ')}
        </p>
      )}
      <div className="recommendation-moods" role="group" aria-label={t('Votre envie')}>
        {chatScope && configureChat && <ChatPicks scope={chatScope} seeds={seeds} options={available}
          renderItem={renderItem} configure={configureChat} />}
        {[
          ['similar', 'Même ambiance'],
          ['darker', 'Plus sombre'],
          ['funnier', 'Plus drôle'],
          ['shorter', 'Plus court'],
          ...(sharedCast ? [['cast', 'Acteurs en commun']] : []),
        ].map(([v, l]) => (
          <button key={v} aria-pressed={v === currentMood} onClick={() => setMood(v)}>
            {t(l)}
          </button>
        ))}
      </div>
      {busy && !items.length ? (
        <p role="status">{t('Recherche…')}</p>
      ) : ranked.length ? (
        <div className="poster-rail" aria-busy={busy}>
          {ranked.map(({ meta, reasons }) => (
            <div className="recommendation-item" key={meta.type + meta.id}>
              {renderItem(meta)}
              {reasons.includes('Acteurs en commun') && <small>{t('Acteurs en commun')}</small>}
              <div className="recommendation-poster-actions">
                <button className="recommendation-dismiss glass" aria-label={t('Je ne suis pas intéressé') + ' · ' + meta.name} title={t('Je ne suis pas intéressé')} onClick={() => onDismiss(meta)}>
                  <ThumbsDown size={19} />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted">{t('Aucune suggestion disponible pour le moment.')}</p>
      )}
    </section>
  )
}

export function RelatedTitles({ meta, addons, movies, poster }: {
  meta: Meta
  addons: Addon[]
  movies: Meta[]
  poster: (item: Meta) => ReactNode
}) {
  const anime = isAnime(meta)
  const [verified, setVerified] = useState<Meta[]>([])
  const limit = meta.type === 'movie' ? 12 : 2
  const key = collectionKey(meta)
  useEffect(() => {
    if (!anime) return
    let active = true
    setVerified([])
    void (async () => {
      const [tagged, series] = await Promise.all([
        discoveryPool(addons, '', movies, 'anime'),
        discoveryPool(addons, '', [], 'series'),
      ])
      const pool = [...new Map([...series, ...tagged].map(m => [collectionKey(m), m])).values()]
      if (!active) return
      const candidates = pool.filter(m => collectionKey(m) !== key)
        .sort((a, b) => Number(isAnime(b)) - Number(isAnime(a)))
      const matches = candidates.filter(isRelatedAnime)
      setVerified(matches)
      if (matches.length >= limit) return
      // Only verified entries can reach the screen, including while details load.
      const missing = candidates.filter(m => needsAnimeMetadata(m) && (isAnime(m) || !m.genres?.length || isAnimation(m)))
      const full = await enrichDiscovery(addons, missing, 16, () => active, true)
      if (active) setVerified([...matches, ...full.filter(isRelatedAnime)])
    })().catch(() => {})
    return () => { active = false }
  }, [anime, key, addons, movies, limit])
  const items = anime
    ? verified.filter(m => collectionKey(m) !== key)
        .sort((a, b) => affinity(b, [meta]).score - affinity(a, [meta]).score)
    : movies.filter(m => collectionKey(m) !== key && m.genres?.some(g => meta.genres?.includes(g)))
  if (!items.length) return null
  return (
    <div className="film-related">
      <h3>{t('Dans le même genre')}</h3>
      <div className="related-titles">{items.slice(0, limit).map(poster)}</div>
    </div>
  )
}
