import { normalizeState } from './preferences'
import type { UserState } from './types'

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const id = (value: unknown) => typeof value === 'string' && value.trim().length > 0
const entries = (value: unknown, valid: (item: Record<string, unknown>) => boolean) =>
  Array.isArray(value) && value.every(item => object(item) && valid(item))
const title = (item: Record<string, unknown>) => id(item.id) && id(item.type) && typeof item.name === 'string'
const datedVideo = (item: Record<string, unknown>) =>
  id(item.type) && id(item.videoId) && Number.isFinite(item.updatedAt)
const playback = (item: Record<string, unknown>) =>
  title(item) && datedVideo(item) && Number.isFinite(item.position) && Number.isFinite(item.duration)

export function validHistory(value: unknown) {
  return object(value) && id(value.id) && entries(value.progress, playback) &&
    (value.deletedProgress === undefined || entries(value.deletedProgress, datedVideo)) &&
    (value.lastPlaybackAt === undefined || Number.isFinite(value.lastPlaybackAt))
}

function validLists(value: Record<string, unknown>) {
  return (value.library === undefined || entries(value.library, title)) &&
    (value.progress === undefined || entries(value.progress, playback)) &&
    (value.deletedProgress === undefined || entries(value.deletedProgress, datedVideo)) &&
    (value.collections === undefined || entries(value.collections, item =>
      id(item.id) && typeof item.name === 'string' && Array.isArray(item.items) &&
      item.items.every(key => typeof key === 'string'))) &&
    (value.settings === undefined || object(value.settings))
}

// Never allow createState() defaults to replace unreadable data. Old snapshots
// without profiles remain supported, as do missing copies of the active lists.
export function readSnapshot(value: unknown): UserState {
  if (
    !object(value) || !validLists(value) ||
    (value.addons !== undefined && !entries(value.addons, addon =>
      id(addon.url) && typeof addon.enabled === 'boolean')) ||
    (value.pendingImports !== undefined && !entries(value.pendingImports, item =>
      id(item.id) && id(item.account) && id(item.profileId) && Array.isArray(item.library) &&
      Array.isArray(item.addons)))
  ) throw Error('Invalid snapshot')
  const raw = value as Partial<UserState>
  // The host is also rendered for disabled or unavailable providers.
  for (const addon of raw.addons ?? []) new URL(addon.url)
  if (raw.profiles === undefined) {
    if (!raw.library && !raw.progress) throw Error('Invalid legacy snapshot')
    return normalizeState(raw)
  }
  if (!Array.isArray(raw.profiles) || !raw.profiles.length ||
      !raw.profiles.every(p => object(p) && id(p.id) && Array.isArray(p.library) &&
        Array.isArray(p.progress) && validLists(p)) ||
      new Set(raw.profiles.map(p => p.id)).size !== raw.profiles.length)
    throw Error('Invalid profiles')
  const active = raw.activeProfileId === undefined
    ? raw.profiles[0] : raw.profiles.find(p => p.id === raw.activeProfileId)
  if (!active) throw Error('Invalid active profile')
  return normalizeState({
    ...raw,
    library: raw.library ?? active.library,
    progress: raw.progress ?? active.progress,
    collections: raw.collections ?? active.collections,
    deletedProgress: raw.deletedProgress ?? active.deletedProgress,
    settings: raw.settings ?? active.settings,
  })
}

export function readRevision<T extends { version: number; state: UserState | null }>(value: T) {
  if (!value || !Number.isSafeInteger(value.version) || value.version < 0 || (value.version > 0 && value.state === null))
    throw Error('Invalid synchronization revision')
  return { ...value, state: value.state === null ? null : readSnapshot(value.state) }
}
