import type { Addon, Meta } from './types'
import { catalogTargets, type CatalogTarget } from './catalog-pager'
import { canonicalGenre, genreLabel } from './genres'
import { t } from './i18n'
import { parseAddonMeta } from './addon-responses'

export function isLumio(a: Addon) {
  if (!a.enabled) return false
  try {
    return (
      /(^|\.)mylumio\.tv$/i.test(new URL(a.url).hostname) ||
      /(^|[.:_-])lumio([.:_-]|$)/i.test(a.manifest.id) ||
      /^Lumio(?:\s|$)/i.test(a.manifest.name)
    )
  } catch {
    return false
  }
}

export type LumioLine = {
  label: string
  body: { cat?: string; ids?: ['movie' | 'series', number][]; kind?: 'films' | 'series' }
}

export type Folder = {
  family?: string
  image?: string
  portrait?: boolean
  lines?: LumioLine[]
  label: string
  id?: string
  children?: Folder[]
  targets?: CatalogTarget[]
  genre?: string
  items?: Meta[]
  facet?: boolean
}

// Group matching movie / series entries without putting install URLs into row IDs.
export function lumioFolders(addon: Addon): Folder[] {
  if (!isLumio(addon)) return []
  const folders: Folder[] = []
  const targets = catalogTargets([addon], 'all', 'all', '')
  for (const target of catalogTargets([addon], 'all', 'all', '', false, '', true)) {
    const { catalog: c } = target
    if (!['movie', 'series', 'anime'].includes(c.type)) continue
    const name = c.name?.trim().slice(0, 200) || t('Catalogue')
    const required = c.extra?.filter((x) => x.isRequired) ?? []
    if (required.some((x) => x.name !== 'genre')) continue
    const parts = name.split(/\s+(?:·|›|—|–|\||>)\s+/)
    if (parts.length > 4) parts.splice(3, parts.length - 3, parts.slice(3).join(' · '))
    let list = folders
    const branch = (label: string) => {
      let node = list.find((x) => x.label === label && x.children)
      if (!node) list.push((node = { label, children: [] }))
      return node.children!
    }
    for (const part of parts.slice(0, -1)) list = branch(part)
    const add = (name: string, genre?: string) => {
      let node = list.find((x) => x.label === name && x.targets && x.genre === genre)
      if (!node) list.push((node = { label: name, targets: [], genre }))
      if (!node.targets!.some((t) => t.catalog.id === c.id && t.catalog.type === c.type))
        node.targets!.push(target)
    }
    const label = parts.at(-1)!
    if (!required.length) add(label)
    else {
      const options = required[0].options
      if (!options?.length) continue
      list = branch(label)
      for (const value of options) if (value.trim()) add(genreLabel(value), value)
    }
  }
  const eligible = targets.filter(
    (t) => ['movie', 'series', 'anime'].includes(t.catalog.type) && t.catalog.showInHome !== false,
  )
  if (eligible.length)
    folders.unshift({ label: t('Parcourir par thème'), facet: true, targets: eligible })
  return folders
}

// These categories describe the results actually supplied by this profile.
// No metadata searches or account-wide library reads are needed to create them.
export function lumioThemes(items: Meta[]): Folder[] {
  const groups: Folder[] = []
  const classifiers: [string, (m: Meta) => string[]][] = [
    [t('Genres'), (m) => (m.genres ?? []).map((g) => genreLabel(canonicalGenre(g)))],
    [t('Sagas'), (m) => (m.universe ? [m.universe] : [])],
    [
      t('Décennies'),
      (m) => {
        const y = m.releaseInfo?.match(/\b(18\d|19\d|20\d)\d\b/)
        return y ? [y[1] + '0'] : []
      },
    ],
    [t('Réalisateurs'), (m) => m.director ?? []],
    [t('Acteurs'), (m) => m.cast ?? []],
  ]
  for (const [label, classify] of classifiers) {
    const map = new Map<string, Map<string, Meta>>()
    for (const m of items)
      for (const v of classify(m).slice(0, 20)) {
        const key = v.trim().slice(0, 90)
        if (!key) continue
        if (!map.has(key)) map.set(key, new Map())
        map.get(key)!.set(m.type + ':' + m.id, m)
      }
    const children = [...map]
      .map(([label, entries]) => ({ label, items: [...entries.values()] }))
      .sort((a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label))
    if (children.length) groups.push({ label, children })
  }
  return groups
}

export type LumioSession = { server: string; user: string; token: string; device: string }
type Member = { id: string; label: string; folder: boolean; meta?: Meta; image: boolean }
const object = (o: unknown): o is Record<string, unknown> =>
  !!o && typeof o === 'object' && !Array.isArray(o)
const validId = (v: unknown): v is string =>
  typeof v === 'string' && /^[\w.:-]{1,512}$/.test(v) && v !== '.' && v !== '..'
export function lumioMember(item: unknown): Member | undefined {
  if (!object(item) || !validId(item.Id) || typeof item.Name !== 'string' || !item.Name.trim())
    return
  const label = item.Name.trim().slice(0, 240)
  const type = item.Type === 'Movie' ? 'movie' : item.Type === 'Series' ? 'series' : ''
  const image = !object(item.ImageTags) || !!item.ImageTags.Primary
  if (!type) {
    if (
      item.IsFolder !== true &&
      !['BoxSet', 'CollectionFolder', 'UserView', 'Folder', 'Playlist'].includes(String(item.Type))
    )
      return
    return { id: item.Id, label, folder: true, image }
  }
  const ids = object(item.ProviderIds) ? item.ProviderIds : {}
  const imdb = ids.Imdb ?? ids.IMDB ?? ids.imdb ?? item.Id
  const tmdb = ids.Tmdb ?? ids.TMDB ?? ids.tmdb
  const id =
    typeof imdb === 'string' && /^tt\d{5,12}$/.test(imdb)
      ? imdb
      : /^\d{1,12}$/.test(String(tmdb))
        ? 'tmdb:' + tmdb
        : /^tmdb:\d{1,12}$/.test(item.Id)
          ? item.Id
          : undefined
  const meta = id
    ? parseAddonMeta({
        id,
        type,
        name: label,
        description: item.Overview,
        genres: item.Genres,
        releaseInfo:
          typeof item.ProductionYear === 'number' ? String(item.ProductionYear) : undefined,
        ageRating: item.OfficialRating,
      })
    : null
  return { id: item.Id, label, folder: false, meta: meta ?? undefined, image }
}
export function lumioPage(data: unknown, start: number) {
  if (!object(data) || !Array.isArray(data.Items)) throw Error('Invalid collection')
  const rows = data.Items.flatMap((item) => lumioMember(item) ?? [])
  const next = start + data.Items.length
  const more =
    typeof data.TotalRecordCount === 'number'
      ? next < data.TotalRecordCount
      : data.Items.length === 48
  return { rows, next: more && next > start ? next : undefined }
}

const familyIds = new Set([
  'plateformes',
  'genres',
  'sagas',
  'decennies',
  'realisateurs',
  'acteurs',
  'studios',
  'palmares',
])
const label = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 160) : '')
const tileImage = (v: unknown) =>
  typeof v === 'string' &&
  v.length <= 512 &&
  /^https:\/\/mylumio\.tv\/api\/moteur\/v\/[\w-]+\/static\/assets\/(?:[\w-]+\/)+vignette\.webp$/.test(
    v,
  )
    ? v
    : undefined
const catalogId = (v: unknown) =>
  typeof v === 'string' && /^lc\.[\w.-]{1,147}$/.test(v) ? v : undefined

export function publicLumio(addon: Addon) {
  return isLumio(addon) && new URL(addon.url).origin === 'https://mylumio.tv'
}

function parseLine(value: unknown): LumioLine[] {
  if (!object(value) || !label(value.nom) || !object(value.d) || !object(value.d.src)) return []
  const { cat, liste } = value.d.src
  const body: LumioLine['body'] = {}
  if (value.d.contenu === 'films' || value.d.contenu === 'series') body.kind = value.d.contenu
  if (catalogId(cat)) body.cat = catalogId(cat)
  else if (
    object(liste) &&
    liste.de === 'fige' &&
    Array.isArray(liste.ids) &&
    liste.ids.length &&
    liste.ids.length <= 150 &&
    liste.ids.every(
      (v) =>
        Array.isArray(v) &&
        v.length === 2 &&
        (v[0] === 'movie' || v[0] === 'series') &&
        Number.isSafeInteger(v[1]) &&
        v[1] > 0 &&
        v[1] <= 9_999_999_999,
    )
  )
    body.ids = liste.ids
  else return []
  return [{ label: label(value.nom), body }]
}

function lumioTiles(group: Record<string, unknown>, summary: boolean): Folder[] {
  if (!Array.isArray(group.tuiles)) return []
  const tiles = new Map<string, Folder>()
  for (const t of group.tuiles.slice(0, 400)) {
    if (!object(t) || !validId(t.id) || !label(t.nom)) continue
    const lines: LumioLine[] =
      summary && catalogId(t.cat)
        ? [{ label: label(t.nom), body: { cat: catalogId(t.cat) } }]
        : Array.isArray(t.lignes)
          ? t.lignes.slice(0, 100).flatMap(parseLine)
          : []
    if (lines.length)
      tiles.set(t.id, {
        label: label(t.nom),
        image: tileImage(t.image),
        portrait: group.large === false,
        lines,
      })
  }
  return [...tiles.values()]
}

export function lumioLibrary(data: unknown): Folder[] {
  if (!object(data) || !Array.isArray(data.collections)) throw Error('Invalid Lumio library')
  const groups = new Map<string, Folder>()
  for (const group of data.collections.slice(0, 32)) {
    if (!object(group) || !validId(group.id) || !familyIds.has(group.id) || !label(group.nom))
      continue
    const children = lumioTiles(group, true)
    groups.set(group.id, {
      family: group.id,
      label: label(group.nom),
      image: tileImage(group.image) || children[0]?.image,
      children,
    })
  }
  if (!groups.size) throw Error('Empty Lumio library')
  return [...groups.values()]
}

export function lumioCollection(data: unknown): Folder[] {
  const tiles = object(data) ? lumioTiles(data, false) : []
  if (!tiles.length) throw Error('Invalid Lumio collection')
  return tiles
}

export function lumioTitles(data: unknown): Meta[] {
  const row = object(data) && Array.isArray(data.lignes) ? data.lignes[0] : undefined
  if (!object(row) || row.erreur || !Array.isArray(row.metas)) throw Error('Invalid Lumio titles')
  const titles = new Map<string, Meta>()
  for (const raw of row.metas.slice(0, 100)) {
    const meta = parseAddonMeta(raw)
    if (
      !meta ||
      !['movie', 'series', 'anime'].includes(meta.type) ||
      !/^(?:tt\d{5,12}|(?:tmdb|tvdb|kitsu):\d{1,12})$/.test(meta.id)
    )
      continue
    titles.set(meta.type + ':' + meta.id, meta)
  }
  return [...titles.values()]
}
