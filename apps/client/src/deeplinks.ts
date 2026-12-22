import { t } from './i18n'
import { manifestUrl } from './addons'
export function parseDeepLink(
  input: string,
): { kind: 'party'; code: string } | { kind: 'circle'; code: string } | { kind: 'addon'; url: string } | { kind: 'meta'; type: string; id: string } | { kind: 'integrations' } | { kind: 'plugin'; id: string } {
  if (input.length > 8192) throw Error(t('Lien trop long.'))
  const u = new URL(input)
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
    const [type, id, ...rest] = u.pathname.slice(1).split('/').map(decodeURIComponent)
    if (rest.length || !['movie', 'series', 'anime'].includes(type) || !id || id.length > 256)
      throw Error(t('Fiche invalide.'))
    return { kind: 'meta', type, id }
  }
  if (u.protocol === 'primio:' && u.hostname === 'addon') {
    const url = u.searchParams.get('url')
    if (!url) throw Error(t('Manifeste manquant.'))
    return { kind: 'addon', url: manifestUrl(url) }
  }
  return { kind: 'addon', url: manifestUrl(input.replace(/^(primio|stremio):/, 'https:')) }
}
