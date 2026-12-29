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

export type Folder = {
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
