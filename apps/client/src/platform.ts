import { t } from './i18n'
import { invoke, isTauri } from '@tauri-apps/api/core'
export const API = 'https://primio-api.azks.fr'
declare const __PRIMIO_ANDROID__: boolean
export const androidBuild = typeof __PRIMIO_ANDROID__ !== 'undefined' && __PRIMIO_ANDROID__
// Android WebViews can request a desktop user agent, particularly on tablets.
export const isAndroid = () => androidBuild || (isTauri() && /Android/i.test(navigator.userAgent))
export const isDesktop = () => !androidBuild && isTauri() && !isAndroid()
export function openingPolicy() {
  return invoke<{ play: boolean; sound: boolean; tablet?: boolean }>('opening_policy')
}
export function scrollToTop() {
  if (isDesktop()) document.querySelector('.page-slide')?.scrollTo(0, 0)
  else window.scrollTo(0, 0)
}
const memory = new Map<string, string>()
const writes = new Map<string, Promise<void>>()
export async function readSecure(key: string): Promise<string | null> {
  await writes.get(key)?.catch(() => {})
  if (isTauri()) return invoke('secure_read', { key })
  return memory.get(key) ?? null
}
export async function writeSecure(key: string, value: string): Promise<void> {
  // Native writes can complete out of order. Preserve call order for each key,
  // including after a failed write, while unrelated keys remain independent.
  const write = (writes.get(key) ?? Promise.resolve()).catch(() => {}).then(async () => {
    if (isTauri()) await invoke('secure_write', { key, value })
    else memory.set(key, value)
  })
  writes.set(key, write)
  const cleanup = () => { if (writes.get(key) === write) writes.delete(key) }
  void write.then(cleanup, cleanup)
  return write
}
export async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  token?: string,
): Promise<T> {
  if (isTauri())
    return invoke('api_request', { path, method, body: body ?? null, token: token ?? null })
  const r = await fetch(API + '/api/v1' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  })
  const data = r.status === 204 ? null : await r.json()
  if (!r.ok)
    throw Object.assign(
      Error(data?.errors?.[0]?.message ?? data?.message ?? t('La requête a échoué.')),
      { status: r.status, data },
    )
  return data
}
export async function openLink(url: string) {
  if (!url.startsWith('https://')) throw Error(t('Lien HTTPS requis.'))
  if (isTauri()) await invoke('open_link', { url })
  else window.open(url, '_blank', 'noopener,noreferrer')
}
