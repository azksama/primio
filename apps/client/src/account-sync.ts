import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'
import { api, readSecure } from './platform'
import { normalizeState, snapshotState, switchProfile } from './preferences'
import { mergePlaybackState, playbackDelta } from './playback-sync'
import type { UserState } from './types'
import { createSyncQueue } from './sync-queue'
import { persistAccountSync, sameSnapshot } from './sync-storage'
import { readRevision, readSnapshot, validHistory } from './state-validation'

export { sameSnapshot }

const key = (v: any): string | undefined =>
  v && typeof v === 'object'
    ? v.contentId
      ? JSON.stringify(['content', v.contentType, v.contentId, v.videoId])
      : v.videoId
        ? JSON.stringify([v.type, v.videoId])
        : v.id
          ? JSON.stringify([v.type, v.id])
          : v.url
    : undefined

function keyed(items: any[]) {
  const index = new Map<string, any>()
  for (const item of items) {
    const id = key(item)
    if (!id) return
    index.set(id, item)
  }
  return index
}

// Three-way merge: preserve remote edits, and apply only changes made locally
// since the last successful sync. Absence relative to the baseline is a deletion.
export function mergeValue(base: any, local: any, remote: any): any {
  if (sameSnapshot(local, base)) return remote
  if (sameSnapshot(remote, base) || sameSnapshot(local, remote)) return local
  if (Array.isArray(local) && Array.isArray(remote)) {
    const previous = Array.isArray(base) ? base : []
    const isString = (v: unknown) => typeof v === 'string'
    if (local.every(isString) && remote.every(isString)) {
      const b = new Set(previous), l = new Set(local), r = new Set(remote)
      return [...new Set([...l, ...r])].filter((v) => !b.has(v) || (l.has(v) && r.has(v)))
    }
    const l = keyed(local), r = l && keyed(remote)
    if (l && r) {
      const b = keyed(previous)
      const union = []
      for (const [id, item] of l) {
        if (r.has(id)) union.push(mergeValue(b?.get(id), item, r.get(id)))
        else if (!b?.has(id)) union.push(item)
      }
      for (const [id, item] of r) {
        if (!l.has(id) && !b?.has(id)) union.push(item)
      }
      return union
    }
  }
  if (
    local &&
    remote &&
    !Array.isArray(local) &&
    !Array.isArray(remote) &&
    typeof local === 'object' &&
    typeof remote === 'object'
  ) {
    return Object.fromEntries(
      [...new Set([...Object.keys(local), ...Object.keys(remote)])]
        .map((k) => [k, mergeValue(base?.[k], local[k], remote[k])])
        .filter(([, v]) => v !== undefined),
    )
  }
  return local === undefined && base === undefined ? remote : local
}

export function syncSnapshot(state: UserState): UserState {
  const { pendingImports: _queue, ...saved } = snapshotState(state)
  const cleanSettings = (settings: UserState['settings']) => ({
    ...settings,
    ...(settings.trackPreferences
      ? {
          trackPreferences: settings.trackPreferences.map((p) => ({
            ...p,
            ...Object.fromEntries(
              ['audio', 'subtitle'].flatMap((k) => {
                const track = p[k as 'audio' | 'subtitle']
                return track
                  ? [
                      [
                        k,
                        Object.fromEntries(
                          Object.entries(track).filter(
                            ([key, v]) => !(key === 'language' || key === 'title') || v !== '',
                          ),
                        ),
                      ],
                    ]
                  : []
              }),
            ),
          })),
        }
      : {}),
  })
  return {
    ...saved,
    settings: cleanSettings(saved.settings),
    profiles: saved.profiles.map((p) => ({ ...p, settings: cleanSettings(p.settings) })),
  }
}

export function mergeAccount(
  base: UserState | null,
  local: UserState,
  remote: UserState | null,
  mode: 'reconcile' | 'in-flight' = 'reconcile',
): UserState {
  // Use the server's chronological order and deletion rules on the very first
  // upload, too. Otherwise the playback queue immediately rewrites that state.
  if (!remote) {
    const initial = syncSnapshot(local)
    return mergePlaybackState({ ...initial, collections: initial.collections ?? [] }, [])
  }
  const common = base ? syncSnapshot(base) : undefined,
    l = syncSnapshot(local),
    r = syncSnapshot(normalizeState(remote))
  // On the first connection, server preferences win; local titles are retained.
  const initial = !base
    ? {
        ...l,
        profiles: l.profiles.map((p) => {
          const other = r.profiles.find((q) => q.id === p.id)
          if (!other) return p
          return {
            ...p,
            ...other,
            library: p.library,
            collections: p.collections,
            settings: {
              ...other.settings,
              ...(other.settings.oledAccent === undefined && p.settings.oledAccent
                ? { oledAccent: p.settings.oledAccent }
                : {}),
            },
          }
        }),
      }
    : l
  // The root mirrors the active profile. Merge the profiles once, then
  // reconstruct that projection below. Playback has separate timestamp rules.
  const accountFields = (s: UserState) => ({
    ...s,
    library: [],
    settings: {},
    collections: [],
    progress: [],
    deletedProgress: [],
    profiles: s.profiles.map(p => ({ ...p, progress: [], deletedProgress: [] })),
  })
  const merged = mergeValue(
    common ? accountFields(common) : undefined,
    accountFields(initial),
    accountFields(r),
  ) as UserState
  // A confirmed sync already reconciled every sent row, including those
  // removed by tombstones outside the retained 2,000. Only replay newer edits.
  const edits = mode === 'in-flight' && common ? playbackDelta(l.profiles, common.profiles) : undefined
  merged.profiles = merged.profiles.map(p => {
    const saved = l.profiles.find(item => item.id === p.id)
    const history = edits ? edits.find(item => item.id === p.id) : saved
    const other = r.profiles.find(item => item.id === p.id)
    const latest = Math.max(saved?.lastPlaybackAt ?? 0, other?.lastPlaybackAt ?? 0)
    return {
      ...p,
      progress: history?.progress ?? [],
      deletedProgress: history?.deletedProgress,
      ...(latest ? { lastPlaybackAt: latest } : {}),
    }
  })
  if (
    merged.profiles.length > 6 ||
    merged.addons.length > 100 ||
    merged.profiles.some((p) => p.library.length > 2000)
  )
    throw Error('Synchronization limit exceeded')
  const activeProfileId = merged.profiles.some((p) => p.id === local.activeProfileId)
    ? local.activeProfileId
    : merged.profiles[0]?.id
  const profile = merged.profiles.find((p) => p.id === activeProfileId)
  if (!profile) throw Error('No synchronized profile')
  return mergePlaybackState(
    normalizeState({
      ...merged,
      activeProfileId,
      library: profile.library,
      settings: profile.settings,
      progress: profile.progress,
      deletedProgress: profile.deletedProgress,
      collections: profile.collections,
    }),
    r.profiles,
  )
}

type Revision = { version: number; state: UserState | null; changes?: number }
type PlaybackFields = Pick<UserState['profiles'][number], 'id' | 'progress' | 'deletedProgress' | 'lastPlaybackAt'>

export function playbackRevision(base: UserState, version: number, patch: { version: number; profiles?: PlaybackFields[] }): Revision | undefined {
  if (patch.version !== version + 1 || !Array.isArray(patch.profiles) ||
      patch.profiles.length !== base.profiles.length || !patch.profiles.every(validHistory)) return
  const byId = new Map(patch.profiles.map(p => [p.id, p]))
  if (!base.profiles.every(p => byId.has(p.id))) return
  const profiles = base.profiles.map(profile => {
    const { progress, deletedProgress, lastPlaybackAt } = byId.get(profile.id)!
    return { ...profile, progress, deletedProgress, lastPlaybackAt }
  })
  const active = profiles.find(p => p.id === base.activeProfileId)
  if (!active) return
  return { changes: 1, version: patch.version, state: {
    ...base, profiles, progress: active.progress, deletedProgress: active.deletedProgress,
  } }
}

export async function synchronizeAccount(
  local: UserState,
  baseline: UserState | null,
  token: string,
  request = api,
  options?: { playbackFrom?: number; capability: (enabled: boolean) => void },
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let delta: Revision | undefined
    if (!attempt && options?.playbackFrom !== undefined && baseline) {
      const version = options.playbackFrom
      const patch = await request<{ version: number; profiles?: PlaybackFields[] }>(
        '/account/sync/changes', 'POST', { version, readProgress: true }, token,
      ).catch(() => undefined)
      if (patch) delta = playbackRevision(baseline, version, patch)
    }
    const remote = delta ?? readRevision(await request<Revision>('/account/sync', 'GET', undefined, token))
    options?.capability(remote.changes === 1)
    const state = mergeAccount(baseline, local, remote.state)
    if (remote.state) {
      // Devices may be watching different profiles. Compare the same active
      // projection so that their revision listeners cannot wake each other up.
      const saved = syncSnapshot(remote.state)
      const aligned = state.activeProfileId === saved.activeProfileId
        ? state : switchProfile(state, saved.activeProfileId)
      if (sameSnapshot(saved, aligned)) return { state, version: remote.version }
    }
    try {
      const saved = await request<{ version: number }>(
        '/account/sync',
        'PUT',
        { version: remote.version, state },
        token,
      )
      if (!Number.isSafeInteger(saved?.version) || saved.version < 0)
        throw Error('Invalid synchronization revision')
      return { state, version: saved.version }
    } catch (error) {
      if ((error as { status?: number }).status !== 409 || attempt === 2) throw error
    }
  }
  throw Error('Synchronization conflict')
}

export function useAccountSync(
  state: UserState,
  setState: Dispatch<SetStateAction<UserState>>,
  token: string,
  account: string,
  ready: boolean,
  setVersion: Dispatch<SetStateAction<number>>,
) {
  const modern = useRef(false)
  const acknowledged = useRef<PlaybackFields[] | undefined>(undefined)
  const current = useRef(state)
  current.current = state
  const lastChanges = useRef<unknown>(undefined)
  const run = useRef<() => Promise<void>>(async () => {})
  const [reauthenticate, setReauthenticate] = useState(false)
  const [status, setStatus] = useState({ syncing: false, error: '', lastSync: 0 })
  const trigger = useCallback(() => run.current(), [])
  useEffect(() => {
    lastChanges.current = undefined
    setReauthenticate(false)
    setStatus({ syncing: false, error: '', lastSync: 0 })
    modern.current = false
    acknowledged.current = undefined
    if (!ready || !token || !account) return
    let lastFull = 0, playbackFrom: number | undefined, disabledUntil = 0
    let active = true,
      baseline: UserState | null = null,
      persisted: UserState | undefined,
      version = -1
    const owner = account.trim().toLowerCase()
    let refused = false
    const unauthorized = (error: unknown) => {
      if (!active || (error as { status?: number } | null)?.status !== 401) return false
      // An expired session cannot recover by polling. Keep the local state and
      // the last common snapshot intact until this account signs in again.
      refused = true
      setReauthenticate(true)
      setStatus(s => ({ ...s, syncing: false, error: '' }))
      return true
    }
    let loaded = false
    const queue = createSyncQueue(async () => {
      if (!active || refused || !navigator.onLine) return
      setStatus((s) => ({ ...s, syncing: true, error: '' }))
      try {
        if (!loaded) {
          const raw = await readSecure('accountSync')
          if (!active || refused) return
          if (raw) {
            const saved = JSON.parse(raw)
            if (!saved || typeof saved.account !== 'string') throw Error('Invalid sync baseline')
            if (saved.account === owner) baseline = readSnapshot(saved.state)
          }
          loaded = true
        }
        const sent = current.current
        const hint = playbackFrom
        playbackFrom = undefined
        const result = await synchronizeAccount(sent, baseline, token, api, {
          playbackFrom: hint === version ? hint : undefined,
          capability: enabled => {
            if (active) modern.current = enabled && Date.now() >= disabledUntil
          },
        })
        if (!active) return
        // A periodic reconciliation still reads the server. Skip both vault
        // writes only for the exact local state previously saved by this session
        // and an unchanged server snapshot (older servers may reuse a version).
        const local = current.current
        // Never echo a remote progress update back through the playback queue.
        if (modern.current) acknowledged.current = result.state.profiles
        if (
          persisted !== sent ||
          local !== sent ||
          version !== result.version ||
          !sameSnapshot(baseline, result.state)
        ) {
          const apply = (now: UserState) => {
            const next = now === sent
              ? { ...result.state } : mergeAccount(sent, now, result.state, 'in-flight')
            next.pendingImports = now.pendingImports?.filter(
              (p) => p.account !== owner || !sent.pendingImports?.some((s) => s.id === p.id),
            )
            return sameSnapshot(now, next) ? now : next
          }
          const merged = apply(local)
          current.current = merged
          setState((now) => (now === local ? merged : apply(now)))
          persisted = undefined
          if (!(await persistAccountSync(owner, merged, result.state, () => active))) return
          persisted = merged
        }
        if (hint === undefined) lastFull = Date.now()
        baseline = result.state
        version = result.version
        setVersion(result.version)
        setStatus({ syncing: false, error: '', lastSync: Date.now() })
      } catch (error) {
        if (unauthorized(error)) return
        lastFull = 0
        if (active)
          setStatus((s) => ({
            ...s,
            syncing: false,
            error: error instanceof Error ? error.message : 'Synchronization unavailable',
          }))
      }
    })
    const sync = () =>
      queue.request().catch(() => {
        if (active)
          setStatus((s) => ({ ...s, syncing: false, error: 'Synchronization unavailable' }))
      })
    run.current = sync
    const visible = () => {
      if (document.visibilityState === 'visible') void sync()
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden' && (!modern.current || !lastFull || Date.now() - lastFull >= 300_000))
        void sync()
    }, 30000)
    // Read only the revision while idle. Download/merge the snapshot as soon as
    // another device changes addons, profiles, settings or playback.
    let changesTimer: number
    const listen = async () => {
      if (!active || refused) return
      const started = Date.now()
      let received = false
      try {
        if (!navigator.onLine || document.visibilityState === 'hidden') return
        const from = version
        const watch = modern.current && from >= 0
        const result = watch
          ? await api<{ version: number; playbackOnly?: boolean }>('/account/sync/changes', 'POST', { version: from }, token)
          : await api<{ version: number; playbackOnly?: boolean }>('/account/sync/version', 'GET', undefined, token)
        if (active && Number.isSafeInteger(result?.version) && result.version !== version && from === version) {
          if (watch && result.playbackOnly && result.version === from + 1) playbackFrom = from
          await sync()
          received = watch && version > from
        }
      } catch (error) {
        if (unauthorized(error)) return
        if (active && modern.current) {
          modern.current = false
          disabledUntil = Date.now() + 60_000
        }
      } finally {
        // Re-arm immediately on a commit or after a long hold. Keep the
        // legacy cadence if an endpoint returns quickly without a change.
        if (active && !refused) {
          const delay = received ? 0 : Math.max(0, 1500 - (Date.now() - started))
          changesTimer = window.setTimeout(listen, delay)
        }
      }
    }
    changesTimer = window.setTimeout(listen, 500)
    window.addEventListener('online', sync)
    window.addEventListener('focus', sync)
    document.addEventListener('visibilitychange', visible)
    return () => {
      active = false
      queue.stop()
      run.current = async () => {}
      clearInterval(timer)
      clearTimeout(changesTimer)
      window.removeEventListener('online', sync)
      window.removeEventListener('focus', sync)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [token, account, ready, setState, setVersion])
  // Keep the immutable lists by reference. A playback tick does not require
  // serializing every profile's library or public preferences during render.
  useEffect(() => {
    if (!ready || !token || !account) return
    const changes = {
      addons: state.addons,
      profiles: snapshotState(state).profiles.map(
        ({ progress: _p, lastPlaybackAt: _t, ...p }) => p,
      ),
      pending: state.pendingImports,
    }
    const unchanged = sameSnapshot(lastChanges.current, changes)
    lastChanges.current = changes
    if (!unchanged) void trigger()
  }, [state, trigger, ready, token, account, setState, setVersion])
  return { ...status, reauthenticate, sync: trigger, modern, acknowledged }
}
