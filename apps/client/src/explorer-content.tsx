import { useMemo, useState, type ReactNode } from 'react'
import { SlidersHorizontal, ArrowDown, ArrowUp } from './icons'
import { Empty } from './app-ui'
import { Choice } from './components'
import { t, locale } from './i18n'
import { genreLabel } from './genres'
import { catalogTargets, explorerTargets } from './catalog-pager'
import { CatalogFeed } from './progressive'
import { matchesDiscovery, type DiscoveryFilters } from './discovery'
import { AdvancedFilters, RandomPick, SearchSuggestions, UniversalSearch } from './discovery-panel'
import { SeasonalAnime, seasonOptions, currentSeason } from './seasonal'
import type { Addon, Collection, Meta } from './types'
import type { CatalogSort } from './catalog-sort'

type Props = {
  catalogAddons: Addon[]
  addonsLoading: boolean
  searchLibrary: Meta[]
  collections: Collection[]
  playbackScope: string
  account: string
  query: string
  searchQuery: string
  kind: string
  animeFilter: boolean
  catalogChoice: string
  genre: string
  sort: CatalogSort
  discoveryFilters: DiscoveryFilters
  advancedSearchOpen: boolean
  toggleFilters: () => void
  setQuery: (value: string) => void
  setKind: (value: string) => void
  setCatalogChoice: (value: string) => void
  setGenre: (value: string) => void
  onSort: (sort: CatalogSort) => void
  setDiscoveryFilters: (value: DiscoveryFilters) => void
  onCollection: (id: string) => void
  details: (m: Meta) => void
  onConfigure: () => void
  onAddAnime: () => void
  poster: (m: Meta) => ReactNode
}

// Keep the input, picker, results and filters in the same async chunk.
// Only the presence of a query changes which catalogues support the input.
export function ExplorerContent({
  catalogAddons, addonsLoading, searchLibrary, collections, playbackScope, account,
  query, searchQuery, kind, animeFilter, catalogChoice, genre, sort, discoveryFilters,
  advancedSearchOpen, toggleFilters, setQuery, setKind, setCatalogChoice, setGenre,
  onSort, setDiscoveryFilters, onCollection, details, onConfigure, onAddAnime, poster,
}: Props) {
  const language = locale()
  const [drawSlot, setDrawSlot] = useState<HTMLDivElement | null>(null)
  const hasQuery = searchQuery ? 'search' : ''
  const seasonal = useMemo(() => animeFilter && (catalogChoice === 'seasonal' ||
    (kind === 'anime' && catalogChoice === 'all' && !genre && !addonsLoading &&
      !catalogTargets(catalogAddons, 'anime', 'all', hasQuery, true).length)),
    [animeFilter, catalogChoice, kind, genre, addonsLoading, catalogAddons, hasQuery])
  const searching = !seasonal && (!!searchQuery ||
    Object.values(discoveryFilters).some(value => value !== undefined && value !== ''))
  const catalogs = useMemo(() => {
    const choices = new Map<string,string>([['all', t('Catalogue')]])
    if (animeFilter) choices.set('seasonal', t('Par saison'))
    for (const {addon,catalog} of catalogTargets(catalogAddons,kind,'all',hasQuery,animeFilter,genre,true)) {
      if (!hasQuery && catalog.extra?.some(e => e.name === 'search' && e.isRequired)) continue
      choices.set(addon.url + '|' + catalog.type + '|' + catalog.id,
        addon.manifest.name + ' · ' + (catalog.name ?? catalog.id))
    }
    return [...choices]
  }, [catalogAddons, kind, hasQuery, animeFilter, genre, language])
  const genres = useMemo(() => {
    if (seasonal) return seasonOptions()
    const names = new Set<string>()
    for (const {catalog,genre:facet} of catalogTargets(catalogAddons,kind,catalogChoice,hasQuery,animeFilter,'',true)) {
      const options = facet ? [facet] : catalog.extra?.find(e => e.name === 'genre')?.options ?? []
      for (const name of options) {
        if (catalogChoice !== 'all' || !/^\d{4}$/.test(name)) names.add(name)
      }
    }
    const choices = [...names].map(name => [name, genreLabel(name)] as [string, string])
    choices.sort((a,b) => a[1].localeCompare(b[1]))
    choices.unshift(['',t('Genre')])
    return choices
  }, [seasonal, catalogAddons, kind, catalogChoice, hasQuery, animeFilter, language])
  const listing = useMemo(() => {
    if (seasonal || searching) return null
    return {
      key: JSON.stringify([playbackScope, language, animeFilter, kind, catalogChoice, genre, catalogAddons]),
      targets: explorerTargets(catalogAddons, kind, catalogChoice, '', animeFilter, genre),
    }
  }, [seasonal, searching, playbackScope, language, animeFilter, kind, catalogChoice, genre, catalogAddons])

  return (
    <section className="page-content">
      <div className="search-toolbar">
      <div className="search-completion">
        <SearchSuggestions
          choice={catalogChoice}
          category={animeFilter ? 'anime' : kind}
          filters={{ ...discoveryFilters, ...(genre ? { genre } : {}) }}
          query={query}
          addons={catalogAddons}
          library={searchLibrary}
          collections={collections}
          onSelect={setQuery}
          onOpen={details}
          onCollection={onCollection}
        />
      </div>
      <RandomPick key={JSON.stringify([account,kind,genre,catalogChoice,discoveryFilters])}
        accountId={account} slot={drawSlot} onOpen={details} onConfigure={onConfigure}
        filters={{...discoveryFilters, type: animeFilter ? 'anime' : kind === 'all' ? undefined : kind,
          genre: catalogChoice === 'seasonal' ? undefined : genre || undefined}} />
      <button className="icon glass search-filter-toggle" aria-label={t('Filtres avancés')} title={t('Filtres avancés')} aria-expanded={advancedSearchOpen} aria-controls="advanced-search-filters" onClick={toggleFilters}>
        <SlidersHorizontal size={21} />
      </button>
      </div>
      <div className="browse-tools">
        <div className="chips type-chips" role="group" aria-label={t('Type')}>
          {[['all', t('Tous')], ['movie', t('Films')], ['series', t('Séries')], ['anime', t('Animes')]].map(([id, label]) =>
            <button key={id} className={(animeFilter ? 'anime' : kind) === id ? 'selected' : ''} aria-pressed={(animeFilter ? 'anime' : kind) === id}
              onClick={() => { setKind(id); setCatalogChoice('all'); setGenre('') }}>{label}</button>)}
        </div>
        <div className="explorer-filters">
        <Choice
          floating hideLabel searchable
          label={t('Catalogue')}
          value={seasonal ? 'seasonal' : catalogChoice}
          options={catalogs}
          onChange={(v) => {
            setCatalogChoice(v)
            setGenre(v === 'seasonal' ? currentSeason() : '')
          }}
        />
        <Choice
          floating hideLabel searchable
          label={t('Genre')}
          value={seasonal ? genre || currentSeason() : genre}
          options={genres}
          onChange={value => { if (seasonal) setCatalogChoice('seasonal'); setGenre(value) }}
        />
      </div>
      <div className="explorer-sort">
        <Choice
          floating hideLabel searchable
          label={t('Trier par')}
          value={sort.key}
          options={[
            ['default', t('Par défaut')],
            ['rating', t('Note')],
            ['name', t('Nom')],
            ['year', t('Année')],
          ]}
          onChange={key => onSort({ ...sort, key: key as CatalogSort['key'] })}
        />
        <button
          className="sort-direction"
          aria-label={t(sort.direction === 'asc' ? 'Croissant' : 'Décroissant')}
          title={t(sort.direction === 'asc' ? 'Croissant' : 'Décroissant')}
          onClick={() => onSort({ ...sort, direction: sort.direction === 'asc' ? 'desc' : 'asc' })}
        >
          {sort.direction === 'asc' ? <ArrowUp /> : <ArrowDown />}
          <span>{t(sort.direction === 'asc' ? 'Croissant' : 'Décroissant')}</span>
        </button>
      </div>
      </div>
      <AdvancedFilters open={advancedSearchOpen} value={discoveryFilters} onChange={setDiscoveryFilters} />
      <div className="draw-slot" ref={setDrawSlot} />
        {searching && <UniversalSearch
          choice={catalogChoice}
          query={searchQuery}
          addons={catalogAddons}
          library={searchLibrary}
          filters={{
            ...discoveryFilters,
            type: animeFilter ? 'anime' : kind,
            ...(genre ? { genre } : {}),
          }}
          renderItem={poster}
        />}
      {seasonal ? (
        <SeasonalAnime
          key={genre + searchQuery}
          season={genre || currentSeason()}
          filterItem={(m) => matchesDiscovery(m, discoveryFilters)}
          query={searchQuery}
          renderItem={poster}
          sort={sort}
        />
      ) : listing && (
        <CatalogFeed
          key={listing.key}
          targets={listing.targets}
          genre={genre}
          query={searchQuery}
          renderItem={poster}
          sort={sort}
          empty={
            <Empty title={t('Aucun résultat')}>
              {animeFilter ? (
                <>
                  {t('Aucun catalogue anime.')}
                  <button
                    className="secondary"
                    onClick={onAddAnime}
                  >
                    {t('Ajouter Anime Kitsu')}
                  </button>
                </>
              ) : (
                t('Essayez un autre titre ou ajoutez un catalogue compatible avec la recherche.')
              )}
            </Empty>
          }
        />
      )}
    </section>
  )
}
