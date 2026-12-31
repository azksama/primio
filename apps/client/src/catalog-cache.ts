import { parseAddonMeta } from './addon-responses'
import { changeLocal, loadLocal } from './local-scope'
import { opaqueId } from './source-identity'
import type { Meta } from './types'

type Page = { id: string; at: number; count: number; items: Meta[] }
type Queue = {
  scope: string
  pages: Map<string, Page>
  timer?: ReturnType<typeof setTimeout>
  read?: Promise<Page[] | undefined>
}
const week = 7 * 86400000
let current: Queue | undefined
const encoder = new TextEncoder()

// Store sanitized, finite pages, never the manifest URL, search query or stream data.
// Debounce disk writes across shelves. A miss or a storage error cannot block the UI.
export function setCatalogScope(scope?: string) {
  const key = scope ?? ''
  if (current?.scope === key) return
  if (current) void flushPages(current)
  current = key ? { scope: key, pages: new Map() } : undefined
}
export function purgeCatalogBuffer() {
  if (!current) return
  clearTimeout(current.timer)
  current.pages.clear()
  current = { scope: current.scope, pages: new Map() }
}
export async function flushPages(queue = current) {
  if (!queue || !queue.pages.size) return
  clearTimeout(queue.timer)
  queue.timer = undefined
  const updates = new Map(queue.pages)
  queue.pages.clear()
  queue.read = undefined
  await changeLocal<Page[]>('catalogPages', queue.scope, (previous) => {
    const candidates = [...updates.values()].reverse()
    if (Array.isArray(previous))
      for (const old of previous) if (!updates.has(old?.id)) candidates.push(old)
    const saved: Page[] = []
    let remaining = 880_000
    for (const page of candidates) {
      if (!page || page.at < Date.now() - week || !page.items?.length) continue
      const size = encoder.encode(JSON.stringify(page)).length + 1
      if (size > remaining) continue
      remaining -= size
      saved.push(page)
      if (saved.length >= 28) break
    }
    return saved.length ? saved : undefined
  }).catch(() => {})
}

// All offline shelves for this scope live in the same encrypted value. Never
// retain its contents across writes, profile changes, or failed reads.
function storedPages(queue: Queue) {
  if (queue.read) return queue.read
  const request = loadLocal<Page[]>('catalogPages', queue.scope).finally(() => {
    if (queue.read === request) queue.read = undefined
  })
  queue.read = request
  return request
}

export function catalogSlot(rawKey: string, search: boolean) {
  if (!current || search) return
  const queue = current
  const id = opaqueId(rawKey)
  return {
    save(items: Meta[] & { receivedCount?: number }) {
      if (queue !== current || items.length > 150) return
      const compact = items.map(({ videos, trailers, trailerStreams, ...m }) => ({
        ...m,
        description: m.description?.slice(0, 320),
        cast: m.cast?.slice(0, 10),
      }))
      if (JSON.stringify(compact).length > 300000) return
      queue.pages.set(id, {
        id,
        items: compact,
        at: Date.now(),
        count: items.receivedCount ?? items.length,
      })
      if (!queue.timer) queue.timer = setTimeout(() => void flushPages(queue), 950)
    },
    async read() {
      if (queue !== current) return
      const page = queue.pages.get(id) ?? (await storedPages(queue))?.find((p) => p?.id === id)
      if (
        queue !== current ||
        !page ||
        !(page.at <= Date.now() && page.at > Date.now() - week) ||
        !Array.isArray(page.items) ||
        !Number.isSafeInteger(page.count) ||
        page.count < page.items.length ||
        page.items.length > 150 ||
        !page.items.length
      )
        return
      const items = page.items.flatMap((item) => parseAddonMeta(item) ?? [])
      if (items.length !== page.items.length) return
      return Object.defineProperties(items, {
        receivedCount: { value: page.count },
        stale: { value: true },
      })
    },
  }
}
