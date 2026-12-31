import { useState, useEffect } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import type { ContinueItem } from './continue-watching'
import { isAndroid } from './platform'
import { opaqueId } from './source-identity'

export const tvKey = (scope: string, p: ContinueItem) =>
  opaqueId(JSON.stringify([scope, p.type, p.id, p.videoId])).slice(4)
export function tvRows(scope: string, items: ContinueItem[]) {
  return items.slice(0, 16).map((p) => ({
    key: tvKey(scope, p),
    title: p.name,
    episode: p.episode,
    season: p.season,
    next: !!p.nextEpisode,
    position: Math.floor(p.position * 1000),
    duration: Math.floor(p.duration * 1000),
    updated: p.updatedAt,
    poster: /^https:\/\/[^@?#]+$/i.test(p.poster ?? '') ? p.poster : undefined,
  }))
}
export function useTvResume(
  scope: string,
  ready: boolean,
  eligible: boolean,
  items: ContinueItem[],
) {
  const [supported, set] = useState<boolean>(),
    [failed, fail] = useState(false)
  const key = 'primio.tv.resume.' + opaqueId(scope)
  const [revision, refresh] = useState(0)
  let enabled = false
  try {
    enabled = localStorage.getItem(key) === 'yes'
  } catch {
    /* storage disabled */
  }
  useEffect(() => {
    if (!isTauri() || !isAndroid()) {
      set(false)
      return
    }
    void invoke<boolean>('tv_device').then(set, () => set(false))
  }, [])
  const active = !!supported && eligible && enabled
  const snapshot = JSON.stringify(active ? tvRows(scope, items) : [])
  useEffect(() => {
    if (!supported || !ready) return
    let live = true
    const timer = setTimeout(
      () =>
        void invoke('television', { action: 'publish', data: JSON.parse(snapshot) }).then(
          () => {
            if (live) fail(false)
          },
          () => {
            if (live) fail(true)
          },
        ),
      active ? 750 : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [supported, ready, active, snapshot, revision])
  return {
    supported,
    active,
    enabled,
    failed,
    toggle: (v: boolean) => {
      try {
        localStorage.setItem(key, v ? 'yes' : 'no')
        refresh((x) => x + 1)
      } catch {
        fail(true)
      }
    },
  }
}
