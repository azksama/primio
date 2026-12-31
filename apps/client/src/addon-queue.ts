// A slow provider must leave slots available for other providers and interactive work.
export type Lane = 'playback' | 'search' | 'detail' | 'catalog' | 'calendar' | 'prefetch'
const priority: Record<Lane, number> = {
  playback: 0,
  search: 1,
  detail: 2,
  catalog: 3,
  calendar: 4,
  prefetch: 5,
}
export const higherPriority = (requested: Lane, current: Lane) =>
  priority[requested] < priority[current]
type Job = { signal?: AbortSignal; host: string; lane: Lane; at: number; start: () => void; cancel: () => void }
type Health = { failures: number; until: number; probe: boolean }
export const cancelled = () => new DOMException('Cancelled', 'AbortError')
export function createQueue(limit = 10, perHost = 4, clock = Date.now) {
  const running = new Map<string, number>(),
    health = new Map<string, Health>()
  let count = 0
  const speculative = new Set<string>()
  const queue: Job[] = []
  function pump() {
    while (count < limit && queue.length) {
      const now = clock()
      let best = -1,
        score = Infinity
      for (let i = 0; i < queue.length; i++) {
        const job = queue[i]
        const busy = running.get(job.host) ?? 0
        // Speculative lookups (including season searches) must not occupy
        // all the lanes a single explicit multi-category search needs.
        if (
          job.lane === 'prefetch' &&
          (speculative.has(job.host) || speculative.size >= Math.max(1, Math.floor(limit / 2)))
        )
          continue
        const work = job.lane === 'catalog' || job.lane === 'calendar' || job.lane === 'prefetch'
        // Reserve capacity for a manual action even under a long metadata scan.
        if (
          busy >= perHost ||
          (work && (count >= Math.max(1, limit - 2) || busy >= Math.max(1, perHost - 1)))
        )
          continue
        const value = priority[job.lane] - Math.min(3, (now - job.at) / 2000)
        if (value < score) {
          score = value
          best = i
        }
      }
      if (best < 0) return
      queue.splice(best, 1)[0].start()
    }
  }
  // Joining a speculative read from a visible page must not leave the user
  // waiting behind an unrelated scan. The network operation stays shared.
  function promote(signal: AbortSignal, lane: Lane) {
    let changed = false
    for (const job of queue) {
      if (job.signal === signal && higherPriority(lane, job.lane)) {
        job.lane = lane
        changed = true
      }
    }
    if (changed) pump()
  }
  function schedule<T>(
    host: string,
    lane: Lane,
    task: () => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(cancelled())
        return
      }
      if (queue.length >= 450) {
        reject(Error('Too many queued provider reads'))
        return
      }
      const job: Job = {
        host,
        lane,
        signal,
        at: clock(),
        cancel() {
          const i = queue.indexOf(job)
          if (i >= 0) queue.splice(i, 1)
          reject(cancelled())
        },
        start() {
          signal?.removeEventListener('abort', job.cancel)
          const { lane } = job
          const state = health.get(host)
          if (state && state.failures >= 3 && lane !== 'playback' && lane !== 'search') {
            if (state.until > clock() || state.probe) {
              reject(Error('Provider cooling down'))
              return
            }
            state.probe = true
          }
          if (lane === 'prefetch') speculative.add(host)
          count++
          running.set(host, (running.get(host) ?? 0) + 1)
          const finish = () => {
            if (lane === 'prefetch') speculative.delete(host)
            if (state) state.probe = false
            const n = (running.get(host) ?? 1) - 1
            if (n) running.set(host, n)
            else running.delete(host)
            count--
            pump()
          }
          let promise: Promise<T>
          try {
            promise = task()
          } catch (error) {
            promise = Promise.reject(error)
          }
          promise.then(
            (value) => {
              if (!signal?.aborted) health.delete(host)
              finish()
              if (signal?.aborted) reject(cancelled())
              else resolve(value)
            },
            (error) => {
              // Missing metadata and cancelled requests are not transport failures.
              if (
                !signal?.aborted &&
                !/\b4\d\d\b/.test(String(error)) &&
                (error as Error)?.name !== 'AbortError'
              ) {
                if (health.size > 256) health.clear()
                const failures = (health.get(host)?.failures ?? 0) + 1
                health.set(host, {
                  failures,
                  until: clock() + Math.min(90000, 15000 * Math.max(1, failures - 2)),
                  probe: false,
                })
              }
              finish()
              reject(error)
            },
          )
        },
      }
      signal?.addEventListener('abort', job.cancel, { once: true })
      queue.push(job)
      pump()
    })
  }
  return { schedule, promote, clearHealth: () => health.clear() }
}
export const addonQueue = createQueue()
