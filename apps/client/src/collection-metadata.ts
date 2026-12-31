import { useEffect, useMemo, useState } from 'react'
import { metadata } from './addons'
import { locale } from './i18n'
import { collectionKey } from './library-key'
import { needsCollectionMetadata, numericFields } from './collection-rules'
import type { Addon, Collection, Meta } from './types'

const cache = new Map<string, { at: number; meta: Meta }>()
const empty: Meta[] = []

// Automatic rules and numeric sorting compare every title. Manual lists only
// need their own entries. A missing poster alone must not start a full scan.
export function collectionMetadataPlan(
  library: Meta[],
  collections: Collection[] | undefined,
  librarySort: string,
) {
  if (numericFields.has(librarySort) || collections?.some(c =>
    needsCollectionMetadata(c.rules) || (c.sort && numericFields.has(c.sort)) ||
    c.sortRules?.some(s => numericFields.has(s.key))
  )) return 'all' as const
  const manual = [...new Set(collections?.flatMap(c => c.items))].sort()
  return manual.length || library.some(m => !m.poster) ? manual : null
}

export function useCollectionMetadata(
  library: Meta[],
  addons: Addon[],
  enabled: boolean,
  profile: string,
  plan: ReturnType<typeof collectionMetadataPlan> = 'all',
) {
  const [result, setResult] = useState<{
    scope: string
    metas: Meta[]
    loading: boolean
    failed: number
  }>({ scope: '', metas: [], loading: false, failed: 0 })
  const language = locale()
  const prefix = useMemo(() => JSON.stringify([profile, language,
    addons.map(a => [a.url, a.enabled, a.manifest.version])]), [profile, language, addons])
  // A poster being filled must not cancel the workers repairing its neighbours.
  const scope = useMemo(() => enabled && plan !== null
    ? JSON.stringify([prefix, library.map(collectionKey), plan]) : '', [prefix, library, enabled, plan])
  useEffect(() => {
    if (!scope || plan === null) return
    const controller = new AbortController()
    let active = true,
      index = 0,
      failed = 0
    const found: Meta[] = []
    const manual = plan === 'all' ? null : new Set(plan)
    const pending = library.filter((m) => {
      const key = collectionKey(m)
      if (manual && m.poster && !manual.has(key)) return false
      const saved = cache.get(prefix + key)
      if (saved && Date.now() - saved.at < 6 * 3600000) {
        found.push(saved.meta)
        return false
      }
      return true
    })
    setResult({ scope, metas: [...found], loading: pending.length > 0, failed: 0 })
    pending.sort((a, b) => Number(!!a.poster) - Number(!!b.poster))
    if (!pending.length) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const publish = () => {
      timer = undefined
      if (active) setResult({ scope, metas: [...found], loading: true, failed })
    }
    const work = async () => {
      while (active && index < pending.length) {
        const m = pending[index++]
        try {
          const full = await metadata(addons, m, { lane: 'prefetch', signal: controller.signal })
          if (!active) return
          if (full.metadataStatus === 'unavailable') failed++
          else {
            cache.delete(prefix + collectionKey(m))
            if (cache.size >= 2500) cache.delete(cache.keys().next().value!)
            cache.set(prefix + collectionKey(m), { at: Date.now(), meta: full })
            found.push(full)
          }
        } catch {
          failed++
        }
        if (active) timer ??= setTimeout(publish, 100)
      }
    }
    void Promise.all(Array.from({ length: 4 }, work)).finally(() => {
      clearTimeout(timer)
      if (active) setResult({ scope, metas: [...found], loading: false, failed })
    })
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [scope])
  return scope && result.scope === scope ? result : { metas: empty, loading: !!scope, failed: 0 }
}
