import type { Meta } from './types'
import { metadataFetch, tmdbToken } from './metadata-provider'
import { isAnime } from './preferences'
import { locale } from './i18n'
import { compareEpisodes } from './episode-order'

export function provider(token: string, signal?: AbortSignal) {
  return async (path: string, params: Record<string, string> = {}) => {
    const url = new URL('https://api.themoviedb.org/3/' + path)
    url.search = new URLSearchParams({ language: locale(), ...params }).toString()
    const response = await metadataFetch(url.href, {
      headers: { Authorization: 'Bearer ' + token },
      signal: signal ?? AbortSignal.timeout(9000),
    })
    if (!response.ok) throw Error('Provider unavailable')
    return response.json()
  }
}
export function normalizeName(s: string) {
  return s
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\s.·_-]+/g, ' ')
}
type Season = { season_number: number; episode_count: number; air_date?: string }
function absolute(meta: Meta) {
  const entries = (meta.videos ?? []).filter((v) => v.season !== 0).sort(compareEpisodes)
  if (entries.length < 2 || !entries.every((v, i) => (v.season ?? 1) === 1 && v.episode === i + 1))
    return []
  return entries
}

// Presentation coordinates only. The addon's absolute video ID still owns streams,
// subtitles and saved progress, including when a device has no TMDB credentials.
export function numberEpisodes(meta: Meta, seasons: Season[]): Meta {
  const entries = absolute(meta)
  if (!entries.length) return meta
  const regular = seasons
    .filter((s) => s.season_number > 0)
    .sort((a, b) => a.season_number - b.season_number)
  if (
    regular.length < 2 ||
    regular.some(
      (s, i) =>
        s.season_number !== i + 1 || !Number.isSafeInteger(s.episode_count) || s.episode_count <= 0,
    )
  )
    return meta
  const total = regular.reduce((sum, s) => sum + s.episode_count, 0)
  if (entries.length > total || entries.length <= regular[0].episode_count) return meta
  const mapped = new Map<string, { season: number; episode: number }>()
  let offset = 0
  for (const season of regular) {
    const first = entries[offset]
    if (!first) break
    // A large disagreement at a boundary usually means a different adaptation or a special.
    if (
      first.released &&
      season.air_date &&
      Math.abs(Date.parse(first.released) - Date.parse(season.air_date)) > 7 * 86400000
    )
      return meta
    for (let i = 0; i < season.episode_count && i + offset < entries.length; i++)
      mapped.set(entries[offset + i].id, { season: season.season_number, episode: i + 1 })
    offset += season.episode_count
  }
  if (mapped.size !== entries.length) return meta
  return {
    ...meta,
    seasonCount: regular.length,
    videos: meta.videos!.map((v) => ({ ...v, ...mapped.get(v.id) })),
  }
}

export async function resolveNumbering(meta: Meta, account: string, active = () => true) {
  if (!isAnime(meta) || meta.type === 'movie' || !absolute(meta).length) return meta
  try {
    const token = await tmdbToken(account)
    if (!active() || !token) return meta
    const get = provider(token)
    let id = Number(/^tmdb:(\d+)$/.exec(meta.id)?.[1])
    if (!id) {
      const imdb = /^tt\d{5,12}$/.test(meta.id)
      const year =
        meta.releaseInfo?.match(/\b(?:19|20)\d{2}\b/)?.[0] ??
        meta.videos?.[0]?.released?.slice(0, 4)
      if (!imdb && !year) return meta
      const hits = imdb
        ? (await get('find/' + meta.id, { external_source: 'imdb_id' })).tv_results
        : (await get('search/tv', { query: meta.name, first_air_date_year: year! })).results
      const candidates = hits.filter(
        (m: any) =>
          imdb ||
          (m.origin_country?.includes('JP') &&
            m.genre_ids?.includes(16) &&
            m.first_air_date?.startsWith(year) &&
            [m.name, m.original_name].some(
              (s) => s && normalizeName(s) === normalizeName(meta.name),
            )),
      )
      if (candidates.length !== 1) return meta
      id = candidates[0].id
    }
    if (!Number.isSafeInteger(id) || id <= 0 || !active()) return meta
    const detail = await get('tv/' + id)
    return active() && detail.id === id && Array.isArray(detail.seasons)
      ? numberEpisodes(meta, detail.seasons)
      : meta
  } catch {
    return meta
  }
}
