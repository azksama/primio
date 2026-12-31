import type { Progress, UserState } from './types'

export interface ProgressDeletion {
  type: string
  videoId: string
  updatedAt: number
}

export interface VideoIndex<T> {
  readonly items: readonly T[]
  get(type: string, videoId: string): T | undefined
}

// Process the lists without concatenating or serializing their keys. Replacing
// in place preserves first-seen order across types when timestamps are equal.
export function latestByVideo<T extends ProgressDeletion>(...lists: (T[] | undefined)[]): VideoIndex<T> {
  const positions = new Map<string, Map<string, number>>()
  const items: T[] = []
  for (const list of lists) {
    if (!list) continue
    for (const item of list) {
      let videos = positions.get(item.type)
      if (!videos) {
        videos = new Map()
        positions.set(item.type, videos)
      }
      const index = videos.get(item.videoId)
      if (index === undefined) {
        videos.set(item.videoId, items.length)
        items.push(item)
      } else if (item.updatedAt > items[index].updatedAt) {
        items[index] = item
      }
    }
  }
  return {
    items,
    get(type, videoId) {
      const index = positions.get(type)?.get(videoId)
      return index === undefined ? undefined : items[index]
    },
  }
}

export function applyDeletions(progress: readonly Progress[], ...lists: (ProgressDeletion[] | undefined)[]) {
  const entries = latestByVideo(...lists)
  // Reconcile against the full union before reducing the retained history.
  const live = filterLive(progress, entries)
  const deletedProgress = entries.items.slice().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 2000)
  return { progress: live, deletedProgress }
}

// Playback polls replace the history but normally share the same immutable
// deletion list. Keep the index scoped to that list, never to a profile name.
const deletionIndexes = new WeakMap<ProgressDeletion[], {
  length: number
  index: VideoIndex<ProgressDeletion>
}>()
export function deletionIndex(deletions: ProgressDeletion[]) {
  const previous = deletionIndexes.get(deletions)
  if (previous?.length === deletions.length) return previous.index
  const index = latestByVideo(deletions)
  deletionIndexes.set(deletions, { length: deletions.length, index })
  return index
}

function filterLive(items: readonly Progress[], deleted: VideoIndex<ProgressDeletion>) {
  return items.filter(p => p.updatedAt > (deleted.get(p.type, p.videoId)?.updatedAt ?? -1))
}

export function withoutDeleted(items: Progress[], deletions: ProgressDeletion[] = []) {
  return filterLive(items, deletionIndex(deletions))
}
export function removeProgress(state: UserState, item: Progress, now = Date.now()): UserState {
  const history = applyDeletions(state.progress, state.deletedProgress, [
    { type: item.type, videoId: item.videoId, updatedAt: Math.max(now, item.updatedAt) },
  ])
  return { ...state, ...history }
}
