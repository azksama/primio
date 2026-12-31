import type { Addon, Meta } from './types'
import { catalog, metadata, mergeMetadata } from './addons'
import { cancelled, type Lane } from './addon-queue'
import { catalogTargets, explorerTargets, type CatalogTarget } from './catalog-pager'
import { matchesCategory } from './preferences'
import { canonicalGenre } from './genres'

export interface DiscoveryFilters {
  type?: string
  genre?: string
  from?: number
  to?: number
  rating?: number
  country?: string
  minutes?: number
}
export const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
const genres: Record<string, string[]> = {
  'Science Fiction': ['science fiction', 'sci fi', 'sf'],
  Thriller: ['thriller'],
  Comedy: ['comedy', 'comedie', 'drole', 'funny'],
  Horror: ['horror', 'horreur'],
  Action: ['action'],
  Drama: ['drama', 'drame'],
  Romance: ['romance'],
  Fantasy: ['fantasy', 'fantastique'],
  Animation: ['animation'],
  Adventure: ['adventure', 'aventure'],
}
export const genreName = canonicalGenre
export function durationMinutes(runtime?: string): number | undefined {
  if (!runtime) return undefined
  const text = runtime.toLowerCase(),
    hours = text.match(/(\d+(?:[.,]\d+)?)\s*h/),
    minutes = text.match(/(\d+)\s*m/)
  const value = hours
    ? Number(hours[1].replace(',', '.')) * 60 + Number(minutes?.[1] ?? 0)
    : Number(minutes?.[1] ?? text.match(/^\d+(?:\.\d+)?$/)?.[0])
  return Number.isFinite(value) && value > 0 ? value : undefined
}
const countries: Record<string, string[]> = {
  JP: ['jp', 'japan', 'japon', 'japanese', 'japonais', 'japonaise'],
  KR: ['kr', 'korea', 'south korea', 'coree', 'coreen', 'korean'],
  CN: ['cn', 'china', 'chine', 'chinois', 'chinese'],
  US: ['us', 'usa', 'united states', 'americain'],
  FR: ['fr', 'france', 'francais', 'french'],
  GB: ['gb', 'uk', 'united kingdom', 'britannique'],
  DE: ['de', 'germany', 'allemagne'],
  ES: ['es', 'spain', 'espagne'],
}
export const countryCode = (s: string) =>
  Object.entries(countries).find(([, names]) => names.includes(normalize(s)))?.[0] ?? normalize(s)
export function matchesDiscovery(meta: Meta, f: DiscoveryFilters) {
  if (f.type && !matchesCategory(meta, f.type)) return false
  if (f.genre && !meta.genres?.some((g) => genreName(g) === genreName(f.genre!))) return false
  const year = Number(meta.releaseInfo?.match(/\d{4}/)?.[0]),
    rating = Number(meta.imdbRating),
    minutes = durationMinutes(meta.runtime)
  if ((f.from && (!year || year < f.from)) || (f.to && (!year || year > f.to))) return false
  if (f.rating && (!Number.isFinite(rating) || rating < f.rating)) return false
  if (f.minutes && (!minutes || minutes > f.minutes)) return false
  const origin = [
    ...(Array.isArray(meta.country) ? meta.country : [meta.country ?? '']),
    ...(meta.origin_country ?? []),
    ...(meta.production_countries ?? []).flatMap((c) => [c.iso_3166_1 ?? '', c.name ?? '']),
  ]
  return !f.country || origin.some((c) => countryCode(c) === countryCode(f.country!))
}
export function parseDiscoveryQuery(input: string): {
  query: string
  filters: DiscoveryFilters
  similar?: string
} {
  let query = normalize(input)
  const filters: DiscoveryFilters = {}
  const similar = query.match(/(?:similaire a|similar to|comme|like)\s+(.+)$/)?.[1]
  if (/\banimes?\b/.test(query)) filters.type = 'anime'
  else if (/\bseries?\b/.test(query)) filters.type = 'series'
  else if (/\bfilms?|movies?\b/.test(query)) filters.type = 'movie'
  for (const [genre, aliases] of Object.entries(genres))
    for (const alias of aliases)
      if (new RegExp(`\\b${alias}\\b`).test(query)) {
        filters.genre = genre
        query = query.replace(new RegExp(`\\b${alias}\\b`, 'g'), ' ')
      }
  for (const [code, names] of Object.entries(countries))
    for (const name of names.filter((n) => n.length > 2))
      if (new RegExp(`\\b${name}s?\\b`).test(query)) {
        filters.country = code
        query = query.replace(new RegExp(`\\b${name}s?\\b`, 'g'), ' ')
      }
  const decade = query.match(/(?:annees|years|the)\s+(\d{2}|\d{4})s?\b/)
  if (decade) {
    const n = Number(decade[1])
    filters.from = n < 100 ? (n >= 30 ? 1900 : 2000) + n : n
    filters.to = filters.from + 9
    query = query.replace(decade[0], ' ')
  }
  const duration = query.match(
    /(?:moins de|under|less than)\s+(\d+)\s*(heures?|hours?|h|min(?:utes?)?)/,
  )
  if (duration) {
    filters.minutes = Number(duration[1]) * (/^(h|heure|hour)/.test(duration[2]) ? 60 : 1) - 1
    query = query.replace(duration[0], ' ')
  }
  query = query
    .replace(/\b(films?|movies?|animes?|series|de|des|du|les|a|the|of|from)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return { query: similar ?? query, filters, similar }
}
function closeWord(word:string,q:string) {
  if(word.startsWith(q))return true
  const tolerance=q.length>=7?2:q.length>=4?1:0
  if(!tolerance||Math.abs(word.length-q.length)>tolerance)return false
  if(word.length===q.length){
    let x=0
    while(x<q.length&&q[x]===word[x])x++
    if(x+1<q.length&&q[x]===word[x+1]&&q[x+1]===word[x]&&q.slice(x+2)===word.slice(x+2))return true
  }
  // With at most two edits, only cells close to the diagonal can be useful.
  let previous=new Uint16Array(q.length+1),next=new Uint16Array(q.length+1)
  for(let i=0;i<=q.length;i++)previous[i]=i
  for(let i=1;i<=word.length;i++){
    const left=Math.max(1,i-tolerance),right=Math.min(q.length,i+tolerance)
    next[0]=i
    if(left>1)next[left-1]=tolerance+1
    let best=tolerance+1
    for(let j=left;j<=right;j++){
      next[j]=Math.min(next[j-1]+1,previous[j]+1,previous[j-1]+Number(word[i-1]!==q[j-1]))
      if(next[j]<best)best=next[j]
    }
    if(best>tolerance)return false
    if(right<q.length)next[right+1]=tolerance+1
    const swap=next;next=previous;previous=swap
  }
  return previous[q.length]<=tolerance
}
// One set of candidate words is shared by the cast, titles and crews in a single lookup.
export function fuzzyMatcher(query:string,prepared?:Map<string,string>){
  const b=normalize(query),joined=b.replaceAll(' ','')
  const parts=b.split(' ').map(q=>({q,seen:new Map<string,boolean>()}))
  return (text:string)=>{
    if(!b)return 1
    let a=prepared?.get(text)
    if(a===undefined){
      a=normalize(text)
      if(prepared&&prepared.size<40000)prepared.set(text,a)
    }
    if(a===b)return 100
    if(a.startsWith(b))return 90
    if(a.includes(b))return 75
    if(joined.length>=4&&(a.includes(' ')||b.includes(' '))&&a.replaceAll(' ','').includes(joined))return 68
    const words=a.split(' ')
    return parts.every(({q,seen})=>words.some(w=>{
      let value=seen.get(w)
      if(value===undefined){
        value=closeWord(w,q)
        if(seen.size<12000)seen.set(w,value)
      }
      return value
    }))?50:0
  }
}
export function fuzzyScore(text:string,query:string){return fuzzyMatcher(query)(text)}
export function affinity(candidate: Meta, seeds: Meta[], mood = 'similar') {
  let score = 0
  const reasons: string[] = []
  for (const seed of seeds) {
    const shared = (candidate.genres ?? []).filter((g) =>
      seed.genres?.some((s) => genreName(s) === genreName(g)),
    ).length
    score += shared * 2
    if (candidate.director?.some((d) => seed.director?.includes(d))) {
      score += 8
      reasons.push('Même réalisateur')
    }
    if (candidate.cast?.some((d) => seed.cast?.includes(d))) {
      score += 4
      reasons.push('Acteurs en commun')
    }
  }
  if (mood === 'director') score += reasons.includes('Même réalisateur') ? 12 : -100
  if (mood === 'cast') score += reasons.includes('Acteurs en commun') ? 12 : -100
  const gs = (candidate.genres ?? []).map(genreName)
  if (mood === 'darker')
    score += gs.some((g) => ['Horror', 'Thriller', 'Crime'].includes(g)) ? 10 : -4
  if (mood === 'funnier') score += gs.includes('Comedy') ? 10 : -4
  if (mood === 'shorter') {
    const duration = durationMinutes(candidate.runtime)
    score += duration ? Math.max(-5, 10 - duration / 15) : -5
  }
  return { score, reasons: [...new Set(reasons)] }
}
// Keep speculative shelves small. An explicit search gets a first pass over
// every enabled provider, including those installed after large catalog bundles.
export function discoveryTargets(
  addons: Addon[], types: string[], choice: string, query: string, genre: string, search: boolean,
) {
  const seen = new Set<string>()
  const targets: CatalogTarget[] = []
  for (const kind of types) {
    const rows = search
      ? explorerTargets(addons, kind, choice, query, kind === 'anime', genre)
      : catalogTargets(addons, kind, choice, query, kind === 'anime').slice(0, 2)
    const counts = new Map<string, number>()
    for (const row of rows) {
      const { addon, catalog, genre: facet } = row
      const key = JSON.stringify([addon.url, catalog.type, catalog.id, facet])
      if (seen.has(key)) continue
      const count = counts.get(addon.url) ?? 0
      // Browsable bundles can contain thousands of shelves. The catalogue
      // selector still addresses any one of them directly.
      if (search && !query && count >= 2) continue
      seen.add(key)
      counts.set(addon.url, count + 1)
      targets.push(row)
    }
  }
  return targets
}

export async function discoveryPool(
  addons: Addon[],
  query = '',
  seeds: Meta[] = [],
  type?: string,
  choice = 'all',
  requireSuccess = false,
  preview?: (items: Meta[]) => void,
  onComplete?: () => void,
  signal?: AbortSignal,
  lane?: Lane,
  genre = '',
): Promise<Meta[]> {
  if (signal?.aborted) throw cancelled()
  const types = type && type !== 'all' ? [type] : ['movie', 'series', 'anime']
  const search = lane === 'search' || !!query
  const targets = discoveryTargets(addons, types, choice, query, genre, search)
  const pages: Meta[][] = []
  // Distribute the finite metadata budget over providers, preserving the
  // manifest order within each round. Home shelves keep their original order.
  function combine(pages: Meta[][]) {
    if (!search) return pages.flat()
    const result = new Map<string, Meta>()
    for (let i = 0; i < 100; i++) {
      for (const page of pages) {
        const item = page?.[i]
        if (!item) continue
        const key = item.type + ':' + item.id
        const existing = result.get(key)
        result.set(key, existing ? mergeMetadata(existing, item) : item)
      }
    }
    return [...result.values()]
  }
  // Paint the first response immediately. Rebuilding the whole result set on
  // each subsequent hit is quadratic for large bundles. Flush partial results
  // while slow providers are pending; the returned promise delivers the final set.
  let pending: ReturnType<typeof setTimeout> | undefined
  const publish = () => {
    pending = undefined
    if (!signal?.aborted) preview?.(combine(pages))
  }
  const results = await Promise.allSettled(
    targets.map(async (target, index) => {
      const page = await catalog(
        target.addon,
        target.catalog.type,
        target.catalog.id,
        { ...(query ? { search: query } : {}), ...(target.genre ? { genre: target.genre } : {}) },
        true,
        signal,
        lane,
      )
      const items = page.slice(0, 100).map((m) => {
        const card = target.anime ? { ...m, category: 'anime' as const } : m
        return genre && target.genre && !card.genres?.length
          ? { ...card, genres: [target.genre] } : card
      })
      if (preview && !signal?.aborted && (search || !pages.length) && items.length) {
        const first = !pages.length
        pages[index] = items
        if (first) publish()
        else pending ??= setTimeout(publish, 100)
      }
      return items
    }),
  )
  clearTimeout(pending)
  if (signal?.aborted) throw cancelled()
  const map = new Map<string, Meta>()
  if (!search) {
    for (const m of seeds) map.set(m.type + ':' + m.id, m)
  }
  if (onComplete && targets.length && results.every(r => r.status === 'fulfilled')) onComplete()
  if (requireSuccess && targets.length && results.every(r => r.status === 'rejected'))
    throw Error('Catalog providers unavailable')
  for (const m of combine(results.map(result => result.status === 'fulfilled' ? result.value : []))) {
    const key = m.type + ':' + m.id
    map.set(key, search ? m : { ...map.get(key), ...m })
  }
  if (search) {
    for (const m of seeds) {
      const key = m.type + ':' + m.id
      const existing = map.get(key)
      map.set(key, existing ? mergeMetadata(existing, m) : m)
    }
  }
  return [...map.values()]
}
export async function enrichDiscovery(addons: Addon[], pool: Meta[], limit = 36, active = () => true, verifyOrigin = false, signal?: AbortSignal, update?: (items: Meta[]) => void) {
  const enriched: Meta[] = []
  const running = () => !signal?.aborted && active()
  for (let i = 0; running() && i < Math.min(pool.length, limit); i += 4) {
    const batch = await Promise.allSettled(pool.slice(i, Math.min(i + 4, limit)).map((m) => metadata(addons, m, { verifyOrigin, signal, lane: 'prefetch' })))
    batch.forEach((r, j) =>
      enriched.push(r.status === 'fulfilled'
        ? verifyOrigin ? mergeMetadata(r.value, pool[i + j]) : { ...pool[i + j], ...r.value }
        : pool[i + j]),
    )
    if (running() && update) update([...enriched, ...pool.slice(enriched.length)])
  }
  return [...enriched, ...pool.slice(enriched.length)]
}
