import { invoke } from '@tauri-apps/api/core'
import type { Meta, Progress, UserState } from './types'
import { changeLocal, loadLocal } from './local-scope'
import { progressKey, isWatched } from './progress'
import { collectionKey } from './library-key'

export interface Connection {
  clientId: string
  access: string
  refresh?: string
  expires: number
  cursor?: string
}
interface Grant {
  access_token?: string
  refresh_token?: string
  expires_in?: number
  pending?: boolean
  slow?: boolean
}
type Ids = { imdb?: string; mal?: number; tmdb?: number }
type Title = { ids?: Ids; title?: string }
type Episode = { number: number; season?: number; watched_at?: string; watched?: boolean }
type Row = {
  show?: Title
  movie?: Title
  anime?: Title
  status?: string
  last_watched_at?: string
  seasons?: { number: number; episodes?: Episode[] }[]
  episode?: Episode
  progress?: number
  paused_at?: string
}
type Library = { shows?: Row[]; anime?: Row[]; movies?: Row[] }
export type Changes = { library: Meta[]; progress: Progress[]; cursor?: string }
const list = <T>(items?: T[]): T[] => (Array.isArray(items) ? items : [])
const date = (s?: string) => Math.min(Date.now(), Math.max(1, Date.parse(s ?? '') || 1))
export function simklChanges(data: Library, paused: Row[]): Changes {
  const library = new Map<string, Meta>(),
    progress = new Map<string, Progress>()
  function read(row: Row, anime = false, resume = false) {
    const media = row?.movie ?? row?.show ?? row?.anime
    const ids = media?.ids
    if (!ids || typeof media?.title !== 'string' || !media.title.trim()) return
    const id =
      typeof ids.imdb === 'string' && /^tt\d{3,15}$/.test(ids.imdb)
        ? ids.imdb
        : Number.isSafeInteger(ids.mal) && Number(ids.mal) > 0
          ? 'mal:' + ids.mal
          : Number.isSafeInteger(ids.tmdb) && Number(ids.tmdb) > 0
            ? 'tmdb:' + ids.tmdb
            : ''
    if (!id) return
    const meta: Meta = {
      id,
      type: row.movie ? 'movie' : 'series',
      name: media.title.trim().slice(0, 500),
      ...((anime || ids.mal) && { category: 'anime' as const }),
    }
    if (row.status === 'plantowatch' && !resume) {
      library.set(collectionKey(meta), meta)
      return
    }
    if (row.status === 'hold' || row.status === 'watching') library.set(collectionKey(meta), meta)
    function record(when: string | undefined, season?: number, episode?: number) {
      if (
        !row.movie &&
        (!Number.isSafeInteger(season) ||
          Number(season) < 0 ||
          !Number.isSafeInteger(episode) ||
          Number(episode) < 1)
      )
        return
      if (
        resume &&
        (!Number.isFinite(row.progress) || Number(row.progress) <= 0 || Number(row.progress) >= 100)
      )
        return
      const videoId = row.movie ? id : [id, season, episode].join(':')
      const item: Progress = {
        ...meta,
        videoId,
        position: 0,
        duration: 0,
        episode,
        season,
        updatedAt: date(when),
        watched: !resume,
        resumePercent: resume ? row.progress : undefined,
      }
      const key = progressKey(meta.type, videoId)
      if ((progress.get(key)?.updatedAt ?? 0) < item.updatedAt) progress.set(key, item)
    }
    if (resume) record(row.paused_at, row.episode?.season, row.episode?.number)
    else if (row.movie && row.status === 'completed') record(row.last_watched_at)
    else if (!row.movie)
      for (const season of list(row.seasons))
        for (const ep of list(season?.episodes))
          if (ep && ep.watched !== false && row.status !== 'plantowatch')
            record(ep.watched_at ?? row.last_watched_at, season.number, ep.number)
  }
  for (const row of [...list(data.movies), ...list(data.shows)]) read(row)
  for (const row of list(data.anime)) read(row, true)
  for (const row of list(paused)) read(row, false, true)
  return { library: [...library.values()], progress: [...progress.values()] }
}
export function mergeSimkl(state: UserState, changes: Changes): UserState {
  const known = new Set(state.library.map(collectionKey))
  const library = changes.library
    .filter((m) => !known.has(collectionKey(m)))
    .slice(0, Math.max(0, 2000 - state.library.length))
  const key = (p: { type: string; videoId: string }) => progressKey(p.type, p.videoId)
  const existing = new Map(state.progress.map((p) => [key(p), p]))
  const deleted = new Set(state.deletedProgress?.map(key))
  let room = Math.max(0, 500 - state.progress.length),
    changed = false
  for (const item of [...changes.progress].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const previous = existing.get(key(item))
    if (
      deleted.has(key(item)) ||
      (previous && (previous.updatedAt >= item.updatedAt || isWatched(previous))) ||
      (!previous && !room)
    )
      continue
    if (!previous) room--
    existing.set(key(item), item)
    changed = true
  }
  return !changed && !library.length
    ? state
    : {
        ...state,
        library: [...state.library, ...library],
        progress: [...existing.values()].sort((a, b) => b.updatedAt - a.updatedAt),
      }
}
export function simklPayload(meta: Meta, videoId?: string) {
  const ids: Ids = /^tt\d+$/.test(meta.id)
    ? { imdb: meta.id }
    : /^mal:\d+$/.test(meta.id)
      ? { mal: Number(meta.id.slice(4)) }
      : /^tmdb:\d+$/.test(meta.id)
        ? { tmdb: Number(meta.id.slice(5)) }
        : {}
  if (!Object.keys(ids).length) return
  const group = meta.type === 'movie' ? 'movies' : 'shows'
  if (!videoId) return { [group]: [{ ids, to: 'plantowatch' }] }
  if (group === 'movies') return { movies: [{ ids }] }
  const v = meta.videos?.find((x) => x.id === videoId)
  const match = videoId.match(/:(\d+):(\d+)$/)
  const season = v?.season ?? Number(match?.[1]),
    episode = v?.episode ?? Number(match?.[2])
  if (Number.isInteger(season) && season >= 0 && Number.isInteger(episode) && episode > 0)
    return { shows: [{ ids, seasons: [{ number: season, episodes: [{ number: episode }] }] }] }
}
const call = <T>(clientId: string, operation: string, data?: unknown, token?: string) =>
  invoke<T>('simkl_request', { clientId, operation, data, token })
export const deviceCode = (clientId: string) =>
  call<{ device_code: string; user_code: string; interval: number; expires_in: number }>(
    clientId,
    'start',
  )
export const getConnection = (scope: string) => loadLocal<Connection>('simklLinks', scope)
export const disconnect = (scope: string) => changeLocal('simklLinks', scope, () => undefined)
function grant(clientId: string, reply: Grant, prior?: Connection): Connection {
  if (!reply?.access_token) throw Error()
  return {
    ...prior,
    clientId,
    access: reply.access_token,
    refresh: reply.refresh_token ?? prior?.refresh,
    expires: Date.now() + 1000 * (reply.expires_in || 3600),
  }
}
export async function exchange(
  scope: string,
  clientId: string,
  code: string,
  active: () => boolean,
) {
  const result = await call<Grant>(clientId, 'token', { code })
  if (!active() || result.pending) return result.slow ? 5 : 1
  const value = grant(clientId, result)
  await changeLocal<Connection>('simklLinks', scope, (previous) => (active() ? value : previous))
  return 0
}
const refreshing = new Map<string, Promise<Connection>>()
async function session(scope: string, clientId: string) {
  const key = JSON.stringify([scope, clientId])
  if (refreshing.has(key)) return refreshing.get(key)!
  const task = (async () => {
    const prior = await getConnection(scope)
    if (!prior || prior.clientId !== clientId) throw Error()
    if (Date.now() + 60000 < prior.expires) return prior
    if (!prior.refresh) throw Error()
    const next = grant(
      clientId,
      await call<Grant>(clientId, 'refresh', { refresh: prior.refresh }),
      prior,
    )
    await changeLocal<Connection>('simklLinks', scope, (p) => {
      if (p?.access !== prior.access) throw Error()
      return { ...next, cursor: p.cursor }
    })
    return next
  })()
  refreshing.set(key, task)
  try {
    return await task
  } finally {
    refreshing.delete(key)
  }
}
export async function pullSimkl(scope: string, clientId: string): Promise<Changes> {
  const { access, cursor } = await session(scope, clientId)
  const activity = await call<{ all: string }>(clientId, 'activities', undefined, access)
  if (!activity?.all || !Number.isFinite(Date.parse(activity.all))) throw Error()
  if (cursor === activity.all) return { library: [], progress: [], cursor }
  const [data, resume] = await Promise.all([
    call<Library>(clientId, 'library', { from: cursor }, access),
    call<Row[]>(clientId, 'resume', { from: cursor }, access),
  ])
  if (!data || typeof data !== 'object' || !Array.isArray(resume)) throw Error()
  return { ...simklChanges(data, resume), cursor: activity.all }
}
export const acceptChanges = (scope: string, clientId: string, cursor?: string) =>
  changeLocal<Connection>('simklLinks', scope, (p) =>
    p?.clientId === clientId ? { ...p, cursor } : p,
  )
export async function sendSimkl(scope: string, clientId: string, meta: Meta, videoId?: string) {
  const payload = simklPayload(meta, videoId)
  if (!payload) return
  const { access } = await session(scope, clientId)
  await call(clientId, videoId ? 'history' : 'plan', payload, access)
}
