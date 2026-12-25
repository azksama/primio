import { clearMetadataCache, usableDetail } from './addons'
import type { Meta } from './types'

type LoadFn = (alive: () => boolean) => Promise<Meta | undefined>

type QueuedJob = {
  key: string
  load: LoadFn
}

const DEFAULT_MAX_CONCURRENT = 3
const DEFAULT_MAX_CACHED = 48
const DEFAULT_MAX_QUEUE = 24

function warmArtwork(meta: Meta) {
  if (typeof Image === 'undefined') return
  for (const url of [meta.background ?? meta.poster, meta.logo]) {
    if (!url || !/^https?:\/\//i.test(url)) continue
    const img = new Image()
    img.referrerPolicy = 'no-referrer'
    img.src = url
  }
}

/**
 * In-memory detail preloader used to make opening a content page near-instant
 * (hover/focus on Windows, currently visible cards on Android) while clearing
 * the preloaded cache immediately as soon as the user opens any content.
 */
export function createDetailPreloader({
  maxConcurrent = DEFAULT_MAX_CONCURRENT,
  maxCached = DEFAULT_MAX_CACHED,
  maxQueue = DEFAULT_MAX_QUEUE,
  onClear = clearMetadataCache,
  onWarm = warmArtwork,
}: {
  maxConcurrent?: number
  maxCached?: number
  maxQueue?: number
  onClear?: () => void
  onWarm?: (meta: Meta) => void
} = {}) {
  let epoch = 0
  let active = 0
  const resolved = new Map<string, Meta>()
  const inFlight = new Map<string, { promise: Promise<Meta | undefined>; consumed: boolean }>()
  const queue: QueuedJob[] = []

  function remember(key: string, detail: Meta) {
    resolved.delete(key)
    resolved.set(key, detail)
    while (resolved.size > maxCached) {
      const oldest = resolved.keys().next().value
      if (oldest === undefined) break
      resolved.delete(oldest)
    }
  }

  function pump() {
    while (active < maxConcurrent && queue.length > 0) {
      const job = queue.pop()!
      if (resolved.has(job.key) || inFlight.has(job.key)) continue
      const jobEpoch = epoch
      const record: { promise: Promise<Meta | undefined>; consumed: boolean } = {
        promise: Promise.resolve(undefined),
        consumed: false,
      }
      // Keep running if the user clicked this exact card while it was already loading.
      const alive = () => jobEpoch === epoch || record.consumed
      active++
      let started: Promise<Meta | undefined>
      try {
        started = job.load(alive)
      } catch (err) {
        started = Promise.reject(err)
      }
      record.promise = started
        .then((detail) => {
          if (detail && usableDetail(detail)) {
            if (jobEpoch === epoch) {
              remember(job.key, detail)
              onWarm(detail)
            }
            return detail
          }
          return undefined
        })
        .catch(() => undefined)
        .finally(() => {
          if (inFlight.get(job.key) === record) inFlight.delete(job.key)
          active--
          pump()
        })
      inFlight.set(job.key, record)
    }
  }

  return {
    enqueue(key: string, load: LoadFn) {
      if (resolved.has(key) || inFlight.has(key)) return
      const existing = queue.findIndex((item) => item.key === key)
      if (existing !== -1) queue.splice(existing, 1)
      queue.push({ key, load })
      if (queue.length > maxQueue) queue.shift()
      pump()
    },

    unqueue(key: string) {
      const idx = queue.findIndex((item) => item.key === key)
      if (idx !== -1) queue.splice(idx, 1)
    },

    peek(key: string): Meta | undefined {
      return resolved.get(key)
    },

    consume(key: string): { ready?: Meta; pending?: Promise<Meta | undefined> } {
      const ready = resolved.get(key)
      if (ready) return { ready }
      const running = inFlight.get(key)
      if (running) {
        running.consumed = true
        return { pending: running.promise }
      }
      return {}
    },

    clear() {
      epoch++
      queue.length = 0
      resolved.clear()
      inFlight.clear()
      onClear()
    },

    size() {
      return resolved.size
    },

    pendingCount() {
      return inFlight.size + queue.length
    },
  }
}

export type DetailPreloader = ReturnType<typeof createDetailPreloader>
