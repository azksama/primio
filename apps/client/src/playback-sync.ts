import { useEffect, useMemo, useRef, type Dispatch, type SetStateAction } from 'react'
import { applyDeletions, type ProgressDeletion } from './progress-deletions'
import { api } from './platform'
import { snapshotState } from './preferences'
import { progressKey } from './progress'
import type { Progress, UserState } from './types'
import { createSyncQueue } from './sync-queue'
import { validHistory } from './state-validation'

function mergePlayback(local: Progress[], remote: Progress[]) {
  const items = new Map<string, Progress>()
  for (const item of [...local, ...remote]) {
    const key = progressKey(item.type, item.videoId),
      previous = items.get(key)
    if (!previous || item.updatedAt > previous.updatedAt) items.set(key, item)
  }
  return [...items.values()].sort((a, b) => b.updatedAt - a.updatedAt)
}

export function mergePlaybackState(
  state: UserState,
  remote: { id: string; progress: Progress[]; deletedProgress?: ProgressDeletion[] }[],
) {
  if (!Array.isArray(remote) || !remote.every(validHistory)) throw Error('Invalid playback history')
  const snapshot = snapshotState(state)
  const profiles = snapshot.profiles.map((p) => {
    const other = remote.find((r) => r.id === p.id)
    const { deletedProgress, progress } = applyDeletions(
      mergePlayback(p.progress, other?.progress ?? []), p.deletedProgress, other?.deletedProgress,
    )
    return { ...p, deletedProgress, progress: progress.slice(0, 500) }
  })
  return {
    ...state,
    profiles,
    deletedProgress:
      profiles.find((p) => p.id === state.activeProfileId)?.deletedProgress ??
      state.deletedProgress,
    progress: profiles.find((p) => p.id === state.activeProfileId)?.progress ?? state.progress,
  }
}

type History = Pick<UserState['profiles'][number], 'id' | 'progress' | 'deletedProgress'>

// Diff against acknowledged entries, never against a request still in flight.
// A deletion is an explicit tombstone, not an absent title or a changed URL.
export function playbackDelta(profiles: History[], acknowledged?: History[]): History[] {
  return profiles.flatMap(({ id, progress, deletedProgress }) => {
    const saved = acknowledged?.find(p => p.id === id)
    if (!saved) return [{ id, progress, deletedProgress }]
    function changed<T extends { type: string; videoId: string }>(items: T[], previous: T[]) {
      if (items === previous) return []
      const byId = new Map(previous.map(p => [progressKey(p.type, p.videoId), p]))
      return items.filter(p => {
        const old = byId.get(progressKey(p.type, p.videoId))
        return old !== p && JSON.stringify(old) !== JSON.stringify(p)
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
  useEffect(() => {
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
        current.current = mergePlaybackState(current.current, result.profiles)
        acknowledged.current = result.profiles
        lastSent = sent
        setState((s) => {
          const snapshot = snapshotState(s)
          const next = mergePlaybackState(s, result.profiles)
          return JSON.stringify(snapshot) === JSON.stringify(next) ? s : next
        })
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
  const changes = useMemo(
    () =>
      !ready || !token
        ? ''
        : JSON.stringify(
            snapshotState(state).profiles.map((p) => [p.id, p.progress, p.deletedProgress]),
          ),
    [ready, token, state],
  )
  useEffect(() => {
    void run.current()
  }, [changes, ready, token])
}
