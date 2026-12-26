// Coalesce changes, but never lose a change made while a request is in flight.
// A rejected request is not replayed automatically: the next event reconciles it.
export function createSyncQueue(task: () => Promise<void>) {
  let pending = false
  let stopped = false
  let running: Promise<void> | null = null

  async function drain() {
    try {
      while (pending && !stopped) {
        pending = false
        await task()
      }
    } finally {
      // A separate Promise.finally leaves a microtask where the loop has
      // already stopped but a new request still observes the old run.
      running = null
    }
  }

  return {
    request() {
      if (stopped) return Promise.resolve()
      pending = true
      if (running) return running
      let resolve!: () => void
      let reject!: (reason: unknown) => void
      const result = new Promise<void>((done, fail) => { resolve = done; reject = fail })
      running = result
      void drain().then(resolve, reject)
      return result
    },
    stop() {
      stopped = true
      pending = false
    },
  }
}
