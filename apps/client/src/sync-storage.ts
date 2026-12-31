import { writeSecure } from './platform'
import { snapshotState } from './preferences'
import type { UserState } from './types'

// API validators may reorder object fields or omit undefined values. Compare
// the JSON data without serializing whole libraries. Array order still matters.
export function sameSnapshot(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      if (!sameSnapshot(a[i], b[i])) return false
    }
    return true
  }
  if (Array.isArray(b)) return false
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>
  let count = 0
  for (const key of Object.keys(left)) {
    if (left[key] === undefined) continue
    if (!Object.hasOwn(right, key) || !sameSnapshot(left[key], right[key])) return false
    count++
  }
  for (const key of Object.keys(right)) {
    if (right[key] !== undefined) count--
  }
  return count === 0
}

// The merge baseline must never get ahead of the durable local snapshot.
// After interruption between these writes, the older baseline can safely
// reconcile the newer local state; the reverse can resurrect stale deletions.
export async function persistAccountSync(
  account: string,
  local: UserState,
  baseline: UserState,
  active: () => boolean,
  write = writeSecure,
) {
  if (!active()) return false
  await write('state', JSON.stringify(snapshotState(local)))
  if (!active()) return false
  await write('accountSync', JSON.stringify({ account, state: baseline }))
  return active()
}
