import type { Addon, Meta } from './types'
import { isAnime } from './preferences'
import { compareEpisodes } from './episode-order'
import { cachedProviderMetadata, metadata } from './addons'
import { discoveryPool } from './discovery'

// Episode references are rebuilt from the individual seasons when opening a cached page.
const siblings = new WeakMap<Meta, Meta[]>()
// Scope an empty successful season search to the exact provider response.
// A refresh, expiry or context change replaces that object.
const standalone = new WeakMap<Meta, { base: string; until: number }>()
const origins = new WeakMap<object, Map<string, Meta>>()
export const episodeOrigin = <T extends object>(meta: T, id: string) => origins.get(meta)?.get(id) ?? meta
export function forShuffle(meta:Meta){
  const copy={...meta,shuffleEpisode:true}
  const index=origins.get(meta)
  if(index)origins.set(copy,index)
  return copy
}
export const isGrouped = (meta: Meta) => origins.has(meta)
export const detailMembers = (meta: Meta) => (isGrouped(meta) ? siblings.get(meta) : undefined) ?? [meta]

function parts(m: Meta) {
  if (!['anime', 'series'].includes(m.type) || !isAnime(m)) return
  const name = m.name.normalize('NFKC').trim()
  const suffix = /(?:\s*[-–—:·(（]\s*|\s+)(?:(?:season|saison|temporada|staffel|s)\s*(\d{1,2})|(\d{1,2})(?:st|nd|rd|th)\s+season|(?:第\s*)?(\d{1,2})\s*[期季])\s*[)）]?$/i.exec(name)
    ?? /第\s*(\d{1,2})\s*[期季]$/.exec(name)
  const base = (suffix ? name.slice(0, suffix.index) : name).trim()
  const season = suffix ? Number(suffix[1] || suffix[2] || suffix[3]) : 1
  if (!base || season < 1) return
  const provider = m.id.split(':').length > 1 ? m.id.split(':')[0] : m.id.match(/^\D+/)?.[0] ?? ''
  const key = JSON.stringify([m.type, provider, base.toLowerCase().replace(/\s+/g,' ')])
  return { base, season, key }
}

// Two entries claiming the same season may be different adaptations. Keep both.
function series(items: Meta[]) {
  const groups = new Map<string, Map<string, Meta>>()
  for (const m of items) {
    const p = parts(m)
    if (!p) continue
    const entries = groups.get(p.key) ?? new Map<string,Meta>()
    entries.set(m.id, m)
    groups.set(p.key, entries)
  }
  return [...groups.values()].map(g => [...g.values()].sort((a,b) => parts(a)!.season - parts(b)!.season))
    .filter(g => g.length > 1 && g.length <= 16 &&
      new Set(g.map(m => parts(m)!.season)).size === g.length &&
      !g.some(m => (m.seasonCount ?? 1) > 1))
}

export function groupAnimeCards(items: Meta[]) {
  const replacements = new Map<Meta, Meta>()
  for (const group of series(items)) {
    const card = { ...group[0], name: parts(group[0])!.base }
    siblings.set(card, group)
    for (const entry of group) replacements.set(entry, card)
  }
  return [...new Set(items.map(m => replacements.get(m) ?? m))]
}

export function mergeSeasons(members: Meta[]): Meta | undefined {
  const group = series(members)[0]
  if (!group || group.length !== members.length) return
  const byId = new Map<string, Meta>()
  const videos: NonNullable<Meta['videos']> = []
  for (const member of group) {
    const season = parts(member)!.season
    if (!member.videos?.length || member.videos.some(v => v.season && v.season !== 1 && v.season !== season)) return
    for (const v of member.videos) {
      if (!v.id || byId.has(v.id)) return
      byId.set(v.id, member)
      videos.push({ ...v, season: v.season === 0 ? 0 : season })
    }
  }
  const combined = { ...group[0], name: parts(group[0])!.base, seasonCount: group.length, videos: videos.sort(compareEpisodes) }
  origins.set(combined, byId)
  siblings.set(combined, group)
  return combined
}

export async function expandSeasons(addons: Addon[], seed: Meta, detail: Meta, known: Meta[], active: () => boolean) {
  const refs = siblings.get(seed)
  const source = refs?.find(m => m.id === seed.id) ?? seed
  const p = parts(source) ?? parts(detail)
  if (!p || (detail.seasonCount ?? 1) > 1 || !active()) return
  const identity = refs ? undefined : cachedProviderMetadata(addons, detail)
  const cached = identity && standalone.get(identity)
  const recent = cached?.base === p.base && cached.until > Date.now()
  let complete = false
  const search = refs ?? (recent ? known : await discoveryPool(
    addons, p.base, known, 'anime', 'all', false, undefined, () => { complete = true }, undefined, 'prefetch',
  ))
  const entries = series([...search, { ...detail, name: source.name }])
    .find(g => g.some(m => m.id === detail.id && m.type === detail.type))
  if (!active()) return
  if (!entries) {
    if (identity && complete) standalone.set(identity, { base: p.base, until: Date.now() + 15000 })
    return
  }
  const full: Meta[] = []
  for (let i = 0; i < entries.length && active(); i += 3) {
    const batch = await Promise.all(entries.slice(i,i+3).map(async m => {
      const loaded = m.id === detail.id ? detail : m.videos?.length ? m : await metadata(addons,m)
      return { ...loaded, name: m.name }
    }))
    full.push(...batch)
  }
  if (active()) return mergeSeasons(full)
}
