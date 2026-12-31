import { readSecure, writeSecure } from './platform'
import { opaqueId } from './source-identity'

const buckets = [
  'catalogPages',
  'lumioSessions',
  'liveChannels',
  'simklLinks',
  'profileTools',
  'homeSnapshot',
  'searchHistory',
  'libraryBin',
  'sourceHealth',
  'tasteMemory',
  'familyRules',
] as const
export type Bucket = (typeof buckets)[number]
const durable = (bucket:Bucket) => bucket==='familyRules'||bucket==='liveChannels'||bucket==='simklLinks'
export type Owner = { owner?: string; member?: string }
export const accountOwner = (account: string) => opaqueId('account:' + account.trim().toLowerCase())
export const memberOwner = (owner: string, profile: string) =>
  opaqueId(JSON.stringify([owner, profile]))
// Different languages, provider configurations and tools have their own cache
// keys. Keep an opaque owner on writes to target deletion across those variants.
export function localOwner(scope: string): Owner {
  try {
    let partition = JSON.parse(scope)
    if (!Array.isArray(partition)) return {}
    if (partition[0] === 'episodes') partition = JSON.parse(partition[1])
    else if (typeof partition[0] === 'string' && partition[0].startsWith('['))
      partition = JSON.parse(partition[0])
    if (
      !Array.isArray(partition) ||
      typeof partition[0] !== 'string' ||
      typeof partition[1] !== 'string'
    )
      return {}
    const owner = accountOwner(partition[0])
    return { owner, member: memberOwner(owner, partition[1]) }
  } catch {
    return {}
  }
}
interface Entry extends Owner {
  id: string
  at: number
  value: unknown
}
const pending = new Map<string, Promise<void>>()
const bytes = new TextEncoder()
export async function scopeId(scope: string) {
  const digest = await crypto.subtle.digest('SHA-256', bytes.encode(scope))
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
}
async function entries(bucket: Bucket, read = readSecure): Promise<Entry[]> {
  const raw = await read(bucket)
  const data = raw ? JSON.parse(raw) : []
  const valid = Array.isArray(data)
    ? data.filter((v) => typeof v?.id === 'string' && Number.isFinite(v.at))
    : []
  if (
    durable(bucket) &&
    (!Array.isArray(data) ||
      data.length !== valid.length ||
      valid.some((v) => !v.value || !/^[a-f0-9]{64}$/.test(v.id)))
  )
    throw Error('Profile data unavailable')
  return valid
}
export const isGuestScope = (scope: string) => scope.includes('"primio-guest-')
export async function loadLocal<T>(
  bucket: Bucket,
  scope: string,
  age = Infinity,
): Promise<T | undefined> {
  if (bucket !== 'familyRules' && isGuestScope(scope)) return
  const id = await scopeId(scope)
  await pending.get(bucket)?.catch(() => {})
  const found = (await entries(bucket)).find((e) => e.id === id)
  return found && Date.now() - found.at < age ? (found.value as T) : undefined
}
export function changeLocal<T>(
  bucket: Bucket,
  scope: string,
  update: (value: T | undefined) => T | undefined,
) {
  if (bucket !== 'familyRules' && isGuestScope(scope)) return Promise.resolve()
  return changeScopes<T>(bucket, [scope], (values) => [update(values[0])])
}

// A single encrypted write keeps paired profiles consistent, including when
// a relationship is removed or replaced while the quota is being updated.
export function changeScopes<T>(
  bucket: Bucket,
  scopes: string[],
  update: (values: (T | undefined)[]) => (T | undefined)[],
) {
  return serialize(bucket, async () => {
    const ids = await Promise.all(scopes.map(scopeId))
    if (!ids.length || new Set(ids).size !== ids.length) throw Error('Invalid profile selection')
    const previous = await entries(bucket)
    const values = update(
      ids.map((id) => previous.find((v) => v.id === id)?.value as T | undefined),
    )
    if (values.length !== ids.length) throw Error('Invalid profile data')
    const next = previous.filter((e) => !ids.includes(e.id))
    values.forEach((value, i) => {
      if (value !== undefined)
        next.unshift({ id: ids[i], ...localOwner(scopes[i]), at: Date.now(), value })
    })
    const parts: string[] = []
    let used = 2
    // Never evict another profile’s rules, linked accounts or playlists.
    if (durable(bucket) && next.length > 500) throw Error('Profile limit')
    for (const entry of next.slice(0, durable(bucket) ? 500 : 40)) {
      const part = JSON.stringify(entry)
      const size = bytes.encode(part).length + 1
      if (used + size > 1_900_000) {
        if (!parts.length || durable(bucket)) throw Error('Local entry is too large')
        continue
      }
      parts.push(part)
      used += size
    }
    await writeSecure(bucket, '[' + parts.join(',') + ']')
  })
}
function serialize(bucket: Bucket, task: () => Promise<void>) {
  const operation = (pending.get(bucket) ?? Promise.resolve()).catch(() => {}).then(task)
  pending.set(bucket, operation)
  const clear = () => {
    if (pending.get(bucket) === operation) pending.delete(bucket)
  }
  void operation.then(clear, clear)
  return operation
}
export async function clearSnapshots() {
  await Promise.all(
    (['homeSnapshot', 'catalogPages'] as const).map((bucket) =>
      serialize(bucket, () => writeSecure(bucket, '')),
    ),
  )
}

export async function removeProfileEntries(
  owner: string,
  profile?: string,
  read = readSecure,
  write = writeSecure,
) {
  if (!/^id1:[0-9a-f]{64}$/.test(owner) || (!profile && owner === accountOwner('local')))
    throw Error('Invalid local owner')
  const member = profile ? memberOwner(owner, profile) : undefined
  const keep = (row: Owner) =>
    row.owner !== owner || (member !== undefined && row.member !== member)
  const work = buckets.map((bucket) =>
    serialize(bucket, async () => {
      const previous = await entries(bucket, read)
      const next = previous.filter(keep)
      let changed = next.length !== previous.length
      if (bucket === 'familyRules' && profile) {
        for (const row of next) {
          if (row.owner !== owner) continue
          const data = row.value as { duos?: { partner: string }[] }
          if (Array.isArray(data.duos) && data.duos.some((d) => d.partner === profile)) {
            row.value = { ...data, duos: data.duos.filter((d) => d.partner !== profile) }
            changed = true
          }
        }
      }
      if (changed) await write(bucket, JSON.stringify(next))
    }),
  )
  const results = await Promise.allSettled(work)
  const error = results.find((v) => v.status === 'rejected')
  if (error) throw error.reason
  return keep
}
