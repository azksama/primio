import { catalog } from './addons'
import { canonicalGenre } from './genres'
import type { Addon, Manifest, Meta } from './types'

export interface CatalogTarget {
  addon: Addon
  catalog: NonNullable<Manifest['catalogs']>[number]
  anime?: boolean
  genre?: string
  localGenre?: string
}
export function catalogTargets(
  addons: Addon[],
  type: string,
  choice: string,
  query: string,
  anime = false,
  genre = '',
  includeRequired = false,
): CatalogTarget[] {
  const targets: CatalogTarget[] = []
  for (const addon of addons) {
    if (!addon.enabled) continue
    for (const c of addon.manifest.catalogs ?? []) {
      if (choice !== 'all' && choice !== addon.url + '|' + c.type + '|' + c.id) continue
      if (!anime && type !== 'all' && type !== c.type) continue
      const extra = c.extra ?? []
      if (query && !extra.some((e) => e.name === 'search')) continue
      const options = extra.find((e) => e.name === 'genre')
      const dedicated =
        c.type === 'anime' ||
        /(?:^|[^a-z])(?:anime(?:s)?|animés?|donghua|aeni|japanimation)(?:$|[^a-z])|kitsu|anilist|myanimelist|アニメ|动漫|動漫/i.test(
          [addon.manifest.id, addon.manifest.name, c.id, c.name]
            .join(' ')
            .replace(/dessins?\s+animés?/gi, ''),
        )
      // A general catalog can advertise an anime facet. Never mark the entire
      // movie/series catalog as anime, nor send a translated label to the server.
      const facet =
        !dedicated && anime
          ? options?.options?.find((g) =>
              /^(?:anim[eé]s?|japanimation|donghua|aeni|アニメ|动漫|動漫)$/i.test(g.trim()),
            )
          : undefined
      if (anime && !dedicated && !facet) continue
      const selected =
        genre && options?.options?.length
          ? (options.options.find((g) => g === genre) ??
            options.options.find((g) => canonicalGenre(g) === canonicalGenre(genre)))
          : genre
      if (genre && (!options || !selected || (facet && facet !== selected))) continue
      const resolved = facet || selected
      if (
        extra.some(
          (e) =>
            e.isRequired &&
            !(e.name === 'search' && (query || includeRequired)) &&
            !(e.name === 'genre' && (resolved || includeRequired)),
        )
      )
        continue
      targets.push({
        addon,
        catalog: c,
        anime: dedicated || !!facet,
        ...(resolved ? { genre: resolved } : {}),
      })
    }
  }
  return targets
}

// A provider without a genre parameter can still return useful genres on its cards.
// Never invent a remote parameter, or relax a required parameter in a manifest.
export function explorerTargets(
  addons: Addon[], type: string, choice: string, query: string, anime: boolean, genre = '',
) {
  const targets = catalogTargets(addons, type, choice, query, anime, genre)
  if (genre) {
    // Some manifests only advertise a subset of the genres on their cards.
    // Ask for their unfiltered page if that is a valid request. Never send
    // an unsupported genre or substitute an unfiltered required parameter.
    const remote = new Set(targets.map(target => target.catalog))
    for (const target of catalogTargets(addons, type, choice, query, anime)) {
      if (!remote.has(target.catalog) && !target.genre)
        targets.push({ ...target, localGenre: genre })
    }
  }
  return targets
}

export function catalogMatches(target: CatalogTarget, meta: Meta) {
  return !target.localGenre || meta.genres?.some(g =>
    canonicalGenre(g) === canonicalGenre(target.localGenre!))
}

// Each provider owns its offset; merged/deduplicated counts must never become API offsets.
export function createCatalogPager(
  targets: CatalogTarget[],
  query: string,
  fetchPage = catalog,
  genre = '',
) {
  const queue = targets.map((target) => ({ ...target, offset: 0, seen: new Set<string>() }))
  const items = new Map<string, Meta>()
  let pending: Promise<{ items: Meta[]; hasMore: boolean; failed: boolean }> | undefined
  async function batch(preview?: (items: Meta[]) => void) {
    const selected = queue.splice(0, 3)
    // Show the first usable page without making it the ordering authority.
    // The final merge below still follows manifest priority and raw offsets.
    let firstPaint = !items.size
    const responses = await Promise.allSettled(
      selected.map((target) =>
        fetchPage(target.addon, target.catalog.type, target.catalog.id, {
          ...(query ? { search: query } : {}),
          ...(!target.localGenre && (target.genre || genre) ? { genre: target.genre || genre } : {}),
          ...(target.offset ? { skip: String(target.offset) } : {}),
        }).then((page) => {
          if (preview && firstPaint && page.length) {
            const initial = new Map<string, Meta>()
            for (const meta of page) {
              if (!catalogMatches(target, meta)) continue
              const id = meta.type + ':' + meta.id
              if (!initial.has(id))
                initial.set(id, target.anime ? { ...meta, category: 'anime' } : meta)
            }
            if (initial.size) {
              firstPaint = false
              preview([...initial.values()])
            }
          }
          return page
        }),
      ),
    )
    let failed = false
    responses.forEach((response, index) => {
      const target = selected[index]
      if (response.status === 'rejected') {
        failed = true
        queue.push(target)
        return
      }
      let fresh = 0
      for (const meta of response.value) {
        const key = meta.type + ':' + meta.id
        if (!target.seen.has(key)) fresh++
        target.seen.add(key)
        if (catalogMatches(target, meta) && !items.has(key)) items.set(key, target.anime ? { ...meta, category: 'anime' } : meta)
      }
      const receivedCount = response.value.receivedCount ?? response.value.length
      target.offset += receivedCount
      // Kitsu and some other anime catalogs return short pages (20 items).
      // Only a declared skip allows paging. Empty/repeated pages always stop.
      if (
        (receivedCount >= 100 || (target.anime && receivedCount > 0)) &&
        fresh > 0 &&
        target.catalog.extra?.some((e) => e.name === 'skip')
      )
        queue.push(target)
    })
    return { items: [...items.values()], hasMore: queue.length > 0, failed }
  }
  return {
    load(preview?: (items: Meta[]) => void) {
      pending ??= batch(preview).finally(() => {
        pending = undefined
      })
      return pending
    },
  }
}
