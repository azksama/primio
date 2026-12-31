export type Resource = 'catalog' | 'meta' | 'stream' | 'subtitles'
export interface Manifest {
  id: string
  name: string
  version: string
  description?: string
  logo?: string
  types: string[]
  resources: (string | { name: string; types?: string[]; idPrefixes?: string[] })[]
  idPrefixes?: string[]
  catalogs?: {
    showInHome?: boolean
    id: string
    name?: string
    type: string
    extra?: { name: string; isRequired?: boolean; options?: string[] }[]
  }[]
  behaviorHints?: { configurable?: boolean; configurationRequired?: boolean }
}
export interface Addon {
  url: string
  enabled: boolean
  manifest: Manifest
}
export interface Meta {
  shuffleEpisode?: boolean
  metadataStatus?: 'loaded' | 'partial' | 'unavailable'
  id: string
  type: string
  name: string
  poster?: string
  logo?: string
  background?: string
  description?: string
  released?: string
  releaseInfo?: string
  rating?: number
  ratingSource?: string
  malId?: number | string
  idMal?: number
  imdbRating?: string
  genres?: string[]
  cast?: string[]
  characters?: string[]
  universe?: string
  ageRating?: string
  certification?: string
  director?: string[]
  runtime?: string
  seasonCount?: number
  originalLanguage?: string
  original_language?: string
  country?: string | string[]
  origin_country?: string[]
  production_countries?: { iso_3166_1?: string; name?: string }[]
  category?: 'anime'
  trailers?: { source?: string; ytId?: string; url?: string; externalUrl?: string }[]
  trailerStreams?: { source?: string; ytId?: string; url?: string; externalUrl?: string }[]
  videos?: {
    id: string
    title: string
    name?: string
    season?: number
    episode?: number
    filler?: boolean
    releaseUnconfirmed?: boolean
    released?: string
    thumbnail?: string
    overview?: string
    description?: string
    runtime?: string
    duration?: number
  }[]
}
export interface Stream {
  sourceKey?: string
  url?: string
  externalUrl?: string
  infoHash?: string
  fileIdx?: number
  name?: string
  title?: string
  description?: string
  subtitles?: { id: string; url: string; lang: string }[]
  audioLanguages?: string[]
  subtitleLanguages?: string[]
  behaviorHints?: {
    bingeGroup?: string
    videoSize?: number
    filename?: string
    notWebReady?: boolean
    proxyHeaders?: { request?: Record<string, string> }
  }
  addonName?: string
  addonKey?: string
}
export interface Progress extends Pick<Meta, 'id' | 'type' | 'name' | 'poster' | 'category'> {
  episodeThumbnail?: string
  episode?: number
  season?: number
  seasonCount?: number
  watched?: boolean
  resumePercent?: number
  videoId: string
  position: number
  duration: number
  updatedAt: number
}
export interface Settings {
  opinions?:import('./taste').Opinion[]
  autoSource?:boolean
  followedUniverses?:string[]
  ratings?: import('./profile-media').PersonalRating[]
  homeRows?: import('./home-layout').RowChoice[]
  syncCues?: boolean
  nightAudio?: boolean
  audioFallback?: string
  audioThird?: string
  audioRegion?: 'auto' | 'fr' | 'ca'
  descriptionMode?: 'auto' | 'prefer' | 'avoid'
  audioQuality?: boolean
  smartSubtitles?: boolean
  audioOutput?: 'auto' | 'decode' | 'passthrough'
  matchRate?: boolean
  interfaceFont?: 'inter' | 'manrope' | 'nunito' | 'lora' | 'jetbrains'
  oledAccent?: string
  dismissedRecommendations?: string[]
  tvMode?: 'auto' | 'on' | 'off'
  uiLanguage: string
  contentColumns: 3 | 4 | 5
  showPosterLabels: boolean
  hideWatched: boolean
  episodeNotifications: boolean
  updateNotifications: boolean
  player: 'internal' | 'external'
  language: string
  subtitles: boolean
  reduceMotion: boolean
  audioLanguage: string
  sourceFilters?: { provider: string; quality: string; format: string; size: string }
  explorerSort?: { key: 'default' | 'name' | 'rating' | 'year'; direction: 'asc' | 'desc' }
  sourcePreferences?: import('./source-preferences').SourcePreference[]
  audioByType?: Partial<Record<'movie' | 'series' | 'anime', string>>
  subtitleLanguage: string
  seekBackward: number
  seekForward: number
  smartPreload?: boolean
  ultrawide?: boolean
  autoNextEpisode: boolean
  subtitleFont: 'sans-serif' | 'serif' | 'monospace' | 'inter' | 'manrope' | 'nunito' | 'lora' | 'jetbrains'
  subtitleColor: string
  subtitleOutline: number
  subtitleBackground: boolean
  forceSubtitleStyle: boolean
  subtitleSize: number
  playbackSpeed: number
  hardwareDecoding: boolean
  rememberPosition: boolean
  showSpoilers: boolean
  showContinue: boolean
  swipeNavigation: boolean
  posterSize: 'compact' | 'comfortable'
  cacheSizeGb: number
  deleteWatchedDownloads: boolean
  unwatchedDownloadDays: number
  downloadWifiOnly: boolean
  skipIntro: boolean
  aniSkip: boolean
  autoSkipIntro: boolean
  skipRecaps?: boolean
  autoSkipRecap?: boolean
  trackPreferences?: { contentId: string;contentType?:string; audio?: TrackPreference; subtitle?: TrackPreference }[]
  titleStates?: {
    id: string
    status: 'planned' | 'watching' | 'completed'
    updatedAt: number
    progressSignature?: string
  }[]
}
export interface Profile {
  pin?: { salt: string; hash: string } | null
  deletedProgress?: import('./progress-deletions').ProgressDeletion[]
  collections?: Collection[]
  avatar?: string
  lastPlaybackAt?: number
  id: string
  name: string
  color: string
  library: UserState['library']
  progress: Progress[]
  settings: Settings
}
export interface UserState {
  pendingImports?: import('./import-sync').PendingImport[]
  deletedProgress?: import('./progress-deletions').ProgressDeletion[]
  collections?: Collection[]
  library: Pick<Meta, 'id' | 'type' | 'name' | 'poster' | 'category'>[]
  progress: Progress[]
  addons: { url: string; enabled: boolean }[]
  settings: Settings
  profiles: Profile[]
  activeProfileId: string
}
export interface Subtitle {
  id: string
  url: string
  lang: string
}
export interface TrackPreference {
  language: string
  title: string
  forced: boolean
  off?: boolean
}
export interface Collection {
  id: string
  name: string
  items: string[]
  icon?: 'folder' | 'star' | 'heart' | 'film' | 'anime' | 'bookmark'
  sort?: CollectionSortKey
  descending?: boolean
  statusFilter?: 'all' | 'planned' | 'watching' | 'completed'
  rules?: CollectionRules
  excluded?: string[]
  sortRules?: CollectionSort[]
}
export type CollectionField = 'type' | 'status' | 'genre' | 'year' | 'rating' | 'runtime' | 'country' | 'language' | 'name' | 'cast' | 'director'
export type CollectionOperator = 'is' | 'not' | 'contains' | 'not_contains' | 'gte' | 'lte' | 'between'
export interface CollectionCondition {
  id: string
  field: CollectionField
  operator: CollectionOperator
  value: string
  to?: string
}
export interface CollectionGroup {
  id: string
  match: 'all' | 'any'
  conditions: CollectionCondition[]
}
export interface CollectionRules {
  version: 1
  match: 'all' | 'any'
  groups: CollectionGroup[]
}
export type CollectionSortKey = 'manual' | 'name' | 'status' | 'rating' | 'year' | 'runtime' | 'recent'
export interface CollectionSort { key: CollectionSortKey; direction: 'asc' | 'desc' }
