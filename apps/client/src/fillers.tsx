import { useEffect, useMemo, useRef, useState } from 'react'
import { ListChecks, RotateCw } from 'lucide-react'
import { json } from './addons'
import { isGrouped } from './anime-seasons'
import { changeLocal, loadLocal } from './local-scope'
import { t } from './i18n'
import type { Meta } from './types'

type Video = NonNullable<Meta['videos']>[number]
interface Guide {
  id: string
  skip?: boolean
  updated?: number
  ids?: string[]
  known?: number
  manual?: [string, boolean][]
}
const key = (m: Meta) => JSON.stringify([m.type, m.id])
function lookupId(m: Meta) {
  const id = m.malId ?? m.idMal ?? m.id.match(/^mal:(\d+)$/)?.[1]
  return /^[1-9]\d{0,8}$/.test(String(id)) ? String(id) : undefined
}
// Never align a season-relative number with an absolute list for a different season.
export function unambiguous(m: Meta) {
  const rows = m.videos?.filter((v) => (v.season ?? 1) > 0) ?? []
  return (
    !isGrouped(m) &&
    rows.length > 0 &&
    rows.length <= 3000 &&
    rows.every(
      (v) => (v.season ?? 1) === 1 && Number.isInteger(v.episode) && Number(v.episode) > 0,
    ) &&
    new Set(rows.map((v) => v.episode)).size === rows.length
  )
}
async function requestGuide(m: Meta, signal: AbortSignal) {
  let mal = lookupId(m)
  if (!mal && /^kitsu:\d+$/.test(m.id)) {
    const map = await json<{
      data?: { attributes?: { externalSite?: string; externalId?: string } }[]
    }>(
      'https://kitsu.io/api/edge/anime/' + m.id.slice(6) + '/mappings?page[limit]=20',
      'detail',
      signal,
    )
    mal = map.data?.find((row) => row?.attributes?.externalSite === 'myanimelist/anime')?.attributes
      ?.externalId
  }
  if (!mal || !/^[1-9]\d{0,8}$/.test(mal) || !unambiguous(m)) throw Error()
  const byNumber = new Map(
    m.videos?.filter((v) => (v.season ?? 1) > 0).map((v) => [v.episode, v.id]),
  )
  const ids = new Set<string>(),
    known = new Set<string>()
  for (let page = 1; page <= 30; page++) {
    if (page > 1) await new Promise((r) => setTimeout(r, 450))
    const response = await json<{
      data?: { mal_id?: number; filler?: boolean }[]
      pagination?: { has_next_page?: boolean }
    }>('https://api.jikan.moe/v4/anime/' + mal + '/episodes?page=' + page, 'detail', signal)
    if (!Array.isArray(response.data)) throw Error()
    for (const entry of response.data) {
      const id = byNumber.get(entry?.mal_id)
      if (!id || typeof entry.filler !== 'boolean') continue
      known.add(id)
      if (entry.filler) ids.add(id)
    }
    if (!response.pagination?.has_next_page || known.size >= byNumber.size) break
    if (page === 30) throw Error()
  }
  if (!known.size) throw Error()
  return { ids: Array.from(ids), known: known.size, updated: Date.now() }
}
export function identifyFillers(m: Meta, guide?: Guide) {
  const ids = new Set(guide?.ids)
  const changes = new Map(guide?.manual)
  return new Set(
    m.videos?.filter((v) => changes.get(v.id) ?? v.filler ?? ids.has(v.id)).map((v) => v.id),
  )
}
export function useGuides(scope: string, ready: boolean) {
  const partition = JSON.stringify(['episodes', scope])
  const [data, set] = useState<{ partition: string; rows: Guide[] }>()
  const [failed, error] = useState(false)
  useEffect(() => {
    if (!ready) return
    let live = true
    error(false)
    void loadLocal<Guide[]>('profileTools', partition)
      .then((rows) => {
        if (live) set({ partition, rows: rows ?? [] })
      })
      .catch(() => {
        if (live) error(true)
      })
    return () => {
      live = false
    }
  }, [partition, ready])
  const rows = data?.partition === partition ? data.rows : undefined
  const get = (m: Meta) => rows?.find((g) => g.id === key(m))
  function update(m: Meta, patch: Partial<Guide>) {
    const id = key(m)
    const apply = (all: Guide[] = []) =>
      [{ ...all.find((g) => g.id === id), ...patch, id }, ...all.filter((g) => g.id !== id)].slice(
        0,
        100,
      )
    if (!rows) return
    set((current) =>
      current?.partition === partition ? { partition, rows: apply(current.rows) } : current,
    )
    error(false)
    void changeLocal<Guide[]>('profileTools', partition, apply).catch(() => error(true))
  }
  return {
    get,
    update,
    ready: !!rows,
    failed,
    skip: (m: Meta) => (get(m)?.skip ? identifyFillers(m, get(m)) : undefined),
  }
}
export type Guides = ReturnType<typeof useGuides>
export function FillerGuide({
  m,
  guides,
  ids,
  online,
}: {
  m: Meta
  guides: Guides
  ids: Set<string>
  online: boolean
}) {
  const state = guides.get(m)
  const [busy, working] = useState(false),
    [failed, error] = useState(false)
  const controller = useRef<AbortController | undefined>(undefined)
  const fetchable = useMemo(
    () => unambiguous(m) && (!!lookupId(m) || /^kitsu:\d+$/.test(m.id)),
    [m],
  )
  useEffect(() => () => controller.current?.abort(), [m])
  async function fetchGuide() {
    const job = (controller.current = new AbortController())
    working(true)
    error(false)
    try {
      const data = await requestGuide(m, job.signal)
      if (!job.signal.aborted) guides.update(m, data)
    } catch {
      if (!job.signal.aborted) error(true)
    } finally {
      if (controller.current === job) working(false)
    }
  }
  return (
    <details className="filler-guide">
      <summary>
        <ListChecks size={18} />
        {t('Guide des fillers')}
        <span>{t('{n} repérés', { n: ids.size })}</span>
      </summary>
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!state?.skip}
            disabled={!guides.ready}
            onChange={(e) => guides.update(m, { skip: e.target.checked })}
          />
          {t('Ignorer les fillers en lecture automatique')}
        </label>
        {fetchable && online && (
          <button
            className="secondary"
            disabled={busy || !guides.ready}
            onClick={() => void fetchGuide()}
          >
            <RotateCw size={17} />
            {busy ? t('Chargement…') : t('Actualiser avec Jikan')}
          </button>
        )}
      </div>
      <small>
        {t('Un épisode reste accessible en le sélectionnant. Corrigez son statut dans son menu.')}
      </small>
      {fetchable && (
        <small>
          {t(
            'Actualisation facultative par identifiant de série auprès de Jikan et, si nécessaire, de Kitsu.',
          )}
        </small>
      )}
      {state?.updated && (
        <small>{t('Jikan · {n} épisodes vérifiés', { n: state.known ?? 0 })}</small>
      )}
      {(failed || guides.failed) && (
        <small role="alert">{t('Guide indisponible. Vos repères existants sont conservés.')}</small>
      )}
    </details>
  )
}
export function FillerChoice({
  m,
  video,
  guides,
  active,
}: {
  m: Meta
  video: Video
  guides: Guides
  active: boolean
}) {
  const manual = guides.get(m)?.manual ?? [],
    others = manual.filter(([id]) => id !== video.id)
  return (
    <div className="filler-edit">
      <button
        className="secondary"
        disabled={!guides.ready}
        onClick={() => guides.update(m, { manual: [...others, [video.id, !active]] })}
      >
        {active ? t('Garder cet épisode dans l’histoire') : t('Marquer comme filler')}
      </button>
      {others.length !== manual.length && (
        <button
          className="icon"
          aria-label={t('Réinitialiser')}
          onClick={() => guides.update(m, { manual: others })}
        >
          <RotateCw size={16} />
        </button>
      )}
    </div>
  )
}
