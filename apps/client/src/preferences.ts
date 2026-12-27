import { upgradeSources } from './source-identity'
import { t } from './i18n'
import { canonicalGenre } from './genres'
import type { Meta, Profile, Settings, UserState } from './types'

export const languages = [
  ['fra', 'Français'],
  ['eng', 'Anglais'],
  ['jpn', 'Japonais'],
  ['kor', 'Coréen'],
  ['spa', 'Espagnol'],
  ['por', 'Portugais'],
  ['deu', 'Allemand'],
  ['ita', 'Italien'],
  ['ara', 'Arabe'],
  ['zho', 'Chinois'],
  ['hin', 'Hindi'],
  ['rus', 'Russe'],
  ['ukr', 'Ukrainien'],
  ['pol', 'Polonais'],
  ['nld', 'Néerlandais'],
  ['tur', 'Turc'],
  ['swe', 'Suédois'],
  ['dan', 'Danois'],
  ['nor', 'Norvégien'],
  ['fin', 'Finnois'],
  ['ell', 'Grec'],
  ['ces', 'Tchèque'],
  ['ron', 'Roumain'],
  ['heb', 'Hébreu'],
  ['tha', 'Thaï'],
  ['vie', 'Vietnamien'],
  ['ind', 'Indonésien'],
  ['msa', 'Malais'],
] as const
export const defaults: Settings = {
  uiLanguage: 'en',
  contentColumns: 3,
  showPosterLabels: true,
  hideWatched: false,
  episodeNotifications: false,
  updateNotifications: false,
  player: 'internal',
  language: 'fra',
  audioLanguage: 'fra',
  subtitleLanguage: 'fra',
  subtitles: true,
  reduceMotion: false,
  seekBackward: 10,
  seekForward: 10,
  autoNextEpisode: true,
  subtitleFont: 'sans-serif',
  subtitleColor: '#FFFFFF',
  subtitleOutline: 2,
  subtitleBackground: false,
  forceSubtitleStyle: false,
  subtitleSize: 40,
  playbackSpeed: 1,
  hardwareDecoding: true,
  rememberPosition: true,
  showSpoilers: true,
  showContinue: true,
  swipeNavigation: true,
  posterSize: 'comfortable',
  cacheSizeGb: 1,
  deleteWatchedDownloads: false,
  unwatchedDownloadDays: 0,
  downloadWifiOnly: true,
  skipIntro: true,
  aniSkip: true,
  autoSkipIntro: false,
  skipRecaps: true,
  autoSkipRecap: false,
}
// 01–10 are retired portraits. Keep stable IDs for the three Cinema mascots.
export const defaultAvatar = '14'
export const avatars = [...Array.from({ length: 18 }, (_, i) => String(i + 14)), '11', '12', '13']
export const avatarUrl = (avatar?: string) =>
  avatar && ['11', '12', '13'].includes(avatar)
    ? '/brand/' + ['cat', 'ghost', 'fox'][Number(avatar) - 11] + '.webp'
    : '/avatars/' + String(avatars.includes(avatar ?? '') ? Number(avatar) - 13 : 1).padStart(2, '0') + '.jpg'
export const freeAvatar = (profiles: Profile[], except?: string) =>
  avatars.find((a) => !profiles.some((p) => p.id !== except && p.avatar === a)) ?? defaultAvatar
export const profileColors = ['#DAD4C5', '#BFBADE', '#C2D4BE', '#D9B5A2', '#AFC9D0', '#D8C183']
export function createState(): UserState {
  const profile: Profile = {
    id: 'main',
    avatar: defaultAvatar,
    name: t('Mon profil'),
    color: profileColors[0],
    library: [],
    progress: [],
    settings: { ...defaults },
  }
  return {
    library: [],
    progress: [],
    settings: { ...defaults },
    addons: [{ url: 'https://v3-cinemeta.strem.io/manifest.json', enabled: true }],
    profiles: [profile],
    activeProfileId: profile.id,
  }
}
export function normalizeState(raw: Partial<UserState>): UserState {
  const base = createState()
  const settings = upgradeSources({
    ...defaults,
    ...raw.settings,
    audioLanguage: raw.settings?.audioLanguage ?? raw.settings?.language ?? 'fra',
    subtitleLanguage: raw.settings?.subtitleLanguage ?? raw.settings?.language ?? 'fra',
  })
  const state = { ...base, ...raw, settings }
  state.profiles = raw.profiles?.length
    ? raw.profiles.map((p) => ({ ...p, settings: upgradeSources({ ...defaults, ...p.settings }) }))
    : [{ ...base.profiles[0], library: state.library, progress: state.progress, settings }]
  const reserved = new Set(state.profiles.map(p => p.avatar).filter(a => a && avatars.includes(a)))
  const used = new Set<string>()
  state.profiles = state.profiles.map((p) => {
    const avatar =
      p.avatar && avatars.includes(p.avatar) && !used.has(p.avatar)
        ? p.avatar
        : avatars.find((a) => !used.has(a) && !reserved.has(a)) ?? defaultAvatar
    used.add(avatar)
    return { ...p, avatar }
  })
  state.activeProfileId = state.profiles.some((p) => p.id === raw.activeProfileId)
    ? raw.activeProfileId!
    : state.profiles[0].id
  return state
}
export function snapshotState(state: UserState): UserState {
  return {
    ...state,
    profiles: state.profiles.map((p) =>
      p.id === state.activeProfileId
        ? { ...p, deletedProgress: state.deletedProgress ?? [], collections: state.collections ?? [], library: state.library, progress: state.progress, settings: state.settings }
        : p,
    ),
  }
}
export function switchProfile(state: UserState, id: string): UserState {
  const saved = snapshotState(state),
    profile = saved.profiles.find((p) => p.id === id)
  return profile
    ? {
        ...saved,
        activeProfileId: id,
        collections: profile.collections ?? [],
        deletedProgress: profile.deletedProgress ?? [],
        library: profile.library,
        progress: profile.progress,
        settings: profile.settings,
      }
    : state
}
export function durationLabel(seconds: number) {
  const total = Math.max(0, Math.ceil(seconds / 60)),
    hours = Math.floor(total / 60),
    minutes = total % 60
  return hours ? `${hours}h${String(minutes).padStart(2, '0')}` : `${total} min`
}
const normalizeOrigin = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[\s.'’_-]/g, '')
const animeOrigins = new Set(['JP', 'JPN', 'Japan', 'Japon', '日本', 'KR', 'KOR', 'KP', 'PRK', 'Korea', 'South Korea', 'North Korea', 'Republic of Korea', 'Corée', 'Corée du Sud', 'Corée du Nord', '한국', '대한민국', 'CN', 'CHN', 'China', 'Chine', 'People’s Republic of China', 'PR China', 'Mainland China', '中国', '中國', '中华人民共和国', '中華人民共和國'].map(normalizeOrigin))
function originsOf(meta: Partial<Meta>) {
  return [meta.country].flat().concat(meta.origin_country ?? [], (meta.production_countries ?? []).flatMap(c => [c.iso_3166_1, c.name])).flatMap(c => typeof c === 'string' ? c.split(/[,;|\/]/) : [])
}

export function needsAnimeMetadata(meta: Partial<Meta>) {
  return !meta.genres?.length || !originsOf(meta).some(c => c.trim())
}

const japan = new Set(['jp', 'jpn', 'japan', 'japon', 'japao', 'giappone', 'japón', '日本', '日本国', '일본'].map(normalizeOrigin))
export function isJapaneseAnimation(meta: Partial<Meta>) {
  // A language, addon label or "Anime" alias is not a production country or an Animation tag.
  return originsOf(meta).some(country => japan.has(normalizeOrigin(country))) &&
    !!meta.genres?.some(genre => /^(animation|animación|animação|アニメーション|动画|動畫|动画片|動畫片|애니메이션)$/iu.test(genre.trim()))
}

const china = new Set(['cn','chn','china','chine','中国','中國','中华人民共和国','中華人民共和國','mainlandchina','prchina','peoplesrepublicofchina','china mainland'].map(normalizeOrigin))
const korea = new Set(['kr','kor','korea','south korea','republic of korea','corée','corée du sud','한국','대한민국','corea del sur','coreia do sul','韓国','韩国'].map(normalizeOrigin))

export function isRelatedAnime(meta: Partial<Meta>) {
  // Co-productions need an explicit Japanese credit. Never infer it from the audio language.
  if (!isJapaneseAnimation(meta)) return false
  let partner = ''
  for (const country of originsOf(meta)) {
    const value = normalizeOrigin(country)
    if (!value || japan.has(value)) continue
    const code = china.has(value) ? 'CN' : korea.has(value) ? 'KR' : ''
    if (!code || (partner && partner !== code)) return false
    partner = code
  }
  return true
}

export function isAnime(meta: Pick<Meta, 'id' | 'type' | 'category'> & Partial<Meta>) {
  const origins = originsOf(meta)
  const eastAsian = origins.some(c => animeOrigins.has(normalizeOrigin(c)))
  const animation = isAnimation(meta)
  const original = meta.originalLanguage ?? meta.original_language ?? ''
  return (
    meta.category === 'anime' ||
    meta.type === 'anime' ||
    /^(kitsu|anilist|mal):/.test(meta.id) ||
    meta.genres?.some((g) => /^(animes?|donghua|aeni)$/i.test(g)) === true ||
    (['series', 'movie'].includes(meta.type) && animation && (eastAsian || (!origins.some(c => c.trim()) && /^(ja|jpn|japanese|ko|kor|korean|zh|zho|chi|chinese|mandarin|cantonese|cmn|yue)(?:[-_].*)?$/i.test(original))))
  )
}
export function isAnimation(meta: Partial<Meta>) {
  return meta.genres?.some(g => canonicalGenre(g.trim()) === 'Animation' || /^(动画片|動畫片|动漫|動漫)$/i.test(g.trim())) === true
}
export function matchesCategory(meta: Meta, category: string) {
  return (
    category === 'all' ||
    (category === 'anime' ? isAnime(meta) : !isAnime(meta) && meta.type === category)
  )
}
export function seasons(meta: Meta) {
  return [...new Set((meta.videos ?? []).map((v) => v.season ?? 1))].sort((a, b) => a - b)
}

export function audioPreference(settings: Settings, meta: Meta) {
  const type = isAnime(meta) ? 'anime' : meta.type === 'movie' ? 'movie' : 'series'
  const specific = settings.audioByType?.[type]
  const preference = specific && specific !== 'inherit' ? specific : settings.audioLanguage
  return preference === 'original' ? meta.originalLanguage || 'original' : preference
}
