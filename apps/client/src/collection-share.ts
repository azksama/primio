import { t } from './i18n'
import { collectionKey } from './library-key'
import { ruleLimits, validRules } from './collection-rules'
import type {
  Collection,
  CollectionField,
  CollectionRules,
  CollectionSort,
  CollectionSortKey,
  Meta,
} from './types'

export type SharedCollection = {
  v: 1
  name: string
  icon?: Collection['icon']
  items?: Array<{ id: string; type: 'movie' | 'series' | 'anime'; name?: string }>
  rules?: CollectionRules
  sortRules?: CollectionSort[]
}

type SharedItem = NonNullable<SharedCollection['items']>[number]
type ShareLibrary = Pick<Meta, 'id' | 'type' | 'name' | 'category'>[]

const sharePrefix = 'https://primio.azks.fr/watch#collection/'
const maxUrlLength = 7500
const maxItems = 120
const icons = ['folder', 'star', 'heart', 'film', 'anime', 'bookmark']
const itemTypes = ['movie', 'series', 'anime']
const sortKeys: CollectionSortKey[] = [
  'manual',
  'name',
  'status',
  'rating',
  'year',
  'runtime',
  'recent',
]
const fields: CollectionField[] = [
  'type',
  'status',
  'genre',
  'year',
  'rating',
  'runtime',
  'country',
  'language',
  'name',
  'cast',
  'director',
]

const invalid = (reason: string) => Error(t('Collection partagée invalide.') + ' ' + reason)

function encodeBase64Url(text: string) {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function decodeBase64Url(encoded: string) {
  if (!/^[A-Za-z0-9_-]{8,7500}$/.test(encoded)) throw invalid('Encodage incorrect.')
  const padding = '='.repeat((4 - (encoded.length % 4)) % 4)
  let binary: string
  try {
    binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/') + padding)
  } catch {
    throw invalid('Encodage incorrect.')
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw invalid('Encodage incorrect.')
  }
}

function sharedType(entry: Pick<Meta, 'type' | 'category'>): SharedItem['type'] {
  if (entry.category === 'anime' || entry.type === 'anime') return 'anime'
  return entry.type === 'movie' ? 'movie' : 'series'
}

function parseKey(key: string): { type: string; id: string } | undefined {
  try {
    const parsed = JSON.parse(key)
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'string' &&
      typeof parsed[1] === 'string'
    )
      return { type: parsed[0], id: parsed[1] }
  } catch {}
  return undefined
}

function safeValidRules(value: unknown): value is CollectionRules {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  try {
    const rules = value as CollectionRules
    return (
      validRules(rules) &&
      rules.groups.every(
        (group) =>
          Array.isArray(group.conditions) &&
          group.conditions.every((condition) => fields.includes(condition.field)),
      )
    )
  } catch {
    return false
  }
}

function cleanRules(rules: CollectionRules): CollectionRules {
  return {
    version: 1,
    match: rules.match,
    groups: rules.groups.map((group, groupIndex) => ({
      id:
        typeof group.id === 'string' && group.id
          ? group.id
          : 'group-' + groupIndex,
      match: group.match,
      conditions: group.conditions.map((condition, conditionIndex) => ({
        id:
          typeof condition.id === 'string' && condition.id
            ? condition.id
            : 'condition-' + groupIndex + '-' + conditionIndex,
        field: condition.field,
        operator: condition.operator,
        value: condition.value,
        ...(condition.to !== undefined ? { to: condition.to } : {}),
      })),
    })),
  }
}

function validSort(value: unknown): value is CollectionSort {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const sort = value as CollectionSort
  return sortKeys.includes(sort.key) && (sort.direction === 'asc' || sort.direction === 'desc')
}

function sharedItems(collection: Collection, library: ShareLibrary): SharedItem[] {
  const known = new Map(library.map((entry) => [collectionKey(entry), entry]))
  const items: SharedItem[] = []
  const seen = new Set<string>()
  for (const key of collection.items) {
    if (items.length >= maxItems) break
    const entry = known.get(key)
    const parsed = entry ? undefined : parseKey(key)
    const type = entry
      ? sharedType(entry)
      : parsed && itemTypes.includes(parsed.type)
        ? (parsed.type as SharedItem['type'])
        : undefined
    const id = entry?.id ?? parsed?.id
    if (!type || !id || id.length > 256) continue
    const identity = type + '\u0000' + id
    if (seen.has(identity)) continue
    seen.add(identity)
    const name = (entry?.name ?? '').trim().slice(0, 200)
    items.push(name ? { id, type, name } : { id, type })
  }
  return items
}

function sharedSortRules(sorts?: CollectionSort[]): CollectionSort[] | undefined {
  if (!sorts) return undefined
  const valid = sorts
    .filter(validSort)
    .slice(0, ruleLimits.sorts)
    .map((sort) => ({ key: sort.key, direction: sort.direction }))
  return valid.length ? valid : undefined
}

function prepareCollection(collection: Collection, library: ShareLibrary): SharedCollection {
  const name = typeof collection.name === 'string' ? collection.name.trim().slice(0, 60) : ''
  if (!name) throw invalid('Nom manquant.')
  const shared: SharedCollection = { v: 1, name }
  if (collection.icon && icons.includes(collection.icon)) shared.icon = collection.icon
  if (collection.rules !== undefined) {
    if (!safeValidRules(collection.rules)) throw invalid('Règles invalides.')
    shared.rules = cleanRules(collection.rules)
  }
  const items = collection.items?.length ? sharedItems(collection, library) : []
  if (items.length) shared.items = items
  const sortRules = sharedSortRules(collection.sortRules)
  if (sortRules) shared.sortRules = sortRules
  if (!shared.items?.length && !shared.rules) throw invalid('Collection vide.')
  return shared
}

export function encodeSharedCollection(collection: Collection, library: ShareLibrary): string {
  const shared = prepareCollection(collection, library)
  let encoded = encodeBase64Url(JSON.stringify(shared))
  if (sharePrefix.length + encoded.length > maxUrlLength) {
    const items = [...(shared.items ?? [])]
    while (items.length && sharePrefix.length + encoded.length > maxUrlLength) {
      items.pop()
      if (items.length) shared.items = items
      else delete shared.items
      encoded = encodeBase64Url(JSON.stringify(shared))
    }
    if (!shared.items?.length && !shared.rules) throw invalid('Collection vide.')
    if (sharePrefix.length + encoded.length > maxUrlLength) throw invalid('Charge trop volumineuse.')
  }
  return encoded
}

export function collectionShareUrl(collection: Collection, library: ShareLibrary): string {
  return sharePrefix + encodeSharedCollection(collection, library)
}

export function decodeSharedCollection(encoded: string): SharedCollection {
  if (typeof encoded !== 'string') throw invalid('Encodage incorrect.')
  const json = decodeBase64Url(encoded)
  let value: unknown
  try {
    value = JSON.parse(json)
  } catch {
    throw invalid('JSON invalide.')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw invalid('Structure incorrecte.')
  const raw = value as Record<string, unknown>
  if (raw.v !== 1) throw invalid('Version non prise en charge.')
  if (typeof raw.name !== 'string') throw invalid('Nom manquant.')
  const name = raw.name.trim()
  if (!name || name.length > 60) throw invalid('Nom invalide.')
  const result: SharedCollection = { v: 1, name }
  if (raw.icon !== undefined) {
    if (typeof raw.icon !== 'string' || !icons.includes(raw.icon)) throw invalid('Icône invalide.')
    result.icon = raw.icon as Collection['icon']
  }
  if (raw.items !== undefined) {
    if (!Array.isArray(raw.items) || raw.items.length > maxItems)
      throw invalid('Titres invalides.')
    const items: SharedItem[] = []
    for (const rawItem of raw.items) {
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem))
        throw invalid('Titre invalide.')
      const item = rawItem as Record<string, unknown>
      if (typeof item.id !== 'string' || !item.id || item.id.length > 256)
        throw invalid('Titre invalide.')
      if (typeof item.type !== 'string' || !itemTypes.includes(item.type))
        throw invalid('Type de titre invalide.')
      if (item.name !== undefined && (typeof item.name !== 'string' || item.name.length > 200))
        throw invalid('Nom de titre invalide.')
      const clean: SharedItem = { id: item.id, type: item.type as SharedItem['type'] }
      if (typeof item.name === 'string' && item.name) clean.name = item.name
      items.push(clean)
    }
    if (items.length) result.items = items
  }
  if (raw.rules !== undefined) {
    if (!safeValidRules(raw.rules)) throw invalid('Règles invalides.')
    result.rules = cleanRules(raw.rules)
  }
  if (raw.sortRules !== undefined) {
    if (!Array.isArray(raw.sortRules) || raw.sortRules.length > ruleLimits.sorts)
      throw invalid('Tri invalide.')
    const sorts: CollectionSort[] = []
    for (const rawSort of raw.sortRules) {
      if (!validSort(rawSort)) throw invalid('Tri invalide.')
      sorts.push({ key: rawSort.key, direction: rawSort.direction })
    }
    if (sorts.length) result.sortRules = sorts
  }
  if (!result.items?.length && !result.rules) throw invalid('Collection vide.')
  return result
}
