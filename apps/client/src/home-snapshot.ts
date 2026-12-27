import { useEffect, useState } from 'react'
import { changeLocal, loadLocal } from './local-scope'
import { parseAddonMeta } from './addon-responses'
import type { Meta } from './types'

export type Snapshot = { catalogue: Meta[]; rows: [string, Meta[]][] }
function compact(items: Meta[], max: number) {
  return items.slice(0, max).flatMap((m) => {
    const { videos, trailers, trailerStreams, ...data } = m
    const meta = parseAddonMeta({
      ...data,
      description: m.description?.slice(0, 380),
      cast: m.cast?.slice(0, 14),
    })
    return meta && JSON.stringify(meta).length < 4500 ? [meta] : []
  })
}
export function useSnapshot(key: string, ready: boolean) {
  const [snapshot, show] = useState<{ key: string; data: Snapshot }>()
  useEffect(() => {
    if (!ready) return
    let alive = true
    void loadLocal<Snapshot>('homeSnapshot', key, 7 * 86400000)
      .then((data) => {
        if (!alive || !Array.isArray(data?.catalogue) || !Array.isArray(data.rows)) return
        show({
          key,
          data: {
            catalogue: compact(data.catalogue, 96),
            rows: data.rows
              .filter((e) => typeof e?.[0] === 'string' && Array.isArray(e[1]))
              .map(([k, v]) => [k, compact(v, 20)]),
          },
        })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [key, ready])
  return ready && snapshot?.key === key ? snapshot.data : undefined
}
export function useSaveSnapshot(
  key: string,
  ready: boolean,
  catalogue: Meta[],
  rows: Map<string, Meta[]>,
) {
  useEffect(() => {
    if (!ready || (!catalogue.length && !rows.size)) return
    const id = setTimeout(() => {
      const latest = compact(catalogue, 96)
      const changed = [...rows]
        .filter(([, v]) => v.length)
        .slice(0, 16)
        .map(([k, v]): [string, Meta[]] => [k, compact(v, 20)])
      void changeLocal<Snapshot>('homeSnapshot', key, (previous) => ({
        catalogue: latest.length ? latest : (previous?.catalogue ?? []),
        rows: [
          ...new Map([...changed, ...(previous?.rows ?? []).filter(([id]) => !rows.has(id))]),
        ].slice(0, 16),
      })).catch(() => {})
    }, 1100)
    return () => clearTimeout(id)
  }, [key, ready, catalogue, rows])
}
