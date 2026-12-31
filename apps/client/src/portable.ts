import type { Settings, UserState, Meta, Collection } from './types'
import { collectionKey, validTitle } from './library-key'
import { defaults } from './preferences'

const optional = [
  'autoSource',
  'nightAudio',
  'syncCues',
  'smartPreload',
  'smartSubtitles',
  'audioQuality',
  'matchRate',
  'ultrawide',
]
const choices: Record<string, string[]> = {
  player: ['internal', 'external'],
  posterSize: ['compact', 'comfortable'],
  audioRegion: ['auto', 'fr', 'ca'],
  descriptionMode: ['auto', 'avoid', 'prefer'],
  audioOutput: ['auto', 'passthrough', 'decode'],
  subtitleFont: [
    'sans-serif',
    'serif',
    'monospace',
    'inter',
    'manrope',
    'nunito',
    'lora',
    'jetbrains',
  ],
  interfaceFont: ['inter', 'manrope', 'nunito', 'lora', 'jetbrains'],
  subtitleColor: ['#FFFFFF', '#F5DE93', '#BDE6FF', '#BFE3C2'],
}
const language = (x: unknown) =>
  typeof x === 'string' && /^(?:[a-z]{3}|auto|original|inherit)$/.test(x)
const clean = (x: unknown, limit: number) =>
  typeof x === 'string' &&
  !!x.trim() &&
  x.length <= limit &&
  !/[:/][/]|[?#&=]|\bBearer\b|[\x00-\x1f]/i.test(x)
function settings(source: Settings): Partial<Settings> {
  const values: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(source)) {
    if (
      typeof v === 'boolean' &&
      (typeof defaults[k as keyof Settings] === 'boolean' || optional.includes(k))
    )
      values[k] = v
    if (typeof v === 'string' && Object.hasOwn(choices, k) && choices[k].includes(v)) values[k] = v
    if (
      ['audioFallback', 'audioThird', 'audioLanguage', 'subtitleLanguage', 'language'].includes(
        k,
      ) &&
      language(v)
    )
      values[k] = v
    if (k === 'uiLanguage' && typeof v === 'string' && /^[a-z]{2}(-[A-Z]{2})?$/.test(v))
      values[k] = v
    if (k === 'oledAccent' && typeof v === 'string' && /^#[a-f\d]{6}$/i.test(v)) values[k] = v
  }
  for (const [k, min, max] of [
    ['contentColumns', 3, 4],
    ['seekForward', 5, 60],
    ['seekBackward', 5, 60],
    ['subtitleOutline', 0, 4],
    ['subtitleSize', 24, 72],
    ['playbackSpeed', 0.5, 2],
    ['cacheSizeGb', 0, 10],
    ['unwatchedDownloadDays', 0, 365],
  ] as const) {
    const n = source[k]
    if (
      typeof n === 'number' &&
      n >= min &&
      n <= max &&
      (k === 'playbackSpeed' || Number.isInteger(n))
    )
      values[k] = n
  }
  if (source.audioByType)
    values.audioByType = Object.fromEntries(
      Object.entries(source.audioByType).filter(
        ([k, v]) => ['movie', 'series', 'anime'].includes(k) && language(v),
      ),
    )
  return values
}
function snapshot(s: Pick<UserState, 'settings' | 'addons' | 'collections' | 'library'>) {
  const library: Meta[] = []
  for (const m of s.library) {
    if (clean(m?.id, 256) && clean(m?.type, 50) && clean(m?.name, 500) && validTitle(m))
      library.push({
        id: m.id,
        type: m.type,
        name: m.name,
        ...(m.category === 'anime' ? { category: 'anime' as const } : {}),
      })
  }
  const ids = new Set(library.map(collectionKey))
  const collections: Collection[] = []
  for (const c of s.collections ?? []) {
    if (!clean(c?.id, 64) || !clean(c?.name, 60) || !Array.isArray(c.items) || c.rules) continue
    collections.push({
      id: c.id,
      name: c.name,
      items: c.items.filter((i) => ids.has(i)).slice(0, 2000),
    })
  }
  const home = (s.settings.homeRows ?? [])
    .filter((r) => clean(r?.id, 60))
    .map((r) => ({
      id: r.id,
      hidden: r.hidden === true,
      banner: r.banner === true,
      ...(clean(r.title, 70) ? { title: r.title } : {}),
    }))
    .slice(0, 200)
  const addons = s.addons.flatMap((a) => {
    if (typeof a?.url !== 'string' || !/^https:\/\/[a-z0-9.-]+\/manifest\.json$/i.test(a.url))
      return []
    try {
      return [{ url: new URL(a.url).href, enabled: a.enabled === true }]
    } catch {
      return []
    }
  })
  return {
    format: 'primio-settings-v1',
    preferences: settings(s.settings),
    home,
    collections: collections.slice(0, 50),
    library: library.slice(0, 2000),
    addons: addons.slice(0, 100),
  }
}
export type Portable = ReturnType<typeof snapshot>
export function backup(s: UserState) {
  return snapshot(s)
}
export function decodeBackup(raw: string): Portable {
  if (new TextEncoder().encode(raw).length > 2_000_000) throw Error('Fichier trop grand')
  const b = JSON.parse(raw)
  if (
    b?.format !== 'primio-settings-v1' ||
    !b.preferences ||
    ![b.home, b.collections, b.library, b.addons].every(Array.isArray)
  )
    throw Error('Format invalide')
  return snapshot({
    settings: { ...b.preferences, homeRows: b.home },
    collections: b.collections,
    library: b.library,
    addons: b.addons,
  })
}
export const sections = ['preferences', 'home', 'collections', 'addons'] as const
export type Part = (typeof sections)[number]
export function restore(s: UserState, b: Portable, parts: Part[]): UserState {
  const result = { ...s, settings: { ...s.settings } }
  if (parts.includes('preferences')) Object.assign(result.settings, b.preferences)
  if (parts.includes('home')) result.settings.homeRows = b.home
  if (parts.includes('collections')) {
    const library = new Map(s.library.map((m) => [collectionKey(m), m]))
    for (const m of b.library) if (!library.has(collectionKey(m))) library.set(collectionKey(m), m)
    result.library = [...library.values()]
    const folders = new Map((s.collections ?? []).map((c) => [c.id, c]))
    for (const c of b.collections) {
      const old = folders.get(c.id)
      if (!old) folders.set(c.id, c)
      else if (!old.rules)
        folders.set(c.id, { ...old, items: [...new Set([...old.items, ...c.items])] })
    }
    result.collections = [...folders.values()]
  }
  if (parts.includes('addons')) {
    const addons = new Map(s.addons.map((a) => [a.url, a]))
    for (const a of b.addons) if (!addons.has(a.url)) addons.set(a.url, a)
    result.addons = [...addons.values()]
  }
  if (
    result.library.length > 2000 ||
    (result.collections?.length ?? 0) > 50 ||
    result.addons.length > 100
  )
    throw Error('Capacité dépassée')
  return result
}
