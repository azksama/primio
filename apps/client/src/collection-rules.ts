import { collectionKey } from './library-key'
import { compareTitles } from './catalog-sort'
import { isAnime } from './preferences'
import { historyByTitle, viewingStatus } from './library-status'
import { countryCode, durationMinutes } from './discovery'
import { isEpisodeAvailable } from './episode-order'
import { findProgress, isWatched } from './progress'
import type {
  Collection,
  CollectionCondition,
  CollectionRules,
  CollectionSort,
  Meta,
  Progress,
  Settings,
} from './types'

export const ruleLimits = { groups: 6, conditions: 8, sorts: 3 }
export const numericFields = new Set(['year', 'rating', 'runtime'])
const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLocaleLowerCase()
export function validCondition(c: CollectionCondition) {
  if (!c.value.trim() || c.value.length > 120) return false
  if (numericFields.has(c.field)) {
    const n = Number(c.value),
      upper = Number(c.to)
    const max = c.field === 'rating' ? 10 : c.field === 'year' ? 3000 : 10000
    return (
      ['is', 'not', 'gte', 'lte', 'between'].includes(c.operator) &&
      Number.isFinite(n) &&
      n >= 0 &&
      n <= max &&
      (c.operator !== 'between' ||
        (!!c.to?.trim() && Number.isFinite(upper) && upper >= n && upper <= max))
    )
  }
  return (
    ['is', 'not', 'contains', 'not_contains'].includes(c.operator) &&
    (c.field !== 'type' || ['movie', 'series', 'anime'].includes(c.value)) &&
    (c.field !== 'status' || ['planned', 'watching', 'completed'].includes(c.value))
  )
}
export function validRules(rules: CollectionRules) {
  return (
    rules.version === 1 &&
    ['all', 'any'].includes(rules.match) &&
    rules.groups.length > 0 &&
    rules.groups.length <= ruleLimits.groups &&
    rules.groups.every(
      (g) =>
        ['all', 'any'].includes(g.match) &&
        g.conditions.length > 0 &&
        g.conditions.length <= ruleLimits.conditions &&
        g.conditions.every(validCondition),
    )
  )
}
export function needsCollectionMetadata(rules?: CollectionRules) {
  return (
    rules?.groups.some((g) =>
      g.conditions.some((c) => !['type', 'status', 'name'].includes(c.field)),
    ) ?? false
  )
}
export function numericValue(meta: Meta, field: string): number | undefined {
  const rating = meta.rating ?? meta.imdbRating
  const value =
    field === 'rating'
      ? rating === undefined || (typeof rating === 'string' && !rating.trim())
        ? NaN
        : Number(rating)
      : field === 'year'
        ? Number(meta.releaseInfo?.match(/\b\d{4}\b/)?.[0])
        : durationMinutes(meta.runtime)
  return Number.isFinite(value) ? value : undefined
}
function values(
  meta: Meta,
  c: CollectionCondition,
  progress: Progress[],
  settings: Settings,
): string[] | undefined {
  switch (c.field) {
    case 'type':
      return [isAnime(meta) ? 'anime' : meta.type]
    case 'status':
      return [viewingStatus(meta, progress, settings)]
    case 'name':
      return [meta.name]
    case 'genre':
      return meta.genres
    case 'cast':
      return meta.cast
    case 'director':
      return meta.director
    case 'language':
      return meta.originalLanguage || meta.original_language
        ? [meta.originalLanguage ?? meta.original_language!]
        : undefined
    case 'country':
      return [
        ...(typeof meta.country === 'string' ? meta.country.split(/,\s*/) : (meta.country ?? [])),
        ...(meta.origin_country ?? []),
        ...(meta.production_countries?.flatMap((c) =>
          [c.iso_3166_1, c.name].filter((v): v is string => !!v),
        ) ?? []),
      ]
    default:
      return undefined
  }
}
// Unknown metadata never satisfies a negative condition either.
function conditionMatches(
  meta: Meta,
  c: CollectionCondition,
  progress: Progress[],
  settings: Settings,
): boolean | undefined {
  if (!validCondition(c)) return false
  if (numericFields.has(c.field)) {
    const n = numericValue(meta, c.field),
      target = Number(c.value)
    if (n === undefined) return undefined
    return c.operator === 'gte'
      ? n >= target
      : c.operator === 'lte'
        ? n <= target
        : c.operator === 'between'
          ? n >= target && n <= Number(c.to)
          : c.operator === 'not'
            ? n !== target
            : n === target
  }
  const candidates = values(meta, c, progress, settings)
  if (!candidates?.length) return undefined
  const compare = c.field === 'country' ? countryCode : normalize
  const target = compare(c.value),
    contains = c.operator.includes('contains')
  const found = candidates.some((value) =>
    contains ? compare(value).includes(target) : compare(value) === target,
  )
  return c.operator === 'not' || c.operator === 'not_contains' ? !found : found
}
function combine(match: 'all' | 'any', results: (boolean | undefined)[]): boolean | undefined {
  if (match === 'all')
    return results.includes(false) ? false : results.includes(undefined) ? undefined : true
  return results.includes(true) ? true : results.includes(undefined) ? undefined : false
}
export function matchesRules(
  meta: Meta,
  rules: CollectionRules,
  progress: Progress[],
  settings: Settings,
) {
  if (!validRules(rules)) return false
  return (
    combine(
      rules.match,
      rules.groups.map((g) =>
        combine(
          g.match,
          g.conditions.map((c) => conditionMatches(meta, c, progress, settings)),
        ),
      ),
    ) === true
  )
}
export function matchesCollection(
  meta: Meta,
  collection: Collection,
  progress: Progress[],
  settings: Settings,
  membership?: { included: Set<string>; excluded: Set<string> },
) {
  const key = collectionKey(meta)
  if (membership ? membership.excluded.has(key) : collection.excluded?.includes(key)) return false
  if (membership ? membership.included.has(key) : collection.items.includes(key)) return true
  return !!collection.rules && matchesRules(meta, collection.rules, progress, settings)
}
export function collectionMembers(
  collection: Collection,
  library: Meta[],
  metas: Meta[],
  progress: Progress[],
  settings: Settings,
) {
  const full = new Map(collection.rules ? metas.map((m) => [collectionKey(m), m]) : [])
  const membership = { included: new Set(collection.items), excluded: new Set(collection.excluded) }
  const history = collection.rules?.groups?.some(g => g.conditions?.some(c => c.field === 'status'))
    ? historyByTitle(progress) : null
  return library.filter((m) => {
    const key = collectionKey(m)
    if (!collection.rules) return membership.included.has(key) && !membership.excluded.has(key)
    return matchesCollection(
      { ...m, ...full.get(key) },
      collection,
      history ? history.get(key) ?? [] : progress,
      settings,
      membership,
    )
  })
}
export function sortCollection(
  items: Meta[],
  sorts: CollectionSort[],
  library: Meta[],
  metas: Meta[],
  progress: Progress[],
  settings: Settings,
  manualOrder?: string[],
) {
  const rules = sorts.slice(0, ruleLimits.sorts)
  const history = rules.some(rule => rule.key === 'status') ? historyByTitle(progress) : null
  const needsMeta = rules.some(({ key }) => key === 'status' || numericFields.has(key))
  const full = new Map(needsMeta ? metas.map((m) => [collectionKey(m), m]) : [])
  const index = new Map(library.map((m, i) => [collectionKey(m), i]))
  const manualIndex = manualOrder ? new Map(manualOrder.map((key, i) => [key, i])) : index
  const recent = new Map<string, number>()
  if (rules.some(({ key }) => key === 'recent')) {
    for (const entry of progress) {
      const key = collectionKey(entry)
      const previous = recent.get(key)
      if (previous === undefined || entry.updatedAt > previous) recent.set(key, entry.updatedAt)
    }
  }
  const order = { planned: 0, watching: 1, completed: 2 }
  // Compute expensive keys once per title, never inside the sort comparator.
  const rows = items.map((item) => {
    const key = collectionKey(item)
    const meta = needsMeta ? { ...item, ...full.get(key) } : item
    const values = rules.map((rule) => {
      if (rule.key === 'name') return item.name
      if (rule.key === 'status') return order[viewingStatus(meta, history?.get(key) ?? [], settings)]
      if (rule.key === 'recent') return recent.get(key)
      if (numericFields.has(rule.key)) return numericValue(meta, rule.key)
      return manualIndex.get(key) ?? Number.MAX_SAFE_INTEGER
    })
    return { item, values, index: index.get(key) ?? 0 }
  })
  rows.sort((a, b) => {
    for (let i = 0; i < rules.length; i++) {
      const x = a.values[i],
        y = b.values[i]
      if (x === y) continue
      // Missing values stay at the end in both directions.
      if (x === undefined || y === undefined) return x === undefined ? 1 : -1
      const value =
        typeof x === 'number' && typeof y === 'number' ? x - y : compareTitles(String(x), String(y))
      if (value) return rules[i].direction === 'desc' ? -value : value
    }
    return a.index - b.index
  })
  return rows.map(({ item }) => item)
}
export function remainingEpisodesCount(
  meta: Meta,
  progress: Progress[],
  now = Date.now(),
): number {
  if (meta.type === 'movie' || !meta.videos?.length) return 0
  const started = progress.some(
    (p) => p.type === meta.type && p.id === meta.id && (p.position > 0 || isWatched(p)),
  )
  if (!started) return 0
  return meta.videos.filter(
    (video) => isEpisodeAvailable(video, now) && !isWatched(findProgress(progress, meta.type, video.id)),
  ).length
}
