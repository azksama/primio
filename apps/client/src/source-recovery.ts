import { playbackUrl } from './addons'
import type { NativeProgress } from './progress'
import type { Stream } from './types'

function direct(stream: Stream) {
  if (!stream.url) return
  try {
    const url = new URL(playbackUrl(stream))
    url.hash = ''
    return url
  } catch { return }
}

// One chain per play action. Never persist URLs, headers or failed links in account data.
export function sourceRecovery(first: Stream, position: number, sources: () => Stream[], completed: Promise<Stream[]>) {
  const tried = new Set<string>()
  const initial = direct(first)
  if (initial) tried.add(initial.href)
  let secure = initial?.protocol === 'https:'
  function take(items: Stream[]) {
    for (const stream of items) {
      const url = direct(stream)
      if (!url || (secure && url.protocol !== 'https:') || tried.has(url.href)) continue
      tried.add(url.href)
      secure = url.protocol === 'https:'
      return stream
    }
  }
  return {
    position,
    update(event: NativeProgress) {
      if (event.duration > 0 && Number.isFinite(event.position) && event.position >= 0 &&
          !(event.sourceFailed && event.position === 0)) this.position = event.position
    },
    async next() {
      if (!initial || tried.size >= 3) return
      return take(sources()) ?? take(await completed)
    },
  }
}
export type Recovery = ReturnType<typeof sourceRecovery>
