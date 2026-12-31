import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { applyDeletions, latestByVideo, type ProgressDeletion, type VideoIndex } from './progress-deletions'
import { api } from './platform'
import { snapshotState } from './preferences'
import { sameSnapshot } from './sync-storage'
import type { Progress, UserState } from './types'
import { createSyncQueue } from './sync-queue'
import { validHistory } from './state-validation'

export function mergePlaybackState(
  state: UserState,
  remote: { id: string; progress: Progress[]; deletedProgress?: ProgressDeletion[] }[],
) {
  if (!Array.isArray(remote) || !remote.every(validHistory)) throw Error('Invalid playback history')
  const snapshot = snapshotState(state)
  const profiles = snapshot.profiles.map((p) => {
    const other = remote.find((r) => r.id === p.id)
    const history = latestByVideo(p.progress, other?.progress)
    const { deletedProgress, progress } = applyDeletions(
      history.items, p.deletedProgress, other?.deletedProgress,
    )
    progress.sort((a, b) => b.updatedAt - a.updatedAt)
    return { ...p, deletedProgress, progress: progress.slice(0, 500) }
  })
  const active = profiles.find((p) => p.id === state.activeProfileId)
  return {
    ...state,
    profiles,
    deletedProgress: active?.deletedProgress ?? state.deletedProgress,
    progress: active?.progress ?? state.progress,
  }
}

type History = Pick<UserState['profiles'][number], 'id' | 'progress' | 'deletedProgress'>

// Diff against acknowledged entries, never against a request still in flight.
// A deletion is an explicit tombstone, not an absent title or a changed URL.
export function playbackDelta(profiles: History[], acknowledged?: History[]): History[] {
  return profiles.flatMap(({ id, progress, deletedProgress }) => {
    const saved = acknowledged?.find(p => p.id === id)
    if (!saved) return [{ id, progress, deletedProgress }]
    function changed<T extends ProgressDeletion>(items: T[], previous: T[]) {
      if (items === previous) return []
      // Most acknowledgements have the same ordering. Only index a list if
      // an insertion, removal or move shifts the positions.
      let byId: VideoIndex<T> | undefined
      return items.filter((p, i) => {
        const old = previous[i]
        if (old?.type === p.type && old.videoId === p.videoId) return !sameSnapshot(old, p)
        byId ??= latestByVideo(previous)
        return !sameSnapshot(byId.get(p.type, p.videoId), p)
      })
    }
    const updates = changed(progress, saved.progress)
    const deletions = changed(deletedProgress ?? [], saved.deletedProgress ?? [])
    return updates.length || deletions.length ? [{ id, progress: updates, deletedProgress: deletions }] : []
  })
}

export function usePlaybackSync(
  state: UserState,
  setState: Dispatch<SetStateAction<UserState>>,
  token: string,
  ready: boolean,
  modern: { current: boolean },
  acknowledged: { current: History[] | undefined },
) {
  const current = useRef(state)
  current.current = state
  const run = useRef<() => Promise<void>>(async () => {})
  const lastChanges = useRef<History[] | undefined>(undefined)
  useEffect(() => {
    lastChanges.current = undefined
    if (!token || !ready) return
    let active = true
    let lastSent: UserState | undefined
    const queue = createSyncQueue(async () => {
      if (!active || !navigator.onLine) return
      try {
        const sent = current.current
        if (modern.current && sent === lastSent) return
        const local = snapshotState(sent)
        const profiles = playbackDelta(local.profiles, modern.current ? acknowledged.current : undefined)
        if (!profiles.length) return
        const result = await api<{
          profiles: { id: string; progress: Progress[]; deletedProgress?: ProgressDeletion[] }[]
        }>(
          '/account/progress',
          'POST',
          { profiles },
          token,
        )
        if (!active) return
        const apply = (now: UserState) => {
          const next = mergePlaybackState(now, result.profiles)
          return sameSnapshot(snapshotState(now), next) ? now : next
        }
        const before = current.current
        const merged = apply(before)
        current.current = merged
        acknowledged.current = result.profiles
        lastSent = sent
        setState((s) => s === before ? merged : apply(s))
      } catch {
        /* Offline progress remains persisted locally and is retried on reconnect. */
      }
    })
    const sync = () => queue.request()
    run.current = sync
    const timer = setInterval(sync, 10000)
    window.addEventListener('focus', sync)
    window.addEventListener('online', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      active = false
      queue.stop()
      run.current = async () => {}
      clearInterval(timer)
      window.removeEventListener('focus', sync)
      window.removeEventListener('online', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [token, ready, modern, acknowledged])
  useEffect(() => {
    if (!ready || !token) return
    const changes = snapshotState(state).profiles.map(({ id, progress, deletedProgress }) => ({
      id, progress, deletedProgress,
    }))
    const unchanged = sameSnapshot(lastChanges.current, changes)
    lastChanges.current = changes
    if (!unchanged) void run.current()
  }, [state, ready, token, modern, acknowledged])
}
