import { t } from './i18n'
import { manifestUrl } from './addons'
import { decodeSharedCollection, type SharedCollection } from './collection-share'
const detailTypes = ['movie', 'series', 'anime']
export type CollectionDeepLink = {
  kind: 'collection'
  collection: SharedCollection
  id: string
  type: string
}
function collectionLink(collection: SharedCollection): CollectionDeepLink {
  const link: CollectionDeepLink = { kind: 'collection', collection, id: '', type: 'collection' }
  Object.defineProperty(link, 'id', { enumerable: false })
  Object.defineProperty(link, 'type', { enumerable: false })
  return link
}
function detailFromPath(path: string): { kind: 'meta'; type: string; id: string } {
  let parts: string[]
  try {
    parts = path.split('/').map(decodeURIComponent)
  } catch {
    throw Error(t('Fiche invalide.'))
  }
  const [type, id, ...rest] = parts
  if (rest.length || !detailTypes.includes(type) || !id || id.length > 256)
    throw Error(t('Fiche invalide.'))
  return { kind: 'meta', type, id }
}
export function detailShareUrl(meta: { type: string; id: string }) {
  if (!detailTypes.includes(meta.type) || !meta.id || meta.id.length > 256)
    throw Error(t('Fiche invalide.'))
  return (
    'https://primio.azks.fr/watch#detail/' +
    encodeURIComponent(meta.type) +
    '/' +
    encodeURIComponent(meta.id)
  )
}
export function parseDeepLink(
  input: string,
):
  | { kind: 'party'; code: string }
  | { kind: 'circle'; code: string }
  | { kind: 'addon'; url: string }
  | { kind: 'meta'; type: string; id: string }
  | CollectionDeepLink
  | { kind: 'integrations' }
  | { kind: 'plugin'; id: string } {
  if (input.length > 8192) throw Error(t('Lien trop long.'))
  const u = new URL(input)
  if (u.protocol === 'https:') {
    const detailHash = u.hash === '#detail' || u.hash.startsWith('#detail/')
    const collectionHash = u.hash === '#collection' || u.hash.startsWith('#collection/')
    if (
      u.hostname !== 'primio.azks.fr' ||
      u.port ||
      u.pathname !== '/watch' ||
      u.search ||
      u.username ||
      u.password ||
      !(detailHash || collectionHash)
    )
      throw Error(t('Lien non pris en charge.'))
    if (collectionHash)
      return collectionLink(
        decodeSharedCollection(
          u.hash === '#collection' ? '' : u.hash.slice('#collection/'.length),
        ),
      )
    return detailFromPath(u.hash === '#detail' ? '' : u.hash.slice('#detail/'.length))
  }
  if (!['stremio:', 'primio:'].includes(u.protocol) || u.username || u.password)
    throw Error(t('Lien non pris en charge.'))
  if (u.protocol === 'primio:' && u.hostname === 'party') {
    if (!/^primio:\/\/party\/[a-zA-Z0-9_-]{16}$/.test(input)) throw Error(t('Lien non pris en charge.'))
    return { kind:'party', code:u.pathname.slice(1) }
  }
  if (u.protocol === 'primio:' && u.hostname === 'circle') {
    if (!/^primio:\/\/circle\/[a-zA-Z0-9_-]{24}$/.test(input)) throw Error(t('Lien non pris en charge.'))
    return { kind:'circle', code:u.pathname.slice(1) }
  }
  if (u.protocol === 'primio:' && u.hostname === 'integrations' && !u.search && !u.hash && ['', '/'].includes(u.pathname)) return { kind: 'integrations' }
  if (u.protocol === 'primio:' && u.hostname === 'plugin') {
    if (!/^primio:\/\/plugin\/[a-z0-9]+([.-][a-z0-9]+)+$/.test(input) || u.pathname.length > 101)
      throw Error(t('Lien non pris en charge.'))
    return { kind: 'plugin', id: u.pathname.slice(1) }
  }
  if (u.protocol === 'primio:' && u.hostname === 'detail') {
    return detailFromPath(u.pathname.slice(1))
  }
  if (u.protocol === 'primio:' && u.hostname === 'collection') {
    if (u.search || u.hash) throw Error(t('Lien non pris en charge.'))
    return collectionLink(decodeSharedCollection(u.pathname.slice(1)))
  }
  if (u.protocol === 'primio:' && u.hostname === 'addon') {
    const url = u.searchParams.get('url')
    if (!url) throw Error(t('Manifeste manquant.'))
    return { kind: 'addon', url: manifestUrl(url) }
  }
  return { kind: 'addon', url: manifestUrl(input.replace(/^(primio|stremio):/, 'https:')) }
}
