import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import type { Settings } from './types'

const encoder = new TextEncoder()
const tagged = /^id1:[0-9a-f]{64}$/
export const opaqueId = (value: string) => 'id1:' + bytesToHex(sha256(encoder.encode(value)))
// Avoid hashing a long manifest for each item in a large, repeatedly sorted list.
const providers = new Map<string, string>()
export function providerId(raw: string) {
  let key = providers.get(raw)
  if (!key) {
    key = opaqueId(raw)
    if (providers.size >= 128) providers.clear()
    providers.set(raw, key)
  }
  return key
}
export function clearIdentities() {
  providers.clear()
}
export function matchesProvider(raw: string, saved: string) {
  return tagged.test(saved) ? providerId(raw) === saved : raw === saved
}
export function upgradeSources(s: Settings): Settings {
  if (s?.sourceFilters?.provider?.includes('://'))
    s = {
      ...s,
      sourceFilters: { ...s.sourceFilters, provider: providerId(s.sourceFilters.provider) },
    }
  if (!s?.sourcePreferences?.length) return s
  let changed = false
  const rows = s.sourcePreferences.map((row) => {
    const provider =
      typeof row.provider === 'string' && row.provider.includes('://')
        ? providerId(row.provider)
        : row.provider
    const convert = (v?: string) => (v && !tagged.test(v) ? opaqueId(v) : v)
    const fingerprint = convert(row.fingerprint)
    const bingeGroup = convert(row.bingeGroup)
    if (
      provider === row.provider &&
      fingerprint === row.fingerprint &&
      bingeGroup === row.bingeGroup
    )
      return row
    changed = true
    return { ...row, provider, fingerprint, bingeGroup }
  })
  return changed ? { ...s, sourcePreferences: rows } : s
}
