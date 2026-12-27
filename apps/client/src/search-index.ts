import type { PrimioPlugin } from '@primio/sdk'
import { collectionKey } from './library-key'
import { fuzzyMatcher } from './discovery'
import { seriesName } from './taste'
import type { Meta } from './types'
import { defaultWatchOrder } from './watch-collections'

export const fields = [
  'Tous',
  'Titres',
  'Acteurs',
  'Réalisation',
  'Personnages',
  'Univers',
] as const
export type Field = (typeof fields)[number]
export function searchIndex(items: Meta[], plugins: PrimioPlugin[] = []) {
  const entries = new Map<string, Meta>()
  for (const item of items) {
    const key = collectionKey(item)
    const previous = entries.get(key)
    entries.set(
      key,
      previous
        ? {
            ...previous,
            ...Object.fromEntries(Object.entries(item).filter(([, v]) => v !== undefined)),
          }
        : item,
    )
  }
  for (const plugin of plugins) {
    if (plugin.enabled === false) continue
    for (const entry of defaultWatchOrder(plugin)?.entries ?? []) {
      const key = collectionKey(entry)
      entries.set(key, { ...entry, ...entries.get(key), universe: plugin.name })
    }
  }
  return [...entries.values()]
}
const normalized = new WeakMap<Meta[], Map<string, string>>()
export function lookup(index: Meta[], query: string, field: Field = 'Tous') {
  if (!query.trim()) return []
  let prepared = normalized.get(index)
  if (!prepared) {
    prepared = new Map()
    normalized.set(index, prepared)
  }
  const match = fuzzyMatcher(query, prepared)
  const scores = new Map<string, number>()
  const output: { m: Meta; score: number; why?: string }[] = []
  for (const m of index) {
    let score = 0,
      why: string | undefined
    const test = (category: Field, values: string[] | undefined, bonus: number) => {
      if (field !== 'Tous' && field !== category) return
      for (const value of (values ?? []).slice(0, 100)) {
        if (typeof value !== 'string') continue
        const text = value.slice(0, 200)
        let quality = scores.get(text)
        if (quality === undefined) {
          quality = match(text)
          if (scores.size < 40000) scores.set(text, quality)
        }
        if (quality && quality + bonus > score) {
          score = quality + bonus
          why = category === 'Titres' ? undefined : value
        }
      }
    }
    test('Titres', [m.name], 10)
    if (score < 110 && (query.length >= 2 || field !== 'Tous')) {
      test('Acteurs', m.cast, 3)
      test('Réalisation', m.director, 3)
      test('Personnages', m.characters, 2)
      test('Univers', [m.universe || seriesName(m.name)].filter(Boolean), 1)
    }
    if (score) output.push({ m, score, why })
  }
  return output.sort((a, b) => b.score - a.score)
}
