import { purgeCatalogBuffer } from './catalog-cache'
import { clearSnapshots,localOwner,type Owner } from './local-scope'
import { parseAddonMeta } from './addon-responses'
import { clearMetadataCache, metadataKey, usableDetail } from './addons'
import { detailMembers, mergeSeasons } from './anime-seasons'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { readSecure, writeSecure } from './platform'
import type { Addon, Meta } from './types'

export const DETAIL_TTL = 3 * 24 * 60 * 60 * 1000
const encoder = new TextEncoder()
const pending = new Map<string, Promise<void>>()
const reads = new Map<string, Promise<Page[]>>()
let generation = 0
let clearing: Promise<void> | undefined

export async function detailCacheSize() {
  await clearing
  await Promise.all(pending.values())
  let size = 0
  for(const key of ['catalogPages','homeSnapshot'])size+=encoder.encode(await readSecure(key)??'').length
  if (isTauri()) return size+await invoke<number>('detail_cache', { clear: false })
  for (const suffix of '0123456789abcdef') {
    size += encoder.encode(await readSecure('detailCache_' + suffix) ?? '').length
  }
  return size
}

export function clearDetailCache() {
  if (clearing) return clearing
  generation++
  reads.clear()
  clearMetadataCache({ keepCatalogSubscribers: true })
  purgeCatalogBuffer()
  clearing = (async () => {
    await Promise.all(pending.values())
    await clearSnapshots()
    if (isTauri()) await invoke('detail_cache', { clear: true })
    else for (const suffix of '0123456789abcdef') await writeSecure('detailCache_' + suffix, '')
  })().finally(() => { clearing = undefined })
  return clearing
}

type Page = Owner & { key: string; at: number; members: Meta[] }

// Leave other profiles, earlier untagged cache entries and unrecognised data
// untouched. A slot acquired before deletion may not repopulate these pages.
export async function removeDetailPages(keep:(page:Owner)=>boolean,read=readSecure,write=writeSecure) {
  while(clearing) await clearing
  generation++
  reads.clear()
  clearing=(async()=>{
    await Promise.all(pending.values())
    for(const suffix of '0123456789abcdef'){
      const name='detailCache_'+suffix
      const raw=await read(name)
      if(!raw)continue
      let pages:unknown
      try{pages=JSON.parse(raw)}catch{continue}
      if(!Array.isArray(pages))continue
      const next=pages.filter(item=>!item||keep(item))
      if(next.length!==pages.length)await write(name,JSON.stringify(next))
    }
  })().finally(()=>{clearing=undefined})
  return clearing
}

// Native storage is encrypted and limited to 2 MB per value. Split by key to
// avoid rewriting the entire cache whenever one title is opened.
async function pages(file: string): Promise<Page[]> {
  const raw = await readSecure(file)
  if (!raw) return []
  try {
    const data: unknown = JSON.parse(raw)
    if (Array.isArray(data))
      return data.filter(
        (p) =>
          typeof p?.key === 'string' &&
          Number.isFinite(p.at) &&
          p.at <= Date.now() &&
          Array.isArray(p.members) &&
          p.members.length > 0 &&
          p.members.length <= 16,
      )
  } catch {
    /* An unreadable snapshot is a cache miss. */
  }
  return []
}

// A prefetch and the visible detail can open the same encrypted file together.
// Share the read and JSON parse only. Each caller still gets its own sanitized copy.
function readPages(file: string) {
  const pendingRead = reads.get(file)
  if (pendingRead) return pendingRead
  const request = pages(file).finally(() => {
    if (reads.get(file) === request) reads.delete(file)
  })
  reads.set(file, request)
  return request
}

export async function detailSlot(addons: Addon[], seed: Meta, scope: string) {
  const epoch = generation
  await clearing
  const input = JSON.stringify([1, scope, metadataKey(addons, seed)])
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input))
  const key = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  const file = 'detailCache_' + key[0]
  return {
    async read() {
      await pending.get(file)
      if (epoch !== generation) return
      const page = (await readPages(file)).find((p) => p.key === key)
      if (epoch !== generation || !page) return
      const members = page.members.flatMap((m) => {
        const parsed = parseAddonMeta(m)
        return parsed && usableDetail(parsed) ? [parsed] : []
      })
      if (members.length !== page.members.length) return
      // Reconstruct each episode's original title and ID for playback.
      const detail = members.length === 1 ? members[0] : mergeSeasons(members)
      if (detail) return { detail, fresh: Date.now() - page.at < DETAIL_TTL }
    },
    async save(detail: Meta) {
      if (epoch !== generation) return
      if (detail.metadataStatus === 'unavailable' || !usableDetail(detail)) return
      const originals = detailMembers(detail)
      const members = originals.flatMap((m) => {
        const parsed = parseAddonMeta(m)
        return parsed && usableDetail(parsed) ? [parsed] : []
      })
      if (members.length !== originals.length) return
      const snapshot: Page = { key, ...localOwner(scope), at: Date.now(), members }
      // Serialize read-modify-write per file, including simultaneous selections.
      const job = (pending.get(file) ?? Promise.resolve())
        .then(async () => {
          const retained = (await pages(file)).filter(
            (p) => p.key !== key && Date.now() - p.at < DETAIL_TTL,
          )
          const list = [snapshot, ...retained.slice(0, 11)]
          let data = JSON.stringify(list)
          while (encoder.encode(data).byteLength > 1_900_000) {
            if (list.length === 1) return
            list.pop()
            data = JSON.stringify(list)
          }
          await writeSecure(file, data)
          reads.delete(file)
        })
        .catch(() => {
          /* Storage failures must not interrupt playback. */
        })
      pending.set(file, job)
      await job
      if (pending.get(file) === job) pending.delete(file)
    },
  }
}
