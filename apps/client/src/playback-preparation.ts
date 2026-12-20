import type { SkipSegment } from '@primio/intro-skipper'
import type { Subtitle } from './types'

type Patch = { subtitles: Subtitle[] } | { skipSegments: SkipSegment[] }

function unique(items: Subtitle[]) {
  const seen = new Set<string>()
  return items.filter(s => !seen.has(s.url) && seen.add(s.url))
}

// Freeze the initial snapshot once. A result arriving while the native player
// opens must be delivered exactly once, even if opening takes several seconds.
export function prepareExtras(subtitles: Promise<Subtitle[]>, segments: Promise<SkipSegment[]>) {
  let subs: Subtitle[] | undefined, skips: SkipSegment[] | undefined
  const tracks = subtitles.catch(() => []).then(value => (subs = value))
  const markers = segments.catch(() => []).then(value => (skips = value))
  return {
    settled: Promise.all([tracks, markers]),
    snapshot(embedded: Subtitle[]) {
      const initial = unique([...embedded, ...subs ?? []])
      const pendingTracks = !subs, pendingMarkers = !skips
      return {
        subs: initial,
        segments: skips ?? [],
        afterOpen(current: () => boolean, send: (patch: Patch) => void) {
          if (pendingTracks) void tracks.then(value => {
            const added = unique([...initial, ...value]).slice(initial.length)
            if (added.length && current()) send({ subtitles: added })
          })
          if (pendingMarkers) void markers.then(value => {
            if (value.length && current()) send({ skipSegments: value })
          })
        },
      }
    },
  }
}

export function nearEnd(position: number, duration: number) {
  return position > 0 && duration > position && duration - position <= 60 &&
    position >= duration * 0.75
}
