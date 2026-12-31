import { opaqueId } from './source-identity'
export interface Channel {
  id: string
  guide: string
  name: string
  group: string
  url: string
}
export interface Programme {
  channel: string
  start: number
  end: number
  name: string
}
export type LiveData = {
  channels: Channel[]
  favorites: string[]
  programmes: Programme[]
  reminders: string[]
}
export const emptyGuide = (): LiveData => ({
  channels: [],
  favorites: [],
  programmes: [],
  reminders: [],
})
export const reminderId = (p: Programme) => JSON.stringify([p.channel, p.start])
const clean = (value: string) =>
  value
    .replace(/[\u0000-\u001f]/g, ' ')
    .trim()
    .slice(0, 160)
export function parsePlaylist(raw: string): Channel[] {
  if (raw.length > 4_000_000 || !raw.trimStart().startsWith('#EXTM3U')) throw Error()
  const channels = new Map<string, Channel>()
  let meta = ''
  for (const line of raw.split(/\r?\n/)) {
    const value = line.trim()
    if (value.startsWith('#EXTINF:')) meta = value.slice(0, 2048)
    if (!meta || !value || value.startsWith('#')) continue
    const info = meta
    meta = ''
    if (value.length > 4096 || !/^https?:\/\//i.test(value) || /[\s\\|]/.test(value)) continue
    try {
      const url = new URL(value)
      if (
        url.username ||
        url.password ||
        url.hash ||
        /^(?:localhost|.*\.localhost|.*\.local|127\.|0\.|10\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[)/i.test(
          url.hostname,
        )
      )
        continue
      const attrs = new Map(
        [...info.matchAll(/([\w-]+)\s*=\s*"([^"]*)"/g)].map((m) => [
          m[1].toLowerCase(),
          clean(m[2]),
        ]),
      )
      const name =
        clean(
          info
            .replace(/"[^"]*"/g, '')
            .split(',')
            .slice(1)
            .join(','),
        ) || attrs.get('tvg-name')
      if (!name || name.includes('://')) continue
      const guide = attrs.get('tvg-id') || name,
        group = attrs.get('group-title') || ''
      const id = opaqueId(JSON.stringify([guide, group, name]))
      channels.set(id, { id, name, guide, group, url: url.href })
    } catch {
      continue
    }
  }
  if (!channels.size || channels.size > 4000) throw Error()
  return [...channels.values()]
}
export function xmlTime(text: string) {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?\s*(?:([+-])(\d\d)(\d\d)|UTC|GMT|Z)?$/.exec(
    text.trim(),
  )
  if (!m) return NaN
  const zone = m[7] ? (m[7] === '-' ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9])) : 0
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], Number(m[6] || 0)) - zone * 60000
}
export function parseEpg(raw: string, channels: Channel[], now = Date.now()): Programme[] {
  if (raw.length > 16_000_000 || /<!ENTITY/i.test(raw)) throw Error()
  const safe = raw.replace(/<!DOCTYPE\s+tv(?:\s+SYSTEM\s+["'][^"']*["'])?\s*>/i, '')
  if (/<!DOCTYPE/i.test(safe)) throw Error()
  const xml = new DOMParser().parseFromString(safe, 'application/xml')
  if (xml.documentElement.nodeName !== 'tv' || xml.querySelector('parsererror')) throw Error()
  const ids = new Map<string, string[]>()
  for (const c of channels) ids.set(c.guide, [...(ids.get(c.guide) ?? []), c.id])
  for (const node of Array.from(xml.querySelectorAll('channel'))) {
    const key = node.getAttribute('id') ?? '',
      name = node.querySelector('display-name')?.textContent?.trim()
    if (!ids.has(key) && name && ids.has(name)) ids.set(key, ids.get(name)!)
  }
  const slots = new Map<string, Programme>()
  for (const node of Array.from(xml.querySelectorAll('programme'))) {
    const matched = ids.get(node.getAttribute('channel') ?? '')
    if (!matched) continue
    const start = xmlTime(node.getAttribute('start') ?? ''),
      end = xmlTime(node.getAttribute('stop') ?? '')
    if (!(end > now && end > start && start < now + 48 * 3600000)) continue
    const name = clean(node.querySelector('title')?.textContent ?? '')
    if (!name) continue
    for (const channel of matched) {
      const slot = { name, start, end, channel }
      slots.set(reminderId(slot), slot)
      if (slots.size > 80000) throw Error()
    }
  }
  if (!slots.size) throw Error()
  return [...slots.values()].sort((a, b) => a.start - b.start).slice(0, 6200)
}
export function currentGuide(items: Programme[], now: number) {
  const rows = new Map<string, { current?: Programme; next?: Programme }>()
  for (const p of items) {
    if (p.end <= now) continue
    const row = rows.get(p.channel) ?? {}
    if (p.start <= now) row.current = p
    else if (!row.next) row.next = p
    rows.set(p.channel, row)
  }
  return rows
}
