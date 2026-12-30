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
    // May arrive after the player has opened. Don't wait for subtitles.
    get segments() { return skips ?? [] },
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

// Keep the prepared source, extras and native prefix together through the
// handoff at normal speed (also see WARM_TTL in stream_warmup.rs).
export const nextEpisodeTtl = 5 * 60_000
export function nearEnd(position: number, duration: number, segments: SkipSegment[] = [], chapterOutro?: number) {
  if (!Number.isFinite(duration) || !(position > 0 && position < duration)) return false
  // Use the same episode length tolerance as the two native players. They
  // advance at the first frame of the outro, before the next progress event.
  const ending = segments.find(s => s.kind === 'outro' && s.start > 0 &&
    s.end > s.start && s.end <= duration && (s.episodeLength == null || s.episodeLength === 0 ||
    Math.abs(duration - s.episodeLength) < Math.max(10, duration * 0.03)))
  const next = ending?.start ?? chapterOutro
  if (next != null && next > 0 && next < duration)
    return position >= Math.max(next * 0.75, next - 30)
  return duration - position <= 210 &&
    position >= duration * 0.75
}
