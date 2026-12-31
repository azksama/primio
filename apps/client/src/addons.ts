import { clearIdentities } from './source-identity'
import { catalogSlot } from './catalog-cache'
import { addonQueue, cancelled, higherPriority, type Lane } from './addon-queue'
import { correctAnimeDates } from './anime-dates'
import { parseAddonMeta, parseAddonStream, parseAddonSubtitles, validManifest } from './addon-responses'
import { isAnime } from './preferences'
const animeIds = new Set<string>()
const classify = (meta: Meta): Meta => {
  const key = JSON.stringify([meta.type, meta.id])
  if (isAnime(meta)) {
    if (animeIds.size >= 5000) animeIds.clear()
    animeIds.add(key)
  }
  return animeIds.has(key) ? { ...meta, category: 'anime' } : meta
}
import { t } from './i18n'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Addon, Manifest, Meta, Resource, Stream, Subtitle } from './types'
export function manifestUrl(input: string): string {
  const url = new URL(input.trim().replace(/^stremio:\/\//i, 'https://'))
  if (url.protocol !== 'https:' || url.username || url.password)
    throw Error(t('Utilisez un lien de manifeste HTTPS.'))
  url.hash = ''
  url.search = ''
  if (!url.pathname.endsWith('/manifest.json'))
    url.pathname = url.pathname.replace(/\/$/, '') + '/manifest.json'
  return url.href
}
export function json<T>(url: string, lane:Lane='detail',signal?:AbortSignal): Promise<T> {
  const host=new URL(url).origin
  return addonQueue.schedule(host,lane,()=>readJson<T>(url,signal),signal)
}
async function readJson<T>(url:string,signal?:AbortSignal):Promise<T> {
  if(isTauri()){
    if(!signal)return invoke<T>('fetch_json',{url})
    const requestId=crypto.randomUUID()
    // Release the queue slot as soon as the bridge accepts cancellation. A
    // delayed IPC response must not stall the user's next search.
    return new Promise<T>((resolve, reject) => {
      const cancel = () => {
        void invoke('cancel_fetch', {requestId}).then(
          () => reject(cancelled()), () => reject(cancelled()),
        )
      }
      signal.addEventListener('abort',cancel,{once:true})
      invoke<T>('fetch_json',{url,requestId})
        .then(resolve,reject)
        .finally(()=>signal.removeEventListener('abort',cancel))
    })
  }
  const timeout=AbortSignal.timeout(15000)
  const response = await fetch(url, {
    signal: signal ? AbortSignal.any([signal,timeout]) : timeout,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  })
  if (!response.ok) throw Error(t('Le fournisseur ne répond pas (') + response.status + ').')
  const text = await response.text()
  if (text.length > 5_000_000) throw Error(t('Réponse trop volumineuse.'))
  return JSON.parse(text)
}
export async function inspectAddon(input: string): Promise<Addon> {
  const url = manifestUrl(input),
    m = await json<Manifest>(url)
  if (!validManifest(m))
    throw Error(t('Ce lien ne contient pas un manifeste Stremio valide.'))
  return { url, manifest: m, enabled: true }
}
export function supports(a: Addon, resource: Resource, type: string, id?: string): boolean {
  if (!a.enabled || !a.manifest.types.includes(type)) return false
  return a.manifest.resources.some((r) => {
    if (typeof r === 'string')
      return (
        r === resource &&
        (!id ||
          !a.manifest.idPrefixes?.length ||
          a.manifest.idPrefixes.some((p) => id.startsWith(p)))
      )
    return (
      r.name === resource &&
      (!r.types?.length || r.types.includes(type)) &&
      (!id || !r.idPrefixes?.length || r.idPrefixes.some((p) => id.startsWith(p)))
    )
  })
}
export function resourceUrl(
  a: Pick<Addon, 'url'>,
  r: Resource,
  type: string,
  id: string,
  extra?: Record<string, string>,
): string {
  const base = a.url.slice(0, -'/manifest.json'.length)
  const suffix =
    extra && Object.keys(extra).length
      ? '/' +
        Object.entries(extra)
          .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v))
          .join('&')
      : ''
  return (
    base +
    '/' +
    r +
    '/' +
    encodeURIComponent(type) +
    '/' +
    encodeURIComponent(id) +
    suffix +
    '.json'
  )
}
export type CatalogPage = Meta[] & { receivedCount?: number; stale?:boolean }
// Home, discovery and the Lumio shelf often open the same page in succession.
// Keep only brief, non-search previews in the current client context.
const recentPages = new Map<string, { at: number; items: CatalogPage }>()
type SharedRead<T> = { request: Promise<T>; controller: AbortController; readers: number }
type CatalogRead = SharedRead<CatalogPage>
function subscribe<T>(read: SharedRead<T>, signal: AbortSignal | undefined, drop: () => void) {
  // One consumer leaving must not cancel another view's in-flight result.
  read.readers++
  return new Promise<T>((resolve, reject) => {
    let attached = true
    const leave = () => {
      if (!attached) return
      attached = false
      signal?.removeEventListener('abort', cancel)
      read.readers--
    }
    const cancel = () => {
      leave()
      // A manual purge detaches a live read from the cache. Its last reader
      // still owns the transport, even if a replacement now occupies the key.
      if (!read.readers) {
        drop()
        read.controller.abort()
      }
      reject(cancelled())
    }
    if (signal?.aborted) cancel()
    else signal?.addEventListener('abort', cancel, { once: true })
    read.request.then(
      (value) => { leave(); resolve(value) },
      (error) => { leave(); reject(error) },
    )
  })
}


const catalogs = new Map<string, CatalogRead>()
let generation = 0
let catalogContext = 0
export async function catalog(a: Addon, type: string, id: string, extra?: Record<string, string>, reuseRecent = false, signal?:AbortSignal, lane?: Lane): Promise<CatalogPage> {
  const url = resourceUrl(a, 'catalog', type, id, extra)
  const key = JSON.stringify([url, false, a.enabled, a.manifest.version, a.manifest.types, a.manifest.idPrefixes, a.manifest.resources])
  if(signal?.aborted)throw cancelled()
  const searching = !!extra && 'search' in extra
  const recent = !searching && reuseRecent && recentPages.get(key)
  if (recent && Date.now() >= recent.at && Date.now() - recent.at < 60_000) return recent.items
  // Keep old transports reachable for a profile change after a manual purge.
  // Only the in-flight key changes; persisted page identifiers stay stable.
  const pendingKey = generation + ':' + key
  let entry = catalogs.get(pendingKey)
  if(!entry) {
    const controller=new AbortController(), context=catalogContext,epoch=generation
    const cache=catalogSlot(key,searching)
    const request=loadCatalog(url,epoch,context,controller.signal,lane??(searching?'search':'catalog')).then(items=>{
      if (!controller.signal.aborted && epoch === generation) {
        cache?.save(items)
        if (!searching) {
          recentPages.delete(key)
          if (items.length && items.length <= 150 && JSON.stringify(items).length <= 350_000)
            recentPages.set(key, { at: Date.now(), items })
          if (recentPages.size > 24) recentPages.delete(recentPages.keys().next().value!)
        }
      }
      return items
    },async error=>{
      if(context!==catalogContext)return []
      if(!controller.signal.aborted&&epoch===generation&&cache){
        const cached=await cache.read().catch(()=>undefined)
        if(context!==catalogContext)return []
        if(cached&&!controller.signal.aborted&&epoch===generation)return cached
      }
      throw error
    }).finally(() => {
      if (catalogs.get(pendingKey)?.controller === controller) catalogs.delete(pendingKey)
    })
    entry={request,controller,readers:0}
    catalogs.set(pendingKey, entry)
  } else if (lane === 'search' || (lane === undefined && searching)) {
    // Background season lookups use the search extra too. Only an interactive
    // subscriber should promote a queued lookup and occupy a reserved slot.
    addonQueue.promote(entry.controller.signal, 'search')
  }
  return subscribe(entry, signal, () => {
    if (catalogs.get(pendingKey) === entry) catalogs.delete(pendingKey)
  })
}

async function loadCatalog(url: string, epoch: number, context: number, signal:AbortSignal,lane:Lane): Promise<CatalogPage> {
  const result = await json<{ metas?: unknown }>(url,lane,signal)
  if (context !== catalogContext) return []
  if (!result || !Array.isArray(result.metas)) throw Error('Invalid catalog response')
  const metas = result.metas.flatMap(value => {
    const meta = parseAddonMeta(value)
    return meta ? [epoch === generation ? classify(meta) : meta] : []
  })
  // The anime recommendations and title views verify missing origin separately.
  // Never turn a single catalog into a blocking sequence of /meta reads.
  // Keep raw provider offsets when malformed entries were discarded.
  return Object.defineProperty(metas, 'receivedCount', { value: result.metas.length })
}
// An origin check and a detail may need the same response, but have different
// seeds, stopping criteria and cache lifetimes. Share only pending JSON reads
// for this exact title and provider configuration, never the derived metadata.
type ProviderReads = Map<string, SharedRead<unknown>>
function metadataReader(lane: Lane, signal: AbortSignal, pending: ProviderReads = new Map()) {
  const active = new Set<AbortSignal>()
  async function get<T>(url: string): Promise<T> {
    if (signal.aborted) throw cancelled()
    let read = pending.get(url)
    if (!read) {
      const controller = new AbortController()
      const request = json(url, lane, controller.signal).finally(() => {
        if (pending.get(url)?.controller === controller) pending.delete(url)
      })
      read = { request, controller, readers: 0 }
      pending.set(url, read)
    } else {
      addonQueue.promote(read.controller.signal, lane)
    }
    const transport = read.controller.signal
    active.add(transport)
    try {
      return await subscribe(read, signal, () => {
        if (pending.get(url) === read) pending.delete(url)
      }) as T
    } finally {
      active.delete(transport)
    }
  }
  return {
    pending,
    get,
    get lane() { return lane },
    promote(requested: Lane) {
      if (!higherPriority(requested, lane)) return
      lane = requested
      for (const transport of active) addonQueue.promote(transport, lane)
    },
  }
}

async function datedMetadata(meta: Meta, reader: ReturnType<typeof metadataReader>): Promise<Meta> {
  meta = classify(meta)
  if (!meta.videos?.length) return meta
  if (!/^kitsu:\d+$/.test(meta.id))
    return meta.category === 'anime' ? correctAnimeDates(meta, new Map()) : meta
  const seen = new Set<string>()
  const duplicatePremiere = meta.videos.some((v) => {
    if (!v.released) return false
    const found = seen.has(v.released)
    seen.add(v.released)
    return found
  })
  if (!duplicatePremiere && !meta.videos.some((v) => !v.released || v.releaseUnconfirmed))
    return meta
  const dates = new Map<number, string | null>()
  try {
    const result = await reader.get<{
      data: { attributes: { number: number; airdate: string | null } }[]
    }>(`https://kitsu.io/api/edge/anime/${meta.id.split(':')[1]}/episodes?page[limit]=20`)
    result.data.forEach((v) => dates.set(v.attributes.number, v.attributes.airdate))
  } catch {}
  return correctAnimeDates(meta, dates)
}
type MetadataEntry = {
  at: number
  value?: Meta
  preview?: () => Meta
  read?: SharedRead<Meta> & { pending: ProviderReads; promote: (lane: Lane) => void }
  listeners: Set<(m: Meta) => void>
}
const metadataCache = new Map<string, MetadataEntry>()
const meaningful = (value: unknown) =>
  value !== undefined &&
  value !== null &&
  value !== '' &&
  (!Array.isArray(value) || value.length > 0)
export function mergeMetadata(primary: Meta, secondary: Meta): Meta {
  const result = {
    ...secondary,
    ...Object.fromEntries(Object.entries(primary).filter(([, v]) => meaningful(v))),
  } as Meta
  for (const field of ['genres', 'cast', 'director'] as const)
    result[field] = [...new Set([...(primary[field] ?? []), ...(secondary[field] ?? [])])]
  if (primary.videos?.length || secondary.videos?.length) {
    const episodes = new Map((secondary.videos ?? []).map((v) => [v.id, v]))
    for (const v of primary.videos ?? [])
      episodes.set(v.id, {
        ...episodes.get(v.id),
        ...Object.fromEntries(Object.entries(v).filter(([, x]) => meaningful(x))),
      } as NonNullable<Meta['videos']>[number])
    result.videos = [...episodes.values()].sort(
      (a, b) => (a.season ?? 1) - (b.season ?? 1) || (a.episode ?? 0) - (b.episode ?? 0),
    )
  }
  return result
}
// Presentation and provider completeness are different. Missing optional fields
// can justify consulting the next provider without blocking a usable page.
export function usableDetail(meta: Meta) {
  return meta.type === 'series' || meta.type === 'anime'
    ? !!meta.videos?.length
    : !!(meta.description?.trim() || (meta.runtime && meta.imdbRating) || meta.cast?.length)
}
const sufficientMetadata = (m: Meta) =>
  !!m.description?.trim() && !!m.genres?.length && (m.type === 'movie' || !!m.videos?.length)
export function clearMetadataCache({ keepCatalogSubscribers = false } = {}) {
  // A manual detail purge must not turn a live shelf into an empty result.
  // Never reuse its requests or write to the new cache. An account, language
  // or provider change also invalidates delivery to previous subscribers.
  if (!keepCatalogSubscribers) {
    catalogContext++
    for(const entry of catalogs.values())entry.controller.abort()
    catalogs.clear()
    addonQueue.clearHealth()
    clearIdentities()
  }
  generation++
  recentPages.clear()
  animeIds.clear()
  for(const entry of metadataCache.values())entry.read?.controller.abort()
  metadataCache.clear()
}
export function metadataKey(addons: Addon[], meta: Meta) {
  return JSON.stringify([
    meta.type,
    meta.id,
    addons.filter((a) => a.enabled).map(({ url, manifest: m }) =>
      [url, m.id, m.version, m.types, m.idPrefixes, m.resources],
    ),
  ])
}

function freshMetadata(entry?: MetadataEntry, verifyOrigin = false) {
  if (!entry?.value) return
  const age = Date.now() - entry.at
  const ttl = verifyOrigin || entry.value.metadataStatus === 'loaded' ? 300_000 : 15_000
  if (age >= 0 && age < ttl) return entry.value
}
export function cachedProviderMetadata(addons: Addon[], meta: Meta) {
  return freshMetadata(metadataCache.get(metadataKey(addons, meta)))
}
export function cachedMetadata(addons: Addon[], meta: Meta) {
  const value = cachedProviderMetadata(addons, meta)
  return value && mergeMetadata(value, meta)
}

export async function metadata(
  addons: Addon[],
  meta: Meta,
  options: { refresh?: boolean; verifyOrigin?: boolean; signal?:AbortSignal;lane?:Lane; onUpdate?: (m: Meta) => void } = {},
): Promise<Meta> {
  if(options.signal?.aborted)throw cancelled()
  // A prior library snapshot may have supplied its own country or genres.
  // Cache provider-only evidence separately for recommendation eligibility.
  const identity = metadataKey(addons, meta)
  const prefix = options.verifyOrigin ? 'origin:' : ''
  const key = prefix + identity
  let entry = metadataCache.get(key)
  if (!options.refresh) {
    const cached = freshMetadata(entry, options.verifyOrigin)
    if (cached) return options.verifyOrigin ? cached : mergeMetadata(cached, meta)
  }
  if (!entry) {
    entry = { at: 0, listeners: new Set() }
    metadataCache.set(key, entry)
  }
  if (entry.read) {
    entry.read.promote(options.lane ?? 'detail')
    if (entry.preview && (!options.lane || options.lane === 'detail'))
      options.onUpdate?.(entry.preview())
  }
  const { onUpdate, signal } = options
  const listener = onUpdate && ((item: Meta) => {
    if (!signal?.aborted) onUpdate(item)
  })
  if (listener) entry.listeners.add(listener)
  const current = entry
  const active = () => metadataCache.get(key) === current
  const unavailable = () => ({ ...meta, metadataStatus: 'unavailable' as const })
  if (!entry.read) {
    const controller = new AbortController()
    const peer = metadataCache.get(options.verifyOrigin ? identity : 'origin:' + identity)
    const reader = metadataReader(options.lane ?? 'detail', controller.signal, peer?.read?.pending)
    const request = (async () => {
      const base: Meta = options.verifyOrigin ? { id: meta.id, name: meta.name, type: meta.type } : meta
      if (/^mal:\d+$/.test(meta.id)) {
        try {
          const mapped = await reader.get<{
            data: { relationships: { item: { data: { id: string } } } }[]
          }>(
            `https://kitsu.io/api/edge/mappings?filter[externalSite]=myanimelist/anime&filter[externalId]=${meta.id.slice(4)}`,
          )
          const id = mapped.data?.[0]?.relationships.item.data.id
          if (!active()) return unavailable()
          if (id) {
            // The mapped read is owned by all subscribers to the MAL title.
            const target: Meta = { ...meta, id: 'kitsu:' + id, category: 'anime' }
            const detail = metadata(addons, target, {
              ...options,
              lane: reader.lane,
              signal: controller.signal,
              onUpdate(item) {
                if (!active()) return
                current.preview = () => item
                current.listeners.forEach((notify) => notify(item))
              },
            })
            const child = metadataCache.get(prefix + metadataKey(addons, target))?.read
            if (child && current.read) current.read.promote = child.promote
            return detail.catch((error) => {
              if (!active()) return { ...target, metadataStatus: 'unavailable' as const }
              throw error
            })
          }
        } catch {}
      }
      if (!active()) return unavailable()
      const eligible = addons.filter((a) => supports(a, 'meta', meta.type, meta.id))
      const urls = [...new Set(eligible.map((a) => resourceUrl(a, 'meta', meta.type, meta.id)))]
      if (/^kitsu:\d+$/.test(meta.id)) {
        const fallback = resourceUrl(
          { url: 'https://anime-kitsu.strem.fun/manifest.json' },
          'meta',
          meta.type,
          meta.id,
        )
        if (!urls.includes(fallback)) urls.push(fallback)
      }
      const results: (Meta | undefined)[] = Array(urls.length)
      let received = false
      const combine = () => {
        let merged = base
        for (let i = results.length - 1; i >= 0; i--)
          if (results[i]) merged = mergeMetadata(results[i]!, merged)
        return {
          ...classify(merged),
          metadataStatus: (received
            ? sufficientMetadata(merged)
              ? 'loaded'
              : 'partial'
            : 'unavailable') as Meta['metadataStatus'],
        }
      }
      // A detail page may join a speculative read after the first response.
      // Keep that preview separate from the final, cacheable snapshot.
      let latest: ReturnType<typeof combine> | undefined
      for (let offset = 0; offset < urls.length; offset += 4) {
        await Promise.allSettled(
          urls.slice(offset, offset + 4).map(async (url, i) => {
            const r = await reader.get<{ meta: Meta }>(url)
            if (!active()) return
            const clean = parseAddonMeta(r?.meta, meta)
            if (!clean) return
            results[offset + i] = clean
            received = true
            current.preview = combine
            if (current.listeners.size) {
              const updated = combine()
              current.listeners.forEach((notify) => notify(updated))
            }
          }),
        )
        if (!active()) return unavailable()
        latest = combine()
        if (sufficientMetadata(latest) && latest.cast?.length && latest.director?.length)
          break
      }
      const result = await datedMetadata(latest ?? combine(), reader)
      if (!active()) return unavailable()
      if (received) {
        current.value = result
        current.at = Date.now()
      }
      return result
    })().finally(() => {
      current.read = undefined
      current.preview = undefined
      if (!active()) return
      // An unsuccessful refresh must neither evict a valid entry nor extend its TTL.
      if (!current.value) metadataCache.delete(key)
      if (metadataCache.size > 150) {
        for (const [id, item] of metadataCache) {
          if (!item.read) metadataCache.delete(id)
          if (metadataCache.size <= 150) break
        }
      }
    })
    entry.read = { request, controller, readers: 0, pending: reader.pending, promote: reader.promote }
  }
  const operation=entry.read
  try {
    return await subscribe(operation, options.signal, () => {
      if (!active() || current.read !== operation) return
      // A new reader must never attach to an aborted task. Keep any old value
      // at its original timestamp when a forced refresh loses its last reader.
      if(current.value)metadataCache.set(key,{at:current.at,value:current.value,listeners:new Set()})
      else metadataCache.delete(key)
    })
  } finally {
    if (listener) entry.listeners.delete(listener)
  }
}
export type StreamResults = {
  items: Stream[]
  failed: number
  providers: number
  pending: number
  groups: { key: string; name: string; pending: boolean; failed: boolean }[]
}
export async function streams(addons: Addon[], type: string, id: string, onUpdate?: (result: StreamResults) => void,signal?:AbortSignal) {
  const eligible = addons.filter((x) => supports(x, 'stream', type, id))
  // Slots stay in configured priority order, regardless of network response order.
  const slots = eligible.map((a) => ({ key: a.url, name: a.manifest.name, pending: true, failed: false, items: [] as Stream[] }))
  const snapshot = (): StreamResults => ({
    items: slots.flatMap(s => s.items), failed: slots.filter(s => s.failed).length,
    providers: slots.length, pending: slots.filter(s => s.pending).length,
    groups: slots.map(({ items: _items, ...group }) => ({ ...group })),
  })
  onUpdate?.(snapshot())
  await Promise.all(slots.map(async (slot, index) => {
    try {
      const result = await json<{ streams?: Stream[] }>(resourceUrl(eligible[index], 'stream', type, id),'playback',signal)
      if (!Array.isArray(result.streams)) throw Error('Invalid stream response')
      slot.items = result.streams.flatMap((value, i) => {
        const stream = parseAddonStream(value)
        return stream ? [{ ...stream, addonName: slot.name, addonKey: slot.key, sourceKey: slot.key + ':' + i }] : []
      })
    } catch { slot.failed = true }
    finally { slot.pending = false; onUpdate?.(snapshot()) }
  }))
  return snapshot()
}
export async function subtitles(addons: Addon[], type: string, id: string): Promise<Subtitle[]> {
  const results = await Promise.allSettled(
    addons
      .filter((x) => supports(x, 'subtitles', type, id))
      .map((a) => json<{ subtitles: Subtitle[] }>(resourceUrl(a, 'subtitles', type, id),'playback')),
  )
  return results.flatMap(r => r.status === 'fulfilled' ? parseAddonSubtitles(r.value?.subtitles) : [])
}
export function playbackUrl(stream: Stream): string {
  const raw = stream.url ?? stream.externalUrl
  if (!raw)
    throw Error(
      stream.infoHash
        ? t('Cette source torrent nécessite un addon fournissant une URL de lecture.')
        : t('Cette source ne fournit pas de lien de lecture.'),
    )
  const u = new URL(raw)
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password)
    throw Error(t('Protocole de lecture non pris en charge.'))
  return u.href
}
