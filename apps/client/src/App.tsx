import './media-extra.css'
import {tvKey,useTvResume} from './tv-resume'
import {QueueButton,QueueContext,type MovieQueue} from './play-queue'
import { libraryLimit, validTitle } from './library-key'
import './features-19.css'
import { useProfilePin, PinSettings } from './profile-pin'
import { rememberViewing } from './taste-memory'
import { useSnapshot, useSaveSnapshot } from './home-snapshot'
import { QuickSearch } from './quick-search'
import { applyTheme, resolveTheme } from './themes'
import { useSwipeNavigation } from './swipe-navigation'
import { BannerTitle, Brand, Navigation, Remaining, episodeCode, seasonLabel } from './cinema'
import { resolveNumbering } from './screen-credits'
import { isLumio, type Folder, type LumioSession } from './lumio'
import { opaqueId } from './source-identity'
import { CatalogShelf, useHomeRows } from './home-layout'
import { RateButton, useTitleVotes } from './profile-actions'
import { ratingKey, rate } from './profile-media'
import { episodeOrigin, forShuffle, expandSeasons, groupAnimeCards, isGrouped } from './anime-seasons'
import { TasteButtons, ManageExclusions, PosterPreview } from './taste-controls'
import { negatives } from './taste'
import { ChatSettings } from './chatgpt'
import { useDiscord, DiscordSettings } from './discord'
import { useSmartDownloads,SmartControls,smartDownload } from './smart-downloads'
import { WatchParty, PartyLobby, partyRequest, type Invitation, type Room, type PartySeed } from './watch-party'
import type { BoundCircle, Media as CircleMedia } from './circles'
import { useEvenings, EveningInvitations } from './evenings'
import { TvMinimalPlay, Pause, Puzzle as PluginIcon, UsersRound, Layers3, FolderPlus, MessageCircle, BookmarkPlus, BookmarkCheck, Star as RatingStar, Clapperboard as TrailerIcon, Play as TrailerPlay, Share2 } from 'lucide-react'
import { Captions, ChevronLeft as Previous, ChevronRight as Next, Info as DetailsIcon, Ellipsis } from 'lucide-react'
import { allowMotion, motionOut, useBannerImage } from './motion'
import { useFeatured, useFeaturedSwipe, imdbScore } from './featured'
import { genreLabel, distinctGenres } from './genres'
import type { VerificationChallenge, Authenticated } from './email-verification'
import { usePlaybackSync, mergePlaybackState } from './playback-sync'
import { ContinueCard } from './continue-card'
import { useContinueWatching } from './continue-watching'
import { defaultSort } from './catalog-sort'
import { useAccountSync } from './account-sync'
import { installPlugin, enableInstalledPlugin } from './plugin-actions'
import { finishLogin, stageLogin, finishLogout, markLogout, restoreLocalState,removeLocalData } from './restore-state'
import { readRevision } from './state-validation'
import { defaultWatchOrder, importWatchCollection, watchCollectionId } from './watch-collections'
import { historyByTitle, viewingStatus, progressSignature, statusLabel, StatusChoice } from './library-status'
import { useFamily,FamilySettings,DuoButton,endTime,alsoRecord,restricted } from './family'
import { archive,LibraryBin } from './library-bin'
import { removeProgress } from './progress-deletions'
import { collectionKey } from './library-key'
import { SelectablePoster } from './selectable-poster'
import { collectionMembers, remainingEpisodesCount, sortCollection } from './collection-rules'
import { type SharedCollection } from './collection-share'
import { todayReleases } from './today-releases'
import { HomeDock } from './home-dock'
import { hapticLight } from './haptics'
import { shouldPreloadCollections, useCollectionMetadata } from './collection-metadata'
import { useInterfaceFont } from './interface-font'
import { recordDiagnostic } from './diagnostics'
import { matchesProvider } from './source-identity'
import { accountOwner,scopeId } from './local-scope'
import { useGuides } from './fillers'
import { useLearning, Vocabulary } from './learning'
import { useTvMode, useTvFocus } from './tv'
import { revealOpening, useTabletWindow } from './opening'
import type { CastTarget } from './cast-panel'
import { useAnimeClassification } from './anime-classification'
import { sourceRecovery, type Recovery } from './source-recovery'
import { equivalentSources, rememberSource, previouslyUsedSource, failSavedSource } from './source-preferences'
import { PasswordField } from './password-field'
import { CopyTitle, ContentLogo } from './copy-title'
import { Dialog, Empty } from './app-ui'
import { trailerUrl } from './content'
import { CrashConsent } from './crash-consent'
import { useInstalledAddons } from './installed-addons'
import { Blocks, FileUp, MessagesSquare } from 'lucide-react'
import { useAddonHealth } from './addon-health'
import { SeasonalAnime, seasonOptions, currentSeason } from './seasonal'
import { t } from './i18n'
import { ReleaseCalendar, NotificationCenter, useReleases, titleWatched, clearReleaseCache } from './releases'
import { matchesDiscovery, type DiscoveryFilters } from './discovery'
import { loadLocale, localeReady, setLocale } from './i18n'
import { Recommendations, RelatedTitles, useAnimePool } from './recommendations'
import { episodeQueue, playbackMeta, playbackTitle, watchVideoId } from './episodes'
import { version } from '../package.json'
import { MediaImage, CardSkeleton } from './media-image'
import {
  lazy,
  Suspense,
  type ComponentType,
  useCallback,
  useLayoutEffect,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type CSSProperties,
} from 'react'
import {
  Home,
  Bell,
  CalendarDays,
  Settings as SettingsIcon,
  History,
  SlidersHorizontal,
  Compass,
  Bookmark,
  Puzzle,
  UserRound,
  ArrowLeft,
  Plus,
  Play,
  Check,
  X,
  ChevronRight,
  ExternalLink,
  RefreshCw,
  Trash2,
  Clapperboard,
  Download,
  WifiOff,
  LoaderCircle,
  Copy,
  ArrowUp,
  ArrowDown,
  Store,
} from './icons'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { PrimioPlugin, WatchOrder } from '@primio/sdk'
import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link'
import { detailShareUrl, parseDeepLink } from './deeplinks'
import { measurable, useSourceHealth } from './source-health'
import { nearEnd, nextEpisodeTtl, prepareExtras } from './playback-preparation'
import { skipSegments } from './skip'
import type { OfflineItem } from './downloads'
import { Choice, Toggle, Description } from './components'
import { AddonIcon, NextAir } from './components'
import {
  audioPreference,
  createState,
  avatarUrl,
  switchProfile,
  snapshotState,
  durationLabel,
  matchesCategory,
  isAnime,
} from './preferences'
import { catalogTargets, explorerTargets } from './catalog-pager'
import {
  findProgress,
  isWatched,
  resumePosition,
  recordProgress,
  mergeNativeProgress,
  type NativeProgress,
} from './progress'
import { CatalogFeed, ProgressiveList, useDebounced } from './progressive'
import { sourcePreloader, shouldPrepare } from './source-prefetch'
import { detailSlot } from './detail-cache'
import { createDetailPreloader } from './detail-preload'
import { DetailPreloadProvider, usePreloadTarget } from './detail-preload-context'
import {
  currentDevicePlatform,
  sendRemoteCommand,
  useRemotePlayback, sendToTv, type TvMedia,
  type RemotePlayback,
} from './handoff'
import type { OtherDeviceAction } from './handoff-controls'
import { setCatalogScope } from './catalog-cache'
import { catalog, inspectAddon, cachedMetadata, clearMetadataCache, metadataKey, usableDetail, metadata, subtitles, playbackUrl, type StreamResults } from './addons'
import { api, openLink, readSecure, writeSecure, isAndroid, isDesktop, scrollToTop } from './platform'
import type { Addon, Collection, Meta, Stream, UserState, Subtitle } from './types'

function PosterTile({ meta, watched, onOpen, play, why }: { meta: Meta; play:(m:Meta)=>void; why?:()=>void; watched: boolean; onOpen: (m: Meta) => void }) {
  const preload = usePreloadTarget<HTMLButtonElement>(meta)
  return (
    <PosterPreview meta={meta} open={onOpen} play={play} why={why} render={events=><button
      className="poster"
      aria-label={meta.name}
      onClick={() => onOpen(meta)}
      {...preload}
      onMouseEnter={events.enter} onMouseLeave={events.leave}
    >
      <MediaImage src={meta.poster} fallback={meta.background} poster />
      {watched && (
        <span className="watched-badge">
          <Check size={14} /> {t('Vu')}
        </span>
      )}
      <strong>{meta.name}</strong>
      <small>{meta.releaseInfo ?? (meta.type === 'series' ? t('Série') : t('Film'))}</small>
    </button>}/>
  )
}

// A slow panel must never hide the navigation, the active page or a playing video.
function panel<P extends object>(load: () => Promise<ComponentType<P>>, showLoading = true) {
  const Component = lazy(async () => ({ default: await load() }))
  return function Panel(props: P) {
    return <Suspense fallback={showLoading ? <div className="muted" role="status">{t('Chargement…')}</div> : null}>
      <Component {...props} />
    </Suspense>
  }
}
const Episodes = panel(() => import('./episode-section').then(m => m.Episodes))
const Captcha = panel(() => import('./Captcha').then(m => m.Captcha))
const DetailStorage = panel(() => import('./detail-storage').then(m => m.DetailStorage))
const Profiles = panel(() => import('./profile-manager').then(m => m.Profiles))
const Universes = panel(() => import('./universes').then(m => m.Universes))
const Waiting = panel(() => import('./waiting').then(m => m.Waiting))
const Lumio = panel(() => import('./lumio-shelf').then(m => m.Lumio))
const HomeEditor = panel(() => import('./home-editor').then(m => m.HomeEditor))
const AddonRoster = panel(() => import('./addon-roster').then(m => m.AddonRoster))
const Sources = panel(() => import('./source-picker').then(m => m.Sources))
const UpdateChannel = panel(() => import('./update-panel').then(m => m.UpdateChannel))
const CircleSession = panel(() => import('./circles').then(m => m.CircleSession))
const Circles = panel(() => import('./circles').then(m => m.Circles))
const HandoffControls = panel(() => import('./handoff-controls').then(m => m.HandoffControls))
const Reviews = panel(() => import('./reviews').then(m => m.Reviews))
const EmailVerification = panel(() => import('./email-verification').then(m => m.EmailVerification))
const BrowserCollection=panel(()=>import('./browser-collection').then(m=>m.BrowserCollection))
const GuestSession=panel(()=>import('./guest-session').then(m=>m.GuestSession))
const Downloads = panel(() => import('./downloads').then(m => m.Downloads))
// These controls share SearchPanel's chunk and its single active status.
// Rendering loading rows while idle would displace the catalog below.
const AdvancedFilters = panel(() => import('./discovery-panel').then(m => m.AdvancedFilters), false)
const SearchSuggestions = panel(() => import('./discovery-panel').then(m => m.SearchSuggestions), false)
// Mount the lazy boundary when entering Explore. Waiting for the first
// debounced query to mount it would add a second delay before fetching.
const SearchPanel = lazy(() => import('./discovery-panel').then(m => ({ default: m.UniversalSearch })))
const RandomPick = panel(() => import('./discovery-panel').then(m => m.RandomPick), false)
const UpdatePanel = panel(() => import('./update-panel').then(m => m.UpdatePanel), false)
const ImportPanel = panel(() => import('./import-panel').then(m => m.ImportPanel))
const PluginConfigurationDialog = panel(() => import('./plugin-configuration-dialog').then(m => m.PluginConfigurationDialog))
const DiagnosticsPanel = panel(() => import('./diagnostics-panel').then(m => m.DiagnosticsPanel))
const LiveTv=panel(()=>import('./live-tv').then(m=>m.LiveTv))
const LiveReminders=panel(()=>import('./live-tv').then(m=>m.LiveReminders))
const BackupPanel=panel(()=>import('./backup-panel').then(m=>m.BackupPanel))
const IntegrationsPanel = panel(() => import('./integrations-panel').then(m => m.IntegrationsPanel))
const MetadataSettings = panel(() => import('./metadata-settings').then(m => m.MetadataSettings))
const PluginCatalog = panel(() => import('./plugin-catalog').then(m => m.PluginCatalog))
const TrailerPlayer = panel(() => import('./trailer-player').then(m => m.TrailerPlayer))
const ViewingHistory = panel(() => import('./history').then(m => m.ViewingHistory))
const Onboarding = panel(() => import('./onboarding').then(m => m.Onboarding))
const PhoneTv = panel(() => import('./phone-tv').then(m => m.PhoneTv))
const TvPairing = panel(() => import('./tv-pairing').then(m => m.TvPairing))
const CreateSession = panel(() => import('./create-session').then(m => m.CreateSession))
const CastPanel = panel(() => import('./cast-panel').then(m => m.CastPanel))
const Preferences = panel(() => import('./preference-panel').then(m => m.Preferences))
const Collections = panel(() => import('./collections').then(m => m.Collections))
const AddToCollection = panel(() => import('./collections').then(m => m.AddToCollection))
const ImportCollectionDialog = panel(() => import('./collections').then(m => m.ImportCollectionDialog))
const People=panel(()=>import('./person-sheet').then(m=>m.People))
const Conversation = panel(() => import('./conversation-panel').then(m=>m.Conversation),false)
function ChatButton(props:import('./conversation-panel').ChatProps){
  const [open,toggle]=useState(false)
  return <>
    <button className="conversation-launch" aria-label="ChatGPT" title="ChatGPT" aria-haspopup="dialog" onClick={()=>toggle(true)}><img alt="" src="/brand/openai-blossom.svg"/></button>
    {open&&<Conversation {...props} close={()=>toggle(false)}/>}
  </>
}
const PluginStore = panel(() => import('./plugin-store').then(m => m.PluginStore))
const InstalledPlugins = panel(() => import('./plugin-store').then(m => m.InstalledPlugins))

const empty = createState()
type Tab =
  | 'direct'
  | 'diagnostics'
  | 'integrations'
  | 'calendar'
  | 'notifications'
  | 'home'
  | 'continue'
  | 'explore'
  | 'library'
  | 'addons'
  | 'settings'
  | 'plugins'
  | 'anime'
  | 'account'
  | 'player'
  | 'subtitles'
  | 'options'
  | 'history'
  | 'downloads'
type SourceTarget = { partner?:string;meta: Meta; id: string; party?: Room }
type Playback = {simklSent?:boolean; rated?:boolean;lastFamilyUpdate?:number;partner?:string;party?: Room; sessionId?: string; recovery?: Recovery; lastEvent?: number; closed?: boolean; meta: Meta; videoId: string; stream: Stream; subs: Subtitle[]; url: string; fingerprint?: string; startedAt: number; profileId: string; accountId: string }
const message = (e: unknown) =>
  e instanceof Error
    ? e.message
    : typeof e === 'object' && e && 'message' in e
      ? String(e.message)
      : String(e)
const minutes = durationLabel
export default function App() {
  const [trailer, setTrailer] = useState<{ url: string; name: string } | null>(null)
  const [crashPending, setCrashPending] = useState(true)
  const [guest,setGuest]=useState(false)
  const [profileGate, setProfileGate] = useState(false)
  const [mustChooseProfile, setMustChooseProfile] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const changingSession = useRef(false)
  const deletedAccount = useRef<{language:string; owner:string}|null>(null)
  const [startupProfile, setStartupProfile] = useState('ask')
  const startupChecked = useRef('')
  const sourceResume = useRef<{ videoId: string; position: number } | null>(null)
  const handledEpisode = useRef('')
  const episodeRequest = useRef<(event: NativeProgress) => void>(() => {})
  const [onboarding, setOnboarding] = useState(false)
  const [restoreError, setRestoreError] = useState(false)
  const [restoreAttempt, setRestoreAttempt] = useState(0)
  const [tab, setTab] = useState<Tab>('home'),
    [state, setState] = useState<UserState>(empty),
    [ready, setReady] = useState(false)
  const [online, setOnline] = useState(navigator.onLine)
  const providers = useInstalledAddons(state.addons, ready, online)
  const { addons, loading: addonsLoading } = providers
  const [liveCatalogue, setCatalogue] = useState<Meta[]>([])
  const [skipOpen, setSkipOpen] = useState(false)
  const [genre, setGenre] = useState('')
  const sort = state.settings.explorerSort ?? defaultSort
  const [pluginCatalogs, setPluginCatalogs] = useState<Addon[]>([])
  const [catalogChoice, setCatalogChoice] = useState('all'),
    [manifestCopy, setManifestCopy] = useState('')
  const [libraryFilter, setLibraryFilter] = useState('all'),
    [termsOpen, setTermsOpen] = useState(false)
  const [libraryStatus, setLibraryStatus] = useState('all')
  const [librarySort, setLibrarySort] = useState('manual')
  const [libraryDescending, setLibraryDescending] = useState(false)
  const [collectionId, selectCollection] = useState('')
  function setCollectionId(id:string) {
    selectCollection(id)
    setLibraryFilter('all')
  }
  useInterfaceFont(state.settings.interfaceFont)
  useEffect(() => {
    const c = state.collections?.find(c => c.id === collectionId)
    if (!c) return
    setLibrarySort(c.sortRules?.[0]?.key ?? c.sort ?? 'manual')
    setLibraryDescending(c.sortRules?.[0] ? c.sortRules[0].direction === 'desc' : c.descending ?? false)
    setLibraryStatus(c.statusFilter ?? 'all')
  }, [collectionId, state.collections])
  const [selectedLibrary, setSelectedLibrary] = useState<string[]>([])
  const [selectingLibrary, setSelectingLibrary] = useState(false)
  const [quickAdd, setQuickAdd] = useState<{ meta: Meta; open: boolean }>()
  const [quickSearch, setQuickSearch] = useState<string | null>(null)
  const queuedSearch = useRef(false)
  const [dockOpen, setDockOpen] = useState(false)
  const [collectionPicker, setCollectionPicker] = useState(false)
  useEffect(() => {
    setSelectedLibrary([])
    setSelectingLibrary(false)
    setCollectionPicker(false)
  }, [tab, state.activeProfileId])
  const selectLibraryItem = (m: Meta) => {
    setSelectingLibrary(true)
    const key = collectionKey(m)
    setSelectedLibrary((items) =>
      items.includes(key) ? items.filter((k) => k !== key) : [...items, key],
    )
  }
  const tv=useTvMode(state.settings.tvMode)
  const tabletDetails = useTabletWindow() && !tv
  const wideDetails = isDesktop() || tabletDetails
  const swipeDirection = useRef<'left'|'right'|null>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const posterOrigin = useRef<DOMRect | null>(null)
  const navigationHistory = useRef<Tab[]>([])
  const backAction = useRef<() => void>(() => {})
  const sourcePool = useRef<{ items: Stream[]; completed: Promise<Stream[]> } | null>(null)
  const pendingRecovery = useRef<Playback | null>(null)
  const onPlayerEvent = useRef<(event: NativeProgress, restored?: boolean) => void>(() => {})
  const [libraryTools, setLibraryTools] = useState(false)
  const [advancedSearchOpen, setAdvancedSearchOpen] = useState(false)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [toast, setToast] = useState(''),
    [query, setQuery] = useState(''),
    [kind, setKind] = useState('all')
  const animeFilter = tab === 'anime' || kind === 'anime'
  const addonHealth = useAddonHealth(state.addons, ready && online && (tab === 'addons' || (tab === 'home' && dockOpen)), providers.recovered)
  const [refreshingDetail, setRefreshingDetail] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailActions, setDetailActions] = useState(false)
  const [detailSection, setDetailSection] = useState<'main'|'about'|'reviews'|'similar'>('main')
  const [selected, setSelected] = useState<Meta | null>(null),
    [sourceTarget, setSourceTarget] = useState<SourceTarget | null>(null)
  const [advancing, setAdvancing] = useState(false)
  const movieQueue=useRef<MovieQueue|null>(null)
  const sessionCarry=useRef<{scope:string;id:string;sleep:NativeProgress['context']['sleepSession']}|null>(null)
  const autoQueue=useRef<(()=>void)|null>(null)
  const [stage,setStage]=useState<{code:string;stream:Stream}>()
  const [invitation, setInvitation] = useState<Invitation | null>(null)
  const [boundCircle, bindCircle] = useState<BoundCircle>()
  const [circles, setCircles] = useState<{seed?: PartySeed; invite?: string; initialId?:string;planning?:boolean} | null>(null)
  const startingCircle = useRef(false)
  const sourceEpisode = sourceTarget?.meta.videos?.find(v => v.id === sourceTarget.id)
  const sourceProgress = sourceTarget && findProgress(state.progress, sourceTarget.meta.type, sourceTarget.id)
  const resumeAt = sourceTarget?.party
    ? Math.floor(sourceTarget.party.position)
    : sourceTarget && sourceResume.current?.videoId === sourceTarget.id
      ? Math.floor(sourceResume.current.position)
      : sourceProgress && !isWatched(sourceProgress) && state.settings.rememberPosition
        ? Math.floor(sourceProgress.position)
        : 0
  const [sourceList, setSourceList] = useState<Stream[]>([]),
    [sourceLoading, setSourceLoading] = useState(false),
    [sourceGroups, setSourceGroups] = useState<StreamResults['groups']>([]),
    [sourceError, setSourceError] = useState('')
  const [launching, setLaunching] = useState(false)
  const launchLock = useRef(false)
  const [addOpen, setAddOpen] = useState(false),
    [addonInput, setAddonInput] = useState(''),
    [candidate, setCandidate] = useState<Addon | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [phoneTv, setPhoneTv] = useState(false)
  const [authOpen, setAuthOpen] = useState(false),
    [register, setRegister] = useState(false),
    [token, setToken] = useState(''),
    [email, setEmail] = useState(''),
    [authBusy, setAuthBusy] = useState(false)
  const [authAttempt, retryAuth] = useState(0)
  const [syncVersion, setSyncVersion] = useState(0),
    [syncing, setSyncing] = useState(false)
  const [installedPlugins, setPlugins] = useState<PrimioPlugin[]>([]),
    [pluginCandidate, setPluginCandidate] = useState<PrimioPlugin | null>(null),
    [pluginPage, setPluginPage] = useState<{ plugin: PrimioPlugin; id: string } | null>(null)
  const [pluginView, setPluginView] = useState<'installed' | 'store'>('installed')
  const [pluginInstalling, setPluginInstalling] = useState(false)
  const [pluginConfiguration, setPluginConfiguration] = useState<{ plugin: PrimioPlugin | null; profileId: string } | null>(null)
  useEffect(() => { setPluginConfiguration(null) }, [state.activeProfileId])
  const latestState = useRef(state)
  latestState.current = state
  const plugins = useMemo(
    () => installedPlugins.filter((p) => p.enabled !== false),
    [installedPlugins],
  )
  const hideSpoilers =
    !state.settings.showSpoilers || plugins.some((p) => p.spoilers?.hideUnwatched)
  const pluginLayout = Object.assign({}, ...plugins.map((p) => p.layout ?? {}))
  const pluginAccessibility = Object.assign({}, ...plugins.map((p) => p.accessibility ?? {}))
  const reduceMotion = Boolean(state.settings.reduceMotion || pluginAccessibility.reduceMotion)
  useLayoutEffect(() => {
    if (ready || restoreError) revealOpening(reduceMotion || restoreError)
  }, [ready, restoreError, reduceMotion])
  const [playback, setPlayback] = useState<Playback | null>(null),
    [deleteOpen, setDeleteOpen] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null),
    sourceSequence = useRef(0),
    detailSequence = useRef(0)
  const detailRequest=useRef<AbortController|null>(null)
  function leaveDetail(){
    ++detailSequence.current
    detailRequest.current?.abort()
    detailRequest.current=null
  }
  useEffect(()=>()=>{detailRequest.current?.abort()},[])
  const playbackScope = JSON.stringify([token ? email : 'local', state.activeProfileId])
  const language = state.settings.uiLanguage
  const snapshotKey = useMemo(()=>JSON.stringify([playbackScope,language,state.addons,plugins.map(p=>[p.id,p.version])]),[playbackScope,language,state.addons,plugins])
  // Reopen catalog subscriptions after a change of identity or language,
  // even when both profiles use exactly the same providers.
  const catalogAddons = useMemo(() => [...addons, ...pluginCatalogs], [addons, pluginCatalogs, playbackScope, language])
  useAnimeClassification(state, setState, catalogAddons, ready)
  const health=useSourceHealth(playbackScope,sourceList,!!sourceTarget && !advancing && !launching,ready)
  const warmed = useRef<{ warmKey:string;key: string; at: number; extras: ReturnType<typeof prepareExtras> } | null>(null)
  const warmNext = useRef<((event: NativeProgress) => void) | null>(null)
  const preloader = useMemo(() => sourcePreloader(catalogAddons), [catalogAddons, playbackScope])
  useLayoutEffect(()=>()=>{preloader.cancel();preloader.clear()},[preloader])
  const previousPlaybackScope = useRef(playbackScope)
  useLayoutEffect(() => {
    if (previousPlaybackScope.current === playbackScope) return
    previousPlaybackScope.current = playbackScope
    movieQueue.current=null;sessionCarry.current=null
    setInvitation(invite => invite?.code ? {code:invite.code} : null)
    bindCircle(undefined)
    setCircles(previous => previous?.invite ? { invite: previous.invite } : null)
    setAdvancing(false)
    warmNext.current = null
    warmed.current = null
    ++sourceSequence.current
    leaveDetail()
    sourceResume.current = null
    sourcePool.current = null
    pendingRecovery.current = null
    setPlayback(null)
    setSourceTarget(null)
    setSourceLoading(false)
    setSelected(null)
    setDetailLoading(false)
    setCollectionId('')
    setPendingCollection(null)
    setCollect(undefined)
    setSelectedLibrary([])
    setSelectingLibrary(false)
    setCollectionPicker(false)
    setQuickAdd(undefined)
    setQuickSearch(null)
    solo?.cancel()
    setGuest(false)
    setDockOpen(false)
    setCastTarget(null)
    setPluginConfiguration(null)
    setPluginCandidate(null)
  }, [playbackScope])
  const [drawSlot, setDrawSlot] = useState<HTMLDivElement | null>(null)
  const [discoveryFilters, setDiscoveryFilters] = useState<DiscoveryFilters>({})
  const searchQuery = useDebounced(query,140)
  const [collect,setCollect]=useState<import('./deeplinks').CollectLink>()
  const [pendingLink, setPendingLink] = useState('')
  const [pendingCollection, setPendingCollection] = useState<SharedCollection | null>(null)
  const [, refreshLocale] = useState(0)
  if (localeReady(language)) setLocale(language)
  useEffect(() => {
    if (!ready || localeReady(language)) return
    let active = true
    void loadLocale(language).then(() => {
      if (active) refreshLocale(n => n + 1)
    }).catch(() => { if (active) setError(t('Langue indisponible.')) })
    return () => { active = false }
  }, [language, ready])
  const releases = useReleases(
    state,
    catalogAddons,
    ready && !addonsLoading,
    token ? email : 'local',
  )
  const todayEpisodes = useMemo(
    () => todayReleases(releases.entries, state.progress, releases.now),
    [releases.entries, state.progress, releases.now],
  )
  const searchLibrary = useMemo(
    () => [...state.library, ...releases.metas],
    [state.library, releases.metas],
  )
  const currentPlayback = useRef<Playback | null>(null)
  const profilePins = useProfilePin(token ? email.toLowerCase() : 'local')
  const activeProfile = state.profiles.find((p) => p.id === state.activeProfileId)!
  const familyScope=JSON.stringify([token?email.trim().toLowerCase():'local',state.activeProfileId])
  const family=useFamily(familyScope,activeProfile,ready,profilePins.unlock)
  const [solo,setSolo]=useState<{name:string;continue:()=>void;cancel:()=>void}>()
  const profileLocked = !profilePins.isUnlocked(activeProfile)
  const guides=useGuides(playbackScope,ready)
  useLearning(playbackScope,ready && family.loaded && !profileGate && !profileLocked && !family.limit,language)
  const snapshotAllowed = ready && !loggingOut && !onboarding && !profileGate && !profileLocked
  useLayoutEffect(()=>{
    setCatalogScope(snapshotAllowed&&!guest?snapshotKey:undefined)
    return ()=>setCatalogScope()
  },[snapshotAllowed,guest,snapshotKey])
  const lumioProviders = useMemo(() => addons.filter(isLumio).map(addon => ({
    addon,scope: JSON.stringify([playbackScope,opaqueId(addon.url)])
  })),[addons,playbackScope])
  const allowLumio = isTauri() && !guest && family.loaded && !family.limit && snapshotAllowed
  const [route, setLumio] = useState<{ scope: string; path: Folder[]; session?: LumioSession }>()
  const lumio = route && tab === 'home' && !pluginPage &&
    lumioProviders.some(p => p.scope === route.scope) &&
    (!(route.session || route.path[0].family) || allowLumio) ? route : undefined
  useLayoutEffect(() => {
    if (route && !lumio) setLumio(undefined)
  }, [route, lumio])
  const snapshot = useSnapshot(snapshotKey,snapshotAllowed)
  const catalogue = busy && snapshot?.catalogue.length ? snapshot.catalogue :
    liveCatalogue.length ? liveCatalogue : snapshot?.catalogue ?? liveCatalogue
  useEffect(() => {
    if (ready && !onboarding && profileLocked) setProfileGate(true)
  }, [ready, onboarding, profileLocked])
  const accountSync = useAccountSync(
    state,
    setState,
    token,
    email,
    ready && !loggingOut,
    setSyncVersion,
  )
  const [reminderHidden, setReminderHidden] = useState(false)
  const expired = !!token && accountSync.reauthenticate
  useEffect(() => setReminderHidden(false), [expired])
  function requestLogin() {
    // A new login would select another account's profile and parental rules.
    if (!token && !onboarding) {
      if (!family.loaded) { notify(t('Profil indisponible')); return }
      if (family.limit) {
        void family.authorize().then(allowed=>{if(allowed)setAuthOpen(true)})
        return
      }
    }
    setAuthOpen(true)
  }
  useEffect(() => { setPhoneTv(false) }, [playbackScope, token, expired, loggingOut, guest, profileGate, profileLocked])
  async function connectTv() {
    if (!token || expired) return reconnect()
    if (await family.authorize()) setPhoneTv(true)
  }
  function reconnect() {
    setError('')
    setRegister(false)
    requestLogin()
  }
  usePlaybackSync(state, setState, token, ready && !loggingOut && !expired, accountSync.modern, accountSync.acknowledged)
  const importSync = { syncing: accountSync.syncing, pending: !!state.pendingImports?.length }
  const continuing = useContinueWatching(
    state.progress,
    catalogAddons,
    (token ? email : 'local') + ':' + state.activeProfileId,
    ready,
    token ? email : 'local',
    useMemo(() => [...catalogue, ...state.library, ...releases.metas], [catalogue,state.library,releases.metas]),
  )
  const allowTvHome=ready&&family.loaded&&!family.limit&&!guest&&!activeProfile?.pin&&!loggingOut&&!expired&&!profileLocked&&!profileGate&&!onboarding
  const tvResume=useTvResume(playbackScope,ready,allowTvHome&&state.settings.showContinue,continuing)
  currentPlayback.current = playback
  const notify = (text: string) => {
    setToast(text)
    setTimeout(() => setToast(''), 4500)
  }
  const fail = (e: unknown) => setError(t(message(e)))
  useEffect(() => {
    let active = true
    setRestoreError(false)
    async function resume() {
      if (deletedAccount.current !== null) {
        await markLogout(deletedAccount.current.language,writeSecure,deletedAccount.current.owner)
        deletedAccount.current = null
      }
      return restoreLocalState()
    }
    void resume().then(async saved => {
      await loadLocale(saved.state?.settings.uiLanguage ?? 'en').catch(() => {})
      if (active) {
        setOnboarding(saved.onboarding)
        if (saved.state) setState(saved.state)
        setToken(saved.session.token)
        setEmail(saved.session.email)
        setSyncVersion(saved.session.version)
        setPlugins(saved.plugins)
        setReady(true)
      }
    }).catch(() => { if (active) setRestoreError(true) })
    return () => { active = false }
  }, [restoreAttempt])
  const savedPinSignature = useRef('')
  useEffect(() => {
    if (!ready || loggingOut) return
    const pinSignature = JSON.stringify(state.profiles.map((p) => [p.id, p.pin]))
    const pinChanged = pinSignature !== savedPinSignature.current
    savedPinSignature.current = pinSignature
    const timer = setTimeout(
      () => {
        if (!changingSession.current) writeSecure('state', JSON.stringify(snapshotState(state))).catch(fail)
      },
      pinChanged ? 0 : 400,
    )
    return () => clearTimeout(timer)
  }, [state, ready, loggingOut])
  useEffect(() => {
    if (ready && !loggingOut && !changingSession.current)
      writeSecure('session', JSON.stringify({ token, email, version: syncVersion })).catch(fail)
  }, [token, email, syncVersion, ready, loggingOut])
  useEffect(() => {
    if (ready) writeSecure('plugins', JSON.stringify(installedPlugins)).catch(fail)
    const theme = applyTheme(plugins, state.settings.oledAccent)
    if (isTauri() && isAndroid()) void invoke('set_theme', { theme: JSON.stringify(theme) }).catch(() => {})
  }, [plugins, installedPlugins, ready, state.settings.oledAccent])
  useEffect(() => {
    document.documentElement.dataset.motion = reduceMotion ? 'reduced' : 'full'
    const scale = pluginAccessibility.fontScale ?? 1
    document.documentElement.style.fontSize = tv
      ? `calc(clamp(13px, 1.35vw, 32px) * ${scale})`
      : 15 * scale + 'px'
  }, [reduceMotion, pluginAccessibility.fontScale, tv])
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  const [catalogueUnavailable, setCatalogueUnavailable] = useState(false)
  useEffect(() => {
    let active = true
    const request = new AbortController()
    setCatalogueUnavailable(false)
    const providers = addons.filter((a) => a.enabled)
    if (!online || !providers.length) {
      setBusy(false)
      if (online) setCatalogue([])
      return
    }
    setBusy(true)
    let firstPaint = true
    Promise.allSettled(
      providers.flatMap((a) =>
        (a.manifest.catalogs ?? [])
          .filter((c) => c.type === 'movie' && c.showInHome !== false && !c.extra?.some((e) => e.isRequired))
          .slice(0, 2)
          .map((c) => catalog(a, c.type, c.id,undefined,true,request.signal).then(page => {
            if (active && firstPaint && page.length) {
              firstPaint = false
              // A slow provider must not hide a ready page or replace the last
              // complete home with a partial response.
              setCatalogue(old => old.length ? old : page)
            }
            return page
          })),
      ),
    )
      .then((r) => {
        if (active) {
          const items = r.flatMap((x) => (x.status === 'fulfilled' ? x.value : []))
          if(items.length || r.every(x=>x.status==='fulfilled'))setCatalogue([...new Map(items.map((m) => [m.type + ':' + m.id, m])).values()])
          if (r.some(x=>x.status==='fulfilled'&&x.value.stale) || (!items.length && r.some((x) => x.status === 'rejected')))
            setCatalogueUnavailable(true)
        }
      })
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false
      request.abort()
    }
  }, [addons, catalogAddons, online])
  useEffect(() => {
    if (!ready || !isTauri()) return
    let active = true
    const restore = async () => {
      try {
        const raw = await readSecure('playerProgress')
        if (raw && active) {
          onPlayerEvent.current(JSON.parse(raw) as NativeProgress, true)
        }
      } catch (e) {
        fail(e)
      }
    }
    void restore()
    window.addEventListener('focus', restore)
    document.addEventListener('visibilitychange', restore)
    const unlisten = listen<NativeProgress>('player-progress', (e) => {
      if (active) onPlayerEvent.current(e.payload)
    })
    const unlistenError = listen<string>('player-error', (e) => {
      recordDiagnostic('player', e.payload)
      const current = currentPlayback.current
      if (current) setState(s => ({ ...s, settings: failSavedSource(s.settings, current.meta, current.videoId, current.fingerprint) }))
      setPlayback(null)
      if (current?.stream.url) void chooseSources(current.meta, current.videoId, undefined, true)
      fail(e.payload)
    })
    return () => {
      active = false
      window.removeEventListener('focus', restore)
      document.removeEventListener('visibilitychange', restore)
      unlisten.then((fn) => fn())
      unlistenError.then((fn) => fn())
    }
  }, [ready, token, email])
  useEffect(() => {
    let active = true
    const blocks = plugins
      .filter((p) => p.permissions.includes('pages'))
      .flatMap((p) =>
        (p.pages ?? []).flatMap((page) =>
          page.blocks.filter((b) => b.kind === 'catalog').map((block) => ({ plugin: p, block })),
        ),
      )
    Promise.allSettled(
      blocks.map(async ({ plugin, block }) => {
        const addon = await inspectAddon(block.manifest)
        return {
          ...addon,
          manifest: {
            ...addon.manifest,
            name: plugin.name,
            catalogs: (addon.manifest.catalogs ?? [])
              .filter((c) => c.type === block.type && c.id === block.catalogId)
              .map((c) => ({ ...c, name: block.title })),
          },
        }
      }),
    ).then((results) => {
      if (active) {
        const next=results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
        setPluginCatalogs(old=>!next.length && !old.length ? old : next)
      }
    })
    return () => {
      active = false
    }
  }, [plugins])
  useEffect(() => {
    if (!isTauri()) return
    let disposed = false
    const receive = (urls: string[]) => {
      if (!disposed && urls[0]) {
        if (urls[0] === 'primio://notifications') setTab('notifications')
        else if (urls[0] === 'primio://chatgpt-return') window.dispatchEvent(new Event('primio:chatgpt-return'))
        else setPendingLink(urls[0])
      }
    }
    const listener = onOpenUrl(receive)
    getCurrent()
      .then((urls) => urls && receive(urls))
      .catch(fail)
    return () => {
      disposed = true
      listener.then((fn) => fn())
    }
  }, [])
  useEffect(() => {
    if (!ready || !pendingLink||!family.loaded) return
    if (onboarding || profileGate || profileLocked) return
    try {
      const resume=/^primio:\/\/resume\/([a-f0-9]{64})\/?$/.exec(pendingLink)
      if(resume){
        if(addonsLoading||tvResume.supported===undefined)return
        const item=tvResume.active&&continuing.find(p=>tvKey(playbackScope,p)===resume[1])
        if(!item&&tvResume.active){
          const timeout=setTimeout(()=>{setPendingLink('');notify(t('Ce programme n’est plus disponible.'))},6000)
          return ()=>clearTimeout(timeout)
        }
        setPendingLink('')
        if(item)void chooseSources(item.meta??item,item.videoId,true,false,undefined,undefined,false,true)
        return
      }
      const link = parseDeepLink(pendingLink)
      if(family.limit&&!['meta','collection'].includes(link.kind)){setPendingLink('');return}
      if (link.kind === 'meta' && addonsLoading) return
      setPendingLink('')
      if (link.kind === 'collect') {
        setCollect(link)
      } else if (link.kind === 'party') {
        setInvitation({code:link.code})
      } else if (link.kind === 'circle') {
        setCircles({invite:link.code})
        if (!token) requestLogin()
      } else if (link.kind === 'addon') {
        setAddonInput(link.url)
        setCandidate(null)
        setAddOpen(true)
      } else if (link.kind === 'integrations') {
        setTab('integrations')
      } else if (link.kind === 'collection') {
        setPendingCollection(link.collection)
      } else if (link.kind === 'plugin') {
        const profileId = state.activeProfileId
        void api<{ manifest: unknown }>('/marketplace/' + link.id).then(async row => {
          const { availablePlugin } = await import('./plugin-runtime')
          if (previousPlaybackScope.current === playbackScope && latestState.current.activeProfileId === profileId)
            setPluginCandidate(availablePlugin(row.manifest))
        }).catch(fail)
      } else {
        setDetailActions(false)
        const known =
          state.library.find(m => m.id === link.id && m.type === link.type) ??
          catalogue.find(m => m.id === link.id && m.type === link.type)
        void details(known ?? { id: link.id, type: link.type, name: t('Chargement…') })
      }
    } catch (e) {
      setPendingLink('')
      fail(e)
    }
  }, [pendingLink, tvResume.active,tvResume.supported,continuing,playbackScope,ready, family.loaded, addons, addonsLoading, onboarding, profileGate, profileLocked, state.library, catalogue])
  useEffect(() => {
    if (!isTauri()) return
    const off = listen<string>('party-closed', event => {
      if (currentPlayback.current?.party?.code !== event.payload) return
      setPlayback(p => p?.party?.code === event.payload ? { ...p, party: undefined } : p)
      notify(t('La séance est terminée.'))
    })
    return () => { void off.then(stop => stop()) }
  }, [])
  const [castTarget, setCastTarget] = useState<CastTarget | null>(null)
  function saveProgress(p: Playback, position: number, duration: number) {
    if (p.accountId !== (token ? email : 'local')) return
    setState(s => mergeNativeProgress(s, {
      context: { accountId: p.accountId, profileId: p.profileId, meta: p.meta, videoId: p.videoId },
      position, duration, updatedAt: Date.now(),
    }))
  }
  function toggleWatched(meta: Meta, videoId: string) {
    setState((s) => {
      const previous = findProgress(s.progress, meta.type, videoId)
      const watched = !isWatched(previous)
      const duration = previous?.duration || 1
      return {
        ...s,
        progress: recordProgress(
          s.progress,
          meta,
          videoId,
          previous?.position ?? 0,
          duration,
          Date.now(),
          watched,
        ),
      }
    })
  }

  function moveAddon(index: number, delta: number) {
    setState((s) => {
      const addons = [...s.addons]
      const target = index + delta
      if (target < 0 || target >= addons.length) return s
      ;[addons[index], addons[target]] = [addons[target], addons[index]]
      return { ...s, addons }
    })
  }
  useEffect(() => {
    const account = token ? email.toLowerCase() : 'local'
    if (!ready || onboarding || startupChecked.current === account) return
    startupChecked.current = account
    void readSecure('startupProfile')
      .then((raw) => {
        if (startupChecked.current !== account) return
        const saved = raw ? JSON.parse(raw) : null
        const id = saved?.account === account ? saved.profileId : 'ask'
        setStartupProfile(state.profiles.some((p) => p.id === id) ? id : 'ask')
        if (state.profiles.some((p) => p.id === id)) setState((s) => switchProfile(s, id))
        else if (state.profiles.length > 1) setProfileGate(true)
      })
      .catch(fail)
  }, [ready, onboarding, token, email, state.profiles])
  async function setAutomaticProfile(id: string) {
    try {
      await writeSecure(
        'startupProfile',
        JSON.stringify({ account: token ? email : 'local', profileId: id }),
      )
      setStartupProfile(id)
    } catch (e) {
      fail(e)
    }
  }
  function goBack() {
    savePageScroll()
    if (selected) {
      leaveDetail()
      setSelected(null)
      setDetailLoading(false)
    } else if (lumio) {
      setLumio(lumio.path.length > 1 ? { ...lumio, path: lumio.path.slice(0, -1) } : undefined)
    } else if (pluginPage) setPluginPage(null)
    else if (tab === 'plugins' && pluginView === 'store') setPluginView('installed')
    else if (advancedSearchOpen && tab === 'explore') setAdvancedSearchOpen(false)
    else {
      const previous = navigationHistory.current.pop()
      if (previous) navigate(previous, false)
      else if (tab !== 'home') navigate(tab==='direct'?'explore':tab === 'calendar' ? 'library' : ['explore', 'library', 'settings', 'notifications', 'continue'].includes(tab) ? 'home' : 'settings', false)
    }
  }
  function navigate(next: Tab, remember = true, approved=false) {
    if(!approved && ['settings','account','addons','plugins','integrations','options','diagnostics','player','subtitles'].includes(next) && (!family.loaded||family.limit)){
      void family.authorize().then(ok=>{if(ok)navigate(next,remember,true)})
      return
    }
    savePageScroll()
    if (remember && next !== tab) navigationHistory.current = [...navigationHistory.current, tab].slice(-50)
    leaveDetail()
    setDetailLoading(false)
    setDetailActions(false)
    setLumio(undefined)
    setTab(next)
    if (next === 'plugins') setPluginView('installed')
    setSelected(null)
    setPluginPage(null)
    setError('')
  }
  backAction.current = () => {
    if (document.querySelector('dialog[open],.choice-options')) return
    if (onboarding || profileLocked) return
    if (profileGate) { if (!mustChooseProfile) setProfileGate(false); return }
    goBack()
  }
  useEffect(() => {
    const back = (event:Event) => {
      if(tv && !onboarding && !profileGate && !profileLocked && !selected && !pluginPage && !lumio && tab==='home' &&
        !document.querySelector('dialog[open],.choice-options')) {
        const nav=document.querySelector<HTMLElement>('.tv-rail [data-tv-home]')
        if(nav && !document.activeElement?.closest('.tv-rail')) {
          event.preventDefault()
          nav.focus()
        }
        return
      }
      event.preventDefault()
      backAction.current()
    }
    window.addEventListener('primio:back', back)
    return () => window.removeEventListener('primio:back', back)
  }, [tv,onboarding,profileGate,profileLocked,selected,pluginPage,tab,lumio])
  useEffect(() => {
    if (tv || (!lumio && !selected) || playback) return
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.repeat ||
        (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches('input,textarea,select'))) ||
        document.querySelector('dialog[open],.choice-options,.movie-peek,[role=menu]:not([hidden])')) return
      e.preventDefault()
      backAction.current()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [tv, lumio, selected, playback])
  const navigationTabs: Tab[] = ['home', 'explore', 'library', 'calendar']
  const isSubpage = !!selected || !!pluginPage || !!lumio || !navigationTabs.includes(tab)
  const canOpenDock = tab === 'home' && !isSubpage && !isDesktop()
  useSwipeNavigation(
    pageRef,
    ready && !tv && state.settings.swipeNavigation && !onboarding && !profileGate && !profileLocked && !playback && !dockOpen,
    direction => isSubpage ? direction === 'right' : (canOpenDock && direction === 'right') || !!navigationTabs[navigationTabs.indexOf(tab) + (direction === 'left' ? 1 : -1)],
    direction => {
      if (canOpenDock && direction === 'right') { setDockOpen(true); return }
      swipeDirection.current = direction
      if (isSubpage) goBack()
      else navigate(navigationTabs[navigationTabs.indexOf(tab) + (direction === 'left' ? 1 : -1)])
    },
  )
  const detailPreloader = useMemo(() => createDetailPreloader(), [])
  const knownMetasRef = useRef<Meta[]>([])
  knownMetasRef.current = useMemo(() => [...catalogue, ...state.library], [catalogue, state.library])
  const canPreloadDetails =
    !tv && ready && !onboarding && !profileGate && !profileLocked && !playback && online && !addonsLoading && !selected
  useLayoutEffect(() => {
    // Drop both caches before the next context starts fetching. Opening a
    // detail only empties the short-lived, speculative preloader.
    setCatalogue(previous => previous.length ? [] : previous)
    detailPreloader.clear()
    clearReleaseCache()
    clearMetadataCache()
  }, [detailPreloader, snapshotKey])
  const preloadDetail = useCallback(
    (meta: Meta) => {
      if (!canPreloadDetails || !catalogAddons.length) return
      const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      if (connection?.saveData) return
      const key = metadataKey(catalogAddons, meta)
      const scope = JSON.stringify([playbackScope, language])
      const account = token ? email : 'local'
      detailPreloader.enqueue(key, async (alive) => {
        const slot = await detailSlot(catalogAddons, meta, scope).catch(() => undefined)
        if (!alive()) return undefined
        const cached = await slot?.read().catch(() => undefined)
        if (!alive()) return undefined
        if (cached?.fresh && usableDetail(cached.detail)) return cached.detail
        const detail = await metadata(catalogAddons, meta,{lane:'prefetch'})
        if (!alive()) return undefined
        if (detail.metadataStatus === 'unavailable' || !usableDetail(detail)) return undefined
        let result = detail
        try {
          const grouped = await expandSeasons(
            catalogAddons,
            meta,
            detail,
            knownMetasRef.current,
            alive,
          )
          if (!alive()) return undefined
          result = grouped ?? (await resolveNumbering(detail, account, alive))
        } catch {
          /* The ungrouped title is still usable. */
        }
        if (!alive()) return undefined
        return result
      })
    },
    [canPreloadDetails, catalogAddons, detailPreloader, email, language, playbackScope, token],
  )
  const unqueueDetail = useCallback(
    (meta: Meta) => {
      if (!catalogAddons.length) return
      detailPreloader.unqueue(metadataKey(catalogAddons, meta))
    },
    [catalogAddons, detailPreloader],
  )
  async function details(meta: Meta, refresh = false) {
    setRefreshingDetail(refresh)
    if (!refresh) setDetailSection('main')
    savePageScroll()
    leaveDetail()
    const controller=new AbortController()
    detailRequest.current=controller
    const seq = detailSequence.current
    const active = () => seq === detailSequence.current
    const preloaded = !refresh ? detailPreloader.peek(metadataKey(catalogAddons, meta)) : undefined
    // Clear preloaded detail cache immediately upon entering any content.
    detailPreloader.clear()
    const preview = !refresh && (preloaded ?? cachedMetadata(catalogAddons, meta))
    setSelected(preview || meta)
    setDetailLoading(!usableDetail(preview || meta))
    const scope = JSON.stringify([playbackScope, language])
    if (!refresh && preloaded && usableDetail(preloaded)) {
      void detailSlot(catalogAddons, meta, scope)
        .then((s) => s.save(preloaded))
        .catch(() => {})
      return
    }
    // Join the underlying shared read with an update listener. Waiting for the
    // speculative job here also waited for optional season and credit lookups.
    const slot = await detailSlot(catalogAddons, meta, scope).catch(() => undefined)
    const cached = await slot?.read().catch(() => undefined)
    if (!active()) return
    if (cached) {
      setSelected(cached.detail)
      setDetailLoading(false)
      if (!refresh && cached.fresh) return
    }
    try {
      // Only a visit after expiry or an explicit retry bypasses the short
      // metadata cache used by the home screen and the release calendar.
      const detail = await metadata(catalogAddons, meta, {
        refresh: refresh || !!cached,
        signal:controller.signal,
        onUpdate: (m) => {
          if (active() && !cached) {
            setSelected(m)
            if (usableDetail(m)) setDetailLoading(false)
          }
        },
      })
      if (!active()) return
      if (detail.metadataStatus === 'unavailable' || !usableDetail(detail)) {
        if (refresh) notify(t('Actualisation impossible. Les informations disponibles sont conservées.'))
        if (cached || (refresh && usableDetail(meta))) return
      } else if (refresh) notify(t('Fiche actualisée'))
      setSelected(detail)
      setDetailLoading(false)
      let result = detail
      try {
        const grouped = await expandSeasons(catalogAddons, meta, detail, [...catalogue, ...state.library], active)
        if (!active()) return
        result = grouped ?? await resolveNumbering(detail, token ? email : 'local', active)
      } catch { /* The ungrouped title is still usable. */ }
      if (!active()) return
      if (result !== detail) setSelected(result)
      if (detail.metadataStatus !== 'unavailable') void slot?.save(result)
    } catch {
      if (active() && refresh) notify(t('Actualisation impossible. Les informations disponibles sont conservées.'))
      if (active() && !cached && !(refresh && usableDetail(meta))) setSelected({ ...meta, metadataStatus: 'unavailable' })
    } finally {
      if (active()) { setDetailLoading(false); setRefreshingDetail(false) }
    }
  }

  const discord = useDiscord(playbackScope, token, ready && !onboarding && !profileGate && !profileLocked && !loggingOut && !expired, playback)
  const profileAvailable = ready && !onboarding && !profileGate && !profileLocked
  // Native players live outside the WebView, so a PiP session can coexist with search.
  const searchAvailable = profileAvailable && (!playback || isTauri())
  const unlocked = profileAvailable && !playback
  const simklEnabled=!!token && profileAvailable && family.loaded && !family.limit && !guest && !loggingOut && !expired && isTauri()
  const simklSession=useRef<{scope:string;clientId:string}|null>(null)
  useEffect(()=>{
    if(!simklEnabled||!online)return
    let generation=0
    async function check(){
      const seq=++generation
      simklSession.current=null
      const simkl=await import('./simkl')
      const link=await simkl.getConnection(playbackScope)
      if(!link||seq!==generation)return
      const {clientId}=link
      const config=await api<{simklClientId?:string}>('/account/integrations','GET',undefined,token)
      if(seq!==generation||config.simklClientId!==clientId)return
      simklSession.current={scope:playbackScope,clientId}
      if(!link.cursor)return
      const changes=await simkl.pullSimkl(playbackScope,clientId)
      if(seq!==generation||changes.cursor===link.cursor)return
      setState(s=>s.activeProfileId===state.activeProfileId?simkl.mergeSimkl(s,changes):s)
      await simkl.acceptChanges(playbackScope,clientId,changes.cursor)
    }
    const refresh=()=>void check().catch(()=>{})
    refresh()
    window.addEventListener('primio-simkl',refresh)
    return ()=>{generation++;simklSession.current=null;window.removeEventListener('primio-simkl',refresh)}
  },[playbackScope,simklEnabled,online,token])
  function sendViewing(meta:Meta,videoId?:string){
    const session=simklSession.current
    if(session?.scope!==playbackScope||!simklEnabled)return
    void import('./simkl').then(m=>m.sendSimkl(playbackScope,session.clientId,meta,videoId))
      .catch(()=>{if(simklSession.current===session)notify(t('Envoi à SIMKL impossible.'))})
  }
  useEffect(() => {
    if (!searchAvailable || !isDesktop()) return
    let current = true
    const off = listen('player-search', () => {
      if (!current || document.querySelector('dialog[open]:not(.quick-search):not(.home-dock)')) return
      setDockOpen(false)
      setQuickSearch(q => q ?? '')
      document.querySelector<HTMLInputElement>('.quick-search input')?.select()
    })
    return () => { current = false; void off.then(fn => fn()) }
  }, [searchAvailable, playbackScope])
  const [sendingToTv,setSendingToTv]=useState(false)
  const handoff = useRemotePlayback(playbackScope, token, family.loaded && !family.limit && unlocked && !!token && online && !loggingOut && !expired && !guest, tv,
    tv && !sourceTarget && !addonsLoading && !boundCircle ? media=>receiveOnTv(media) : undefined)
  function receiveOnTv(media:TvMedia){
    if(launchLock.current || document.visibilityState==='hidden')return
    const known=knownMetasRef.current.find(m=>m.id===media.id && m.type===media.type)
    sourceResume.current={videoId:media.videoId,position:media.position}
    handoff.clear()
    void chooseSources(known ?? {id:media.id,type:media.type,name:media.name},media.videoId,undefined,false,undefined,undefined,false,true)
  }
  async function sendTitleToTv(meta:Meta,videoId:string){
    if(sendingToTv || !handoff.receiver)return
    setSendingToTv(true)
    const ok=await sendToTv(state.activeProfileId,token,handoff.receiver,{
      id:meta.id,type:meta.type,name:meta.name,videoId,position:resumePosition(state.progress,meta.type,videoId)
    })
    setSendingToTv(false)
    notify(t(ok?'Envoyé à la TV':'TV indisponible'))
  }
  function resumeRemotePlayback(remote: RemotePlayback, otherAction: OtherDeviceAction) {
    if (otherAction === 'pause' || otherAction === 'close')
      void sendRemoteCommand(state.activeProfileId, remote.session, token, { type: otherAction })
    const known = [...state.library, ...catalogue].find(
      (item) => item.id === remote.id && item.type === remote.type,
    )
    const meta: Meta = known ?? {
      id: remote.id,
      type: remote.type,
      name: remote.name,
      poster: remote.poster,
      category: remote.category,
      seasonCount: remote.seasonCount,
    }
    sourceResume.current = { videoId: remote.videoId, position: remote.position }
    handoff.clear()
    void chooseSources(meta, remote.videoId)
  }
  function importSharedCollection(shared: SharedCollection) {
    if ((state.collections?.length ?? 0) >= 50) {
      notify(t('Limite de 50 collections atteinte.'))
      return
    }
    const id = crypto.randomUUID()
    const library = [...state.library]
    const additions: Meta[] = []
    const items = (shared.items ?? []).flatMap((item) => {
      const known = library.find(
        (m) =>
          m.id === item.id &&
          (item.type === 'anime'
            ? m.type === 'anime' || (m.type === 'series' && isAnime(m))
            : m.type === item.type),
      )
      if (known) return [collectionKey(known)]
      const meta: Meta = {
        id: item.id,
        type: item.type === 'anime' ? 'series' : item.type,
        name: item.name || item.id,
        ...(item.type === 'anime' ? { category: 'anime' as const } : {}),
      }
      library.push(meta)
      additions.push(meta)
      return [collectionKey(meta)]
    })
    if (state.library.length + additions.length > 2000) {
      notify(t('Limite de 2 000 titres atteinte.'))
      return
    }
    const collection: Collection = {
      id,
      name: shared.name,
      ...(shared.icon ? { icon: shared.icon } : {}),
      items: [...new Set(items)].slice(0, 2000),
      ...(shared.rules ? { rules: shared.rules } : {}),
      ...(shared.sortRules
        ? {
            sortRules: shared.sortRules,
            sort: shared.sortRules[0]?.key,
            descending: shared.sortRules[0]?.direction === 'desc',
          }
        : {}),
    }
    setState((s) => ({
      ...s,
      ...(additions.length
        ? {
            library: [
              ...s.library,
              ...additions.filter(
                (m) => !s.library.some((x) => collectionKey(x) === collectionKey(m)),
              ),
            ],
          }
        : {}),
      collections: [...(s.collections ?? []), collection],
    }))
    setCollectionId(id)
    setLibrarySort(collection.sortRules?.[0]?.key ?? 'manual')
    setLibraryDescending(collection.sortRules?.[0]?.direction === 'desc')
    setLibraryStatus('all')
    setPendingCollection(null)
    navigate('library')
    notify(t('Collection importée'))
  }
  const evenings = useEvenings(ready, token, email, unlocked && !expired, !!circles, language)
  function showCircles(seed?: PartySeed) {
    if (!token || expired) {
      requestLogin()
      return
    }
    setCircles({seed})
  }
  async function startCircle(circleId: string, media: CircleMedia,permanent=false) {
    if (startingCircle.current) return
    startingCircle.current = true
    try {
      if(!family.loaded){notify(t('Profil indisponible'));return}
      if(family.limit){
        const info=await metadata(catalogAddons,media).catch(()=>media)
        if(previousPlaybackScope.current!==playbackScope)return
        const reason=family.check(info,media.videoId)
        if(reason){notify(t(reason));return}
      }
      const session = await partyRequest(token, 'create', {circleId, ...media, position: 0,permanent})
      if (previousPlaybackScope.current !== playbackScope) {
        void partyRequest(token,'leave',{code:session.code}).catch(() => {})
        return
      }
      setCircles(null)
      void chooseSources({ id:session.id, name:session.name, type:session.type },session.videoId,undefined,true,session)
    } catch (error) {
      if (previousPlaybackScope.current === playbackScope)
        notify(t((error as {status?:number}).status === 409
          ? 'Une séance est déjà en cours dans ce salon.'
          : 'Séance indisponible. Vérifiez le lien et votre connexion.'))
    } finally { startingCircle.current = false }
  }
  useLayoutEffect(() => {
    if (!searchAvailable) {
      setQuickSearch(null); setQuickAdd(undefined); setDockOpen(false)
      if (ready || restoreError) { queuedSearch.current = false; return }
    } else if (queuedSearch.current) {
      queuedSearch.current = false
      setQuickSearch('')
    }
    const shortcut = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !['f','k'].includes(e.key.toLowerCase())) return
      e.preventDefault()
      if (e.repeat || e.isComposing || document.querySelector('dialog[open]:not(.quick-search):not(.home-dock)')) return
      if (!ready) { queuedSearch.current = true; return }
      setDockOpen(false)
      if (e.key.toLowerCase() === 'f') {
        setQuickSearch(v => v ?? '')
        document.querySelector<HTMLInputElement>('.quick-search input')?.select()
        return
      }
      setQuickSearch(v => v === null ? '' : null)
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [searchAvailable, ready, restoreError])
  useEffect(() => {
    if (!quickAdd || quickAdd.open) return
    const id = setTimeout(() => setQuickAdd(undefined), 9000)
    return () => clearTimeout(id)
  }, [quickAdd])
  const archiving=useRef(new Set<string>())
  async function bookmark(meta: Meta, control?:HTMLButtonElement) {
    hapticLight()
    if(control && !saved(meta) && allowMotion()){
      requestAnimationFrame(()=>control.isConnected && control.querySelector('svg')?.animate(
        [{transform:'scale(.94)'},{transform:'scale(1.11)',offset:.45},{transform:'none'}],
        {duration:180,easing:motionOut}))
    }
    const removed=state.library.find(m=>collectionKey(m)===collectionKey(meta))
    if(removed){
      const key=collectionKey(meta)
      if(archiving.current.has(key))return
      archiving.current.add(key)
      try{
        await archive(playbackScope,{kind:'title',value:removed,groups:(state.collections??[]).filter(c=>c.items.includes(key)).map(c=>c.id)})
        if(playbackScope!==previousPlaybackScope.current)return
        setQuickAdd(undefined)
        setState(s=>s.activeProfileId!==state.activeProfileId?s:{
          ...s,library:s.library.filter(m=>collectionKey(m)!==key),
          collections:s.collections?.map(c=>c.items.includes(key)?{...c,items:c.items.filter(k=>k!==key)}:c)
        })
      }catch{notify(t('Impossible de déplacer cet élément dans la corbeille.'))}
      finally{archiving.current.delete(key)}
      return
    }
    if(!validTitle(meta)){notify(t('Fiche invalide.'));return}
    if(state.library.length>=libraryLimit){notify(t('Limite de 2 000 titres atteinte.'));return}
    sendViewing(meta)
    setQuickAdd({meta,open:false})
    setState((s) => s.library.some(x=>x.type===meta.type&&x.id===meta.id)?s:({
      ...s,
      library: [
            {
              id: meta.id,
              type: meta.type,
              name: meta.name,
              poster: meta.poster,
              category: isAnime(meta) ? ('anime' as const) : undefined,
            },
            ...s.library,
          ],
    }))
  }
  const smart=useSmartDownloads(playbackScope,fail,ready)
  useEffect(()=>{
    if(!ready||!smart.policy.cleanup||!isDesktop()||!isTauri())return
    const timer=window.setInterval(()=>{
      void invoke('download_list').catch(()=>recordDiagnostic('download','Cleanup unavailable'))
    },15*60*1000)
    return ()=>window.clearInterval(timer)
  },[ready,playbackScope,smart.policy.cleanup])
  useEffect(() => {
    if (!ready || !isTauri() || !smart.all) return
    const snapshot = snapshotState(state)
    void writeSecure(
      'downloadPolicy',
      JSON.stringify({
        accountId: token ? email : 'local',
        profiles: snapshot.profiles.map((p) => ({
          id: p.id,
          days: p.settings.unwatchedDownloadDays,
          smart: smart.all?.[JSON.stringify([token?email:'local',p.id])],
          watched: p.progress.filter(isWatched).map((v) => ({type:v.type,id:v.id,videoId:v.videoId,at:v.updatedAt})),
        })),
      }),
    ).catch(fail)
  }, [
    ready,
    state.profiles,
    smart.all, state.settings.unwatchedDownloadDays,
    state.progress,
    state.activeProfileId,
    token,
    email,
  ])
  function showTrailer(meta:Meta) {
    const reason=family.check(meta,meta.id)
    if(reason){notify(t(reason));return}
    setTrailer({url:trailerUrl(meta),name:meta.name})
  }
  async function chooseSources(
    meta: Meta,
    id?: string,
    advance = false,
    forcePicker = false,
    party?: Room,
    partner?:string,soloApproved=false,fromDevice=false,
  ) {
    if(!fromDevice&&movieQueue.current?.items[0]!==meta||party||partner)movieQueue.current=null
    if(!advance||party||partner)sessionCarry.current=null
    const releaseRoom = () => {
      if (party) void partyRequest(token,'leave',{code:party.code}).catch(()=>{})
    }
    if(!family.loaded){releaseRoom();notify(t('Profil indisponible'));return}
    const buddy=state.profiles.find(p=>p.id===family.pair(meta))
    if(buddy&&!partner&&!soloApproved){
      setSolo({
        name:buddy.name,
        cancel:()=>{setSolo(undefined);releaseRoom()},
        continue:()=>{setSolo(undefined);void chooseSources(meta,id,advance,forcePicker,party,undefined,true,fromDevice)}
      })
      return
    }
    setStage(undefined)
    if (party?.participants?.some(p => p.id === party?.me && p.state !== "choosing")) {
      void partyRequest(token,"choosing",{code:party.code, epoch:party.epoch}).catch(() => {})
    }
    const automatic = advance && !forcePicker && !party
    const previousSession = automatic && isAndroid() ? currentPlayback.current?.sessionId : undefined
    const group = !fromDevice && !party && !partner && !forcePicker && !advance && boundCircle?.owner && token && !expired ? boundCircle : undefined
    if (group && startingCircle.current) return
    setAdvancing(automatic)
    setSourceTarget({ meta, id: id ?? meta.id, party,partner })
    setSourceList([])
    setSourceGroups([])
    setSourceError('')
    setSourceLoading(true)
    preloader.cancel()
    const seq = ++sourceSequence.current
    try {
      if((family.limit||partner)&&!meta.ageRating&&!meta.certification){
        meta=await metadata(catalogAddons,meta).catch(()=>meta)
        if(seq!==sourceSequence.current)return
        setSourceTarget({meta,id:id??meta.id,party,partner})
      }
      if (!id) {
        if ((meta.type === 'series' || meta.type === 'anime') && !meta.videos?.length) meta = await metadata(catalogAddons, meta)
        if (seq !== sourceSequence.current) return
        id = watchVideoId(meta, state.progress,Date.now(),guides.skip(meta))
        if (!id) throw Error(t('Aucun épisode disponible pour ce contenu.'))
        setSourceTarget({ meta, id, party,partner })
      }
      if(partner&& !state.profiles.some(p=>p.id===partner))throw Error(t('Profil indisponible'))
      await family.inspect(meta,id,partner)
      if(seq!==sourceSequence.current)return
      if (group) {
        const {name,type,id:contentId} = episodeOrigin(meta,id)
        if (type !== 'movie' && type !== 'series' && type !== 'anime') throw Error(t('Aucun épisode disponible pour ce contenu.'))
        startingCircle.current = true
        try {
          party = await partyRequest(token, 'create', {circleId:group.id, name:name.slice(0,240), type, id:contentId,
            videoId:id, position:state.settings.rememberPosition ? resumePosition(state.progress,meta.type,id) : 0})
        } catch (error) {
          if ((error as {status?:number}).status === 409) throw Error(t('Une séance est déjà en cours dans ce salon.'))
          throw error
        } finally { startingCircle.current = false }
        if (seq !== sourceSequence.current) {
          void partyRequest(token,'leave',{code:party.code}).catch(()=>{})
          return
        }
        forcePicker = true
        setSourceTarget({meta,id,party})
      }
      const rankSources = plugins.length ? (await import('./plugin-runtime')).rankSources : (items: Stream[]) => items
      if (seq !== sourceSequence.current) return
      const videoId = id
      const saved = state.settings.sourcePreferences?.find(p =>
        p.contentId === meta.type + ':' + meta.id && p.videoId === videoId)
      const preferred = saved ?? (automatic ? state.settings.sourcePreferences?.find(p =>
        p.contentId === meta.type + ':' + meta.id) : undefined)
      let early: Promise<boolean> | undefined
      const pool = { items: [] as Stream[], completed: Promise.resolve([] as Stream[]) }
      sourcePool.current = pool
      const request = preloader.consume(meta.type, videoId, (result) => {
        pool.items = result.items
        if (seq !== sourceSequence.current) return
        setSourceGroups(result.groups)
        const ordered = result.groups.flatMap(group => equivalentSources(rankSources(result.items.filter(s => s.addonKey === group.key), plugins), state.settings, meta).items)
        setSourceList(health.rank(ordered))
        setSourceLoading(result.pending > 0)
        // The current provider can be ready long before the other addons. Honour
        // an exact per-episode choice first and keep the full pool for recovery.
        if (!party && !forcePicker && !early && preferred?.fingerprint && !preferred.failedAt &&
            result.groups.some(g => matchesProvider(g.key,preferred.provider) && !g.pending && !g.failed) &&
            !result.groups.some(g => matchesProvider(g.key,preferred.provider) && g.pending)) {
          const candidate = saved ? previouslyUsedSource(ordered, state.settings, meta, videoId)
            : Promise.resolve(equivalentSources(ordered, state.settings, meta).equivalent)
          early = candidate.then(async stream => {
            if (!stream || seq!==sourceSequence.current || !await health.mayAutoplay(stream) || seq !== sourceSequence.current || launchLock.current) return false
            await play(stream, { meta, id: videoId, party,partner })
            return true
          }).catch(() => false)
        }
      })
      pool.completed = request.then(result => result.items, () => [])
      const [r, fullMeta] = await Promise.all([
        request,
        isGrouped(meta) || meta.shuffleEpisode || meta.videos?.length && (automatic || isAnime(meta)) || meta.logo && (meta.type === 'movie' || meta.videos?.length) ? Promise.resolve(meta) : metadata(catalogAddons, meta),
      ])
      if (seq !== sourceSequence.current) return
      if (early && await early) return
      if (seq !== sourceSequence.current || launchLock.current) return
      meta = fullMeta
      setSourceTarget({ meta, id, party,partner })
      void skipSegments(meta, id, state.settings).catch(() => {})
      const matching = equivalentSources(rankSources(r.items, plugins), state.settings, meta)
      const ranked = health.rank(r.groups.flatMap(group => matching.items.filter(s => s.addonKey === group.key)))
      setSourceList(ranked)
      const failedSource = state.settings.sourcePreferences?.some(p => p.contentId === meta.type + ':' + meta.id && p.videoId === id && p.failedAt)
      const nextStream = forcePicker || failedSource || party
        ? undefined
        : ((await previouslyUsedSource(ranked, state.settings, meta, id)) ??
          (advance || fromDevice ? matching.equivalent : undefined) ??
          (fromDevice ? ranked.find(stream=>stream.url) : undefined))
      if (seq !== sourceSequence.current) return
      if (nextStream && await health.mayAutoplay(nextStream)) {
        if(seq!==sourceSequence.current||launchLock.current)return
        await play(nextStream, { meta, id, party,partner })
        return
      }
      setSourceError(
        r.failed
          ? r.failed + ' fournisseur(s) indisponible(s).'
          : r.providers
            ? ''
            : t('Ajoutez un addon de sources pour ce contenu.'),
      )
    } catch (e) {
      if (seq === sourceSequence.current) setSourceError(message(e))
    } finally {
      if (seq === sourceSequence.current) {
        setSourceLoading(false)
        setAdvancing(false)
        // play() consumes the sequence on success. Only a genuine fallback
        // should uncover the picker underneath the previous Android player.
        if (previousSession) void invoke('update_media', { session: previousSession, releaseEpisode: true }).catch(() => {})
      }
    }
  }
  async function createWatchCollection(plugin: PrimioPlugin, order = defaultWatchOrder(plugin), open = true) {
    if (!order) return
    const profileId = state.activeProfileId, id = await watchCollectionId(plugin)
    if (latestState.current.activeProfileId !== profileId) throw Error(t('Le profil a changé. Réessayez depuis ce profil.'))
    importWatchCollection(latestState.current, plugin, order, id)
    setState(s => s.activeProfileId === profileId ? importWatchCollection(s, plugin, order, id) : s)
    if (open) {
      setCollectionId(id)
      setLibrarySort('manual')
      setLibraryDescending(false)
      setLibraryStatus('all')
      setLibraryFilter('all')
      navigate('library')
    }
    notify(t('Collection prête dans Ma liste'))
  }
  async function savePluginConfiguration(plugin: PrimioPlugin | null, changes: Partial<UserState['settings']>, order?: WatchOrder) {
    const profileId = pluginConfiguration?.profileId
    if (!profileId || latestState.current.activeProfileId !== profileId) throw Error(t('Le profil a changé. Réessayez depuis ce profil.'))
    const validated = plugin ? (await import('./plugin-runtime')).availablePlugin(plugin) : null
    if (validated && !installedPlugins.some(p => p.id === validated.id)) throw Error(t('Ce plugin n’est plus installé.'))
    const id = validated && order ? await watchCollectionId(validated) : undefined
    if (latestState.current.activeProfileId !== profileId) throw Error(t('Le profil a changé. Réessayez depuis ce profil.'))
    const update = (s: UserState): UserState => {
      if (s.activeProfileId !== profileId) return s
      const next = { ...s, settings: { ...s.settings, ...changes } }
      return validated && order && id ? importWatchCollection(next, validated, order, id) : next
    }
    update(latestState.current)
    setState(update)
    if (validated) setPlugins(list => {
      const updated = list.map(p => p.id === validated.id ? { ...validated, enabled:plugin?.enabled??p.enabled } : p)
      return plugin?.enabled !== false && (pluginConfiguration?.plugin?.enabled===false || validated.id === 'primio.oled') ? enableInstalledPlugin(updated, validated) : updated
    })
    if (id) {
      setCollectionId(id); setLibrarySort('manual'); setLibraryDescending(false); setLibraryStatus('all'); setLibraryFilter('all')
      notify(t('Collection prête dans Ma liste'))
    }
  }
  onPlayerEvent.current = (event, restored) => {
    if ((event.context?.accountId ?? 'local') !== (token ? email : 'local')) return
    const current = currentPlayback.current
    const matches = current && event.context?.videoId === current.videoId &&
      event.context.profileId === current.profileId && event.context.meta?.id === current.meta.id &&
      event.context.sessionId === current.sessionId && event.updatedAt >= current.startedAt
    if (current && !matches && event.context?.sessionId) return
    setState(s => {
      const updated=mergeNativeProgress(s,event)
      if(!matches||!current.partner||s.activeProfileId!==current.profileId||event.duration<=0||event.context?.sourceError)return updated
      return alsoRecord(updated,current.partner,current.meta,current.videoId,event.position,event.duration,event.updatedAt)
    })
    if (!matches || current.closed || (current.lastEvent ?? 0) > event.updatedAt) return
    current.lastEvent = event.updatedAt
    if(!restored && !current.simklSent && !event.context.sourceError && current.profileId===state.activeProfileId && event.duration>0 && event.position>=event.duration*.95){
      current.simklSent=true
      sendViewing(current.meta,current.videoId)
    }
    if(!restored && (event.closed || event.requestedVideoId) && !current.rated && (event.context.sourceError || event.updatedAt-current.startedAt>15000 && event.duration>0)){
      current.rated=true
      void health.record(current.stream,event.context.sourceError?'error':event.context.stalled?'stall':'ok').catch(()=>{})
    }
    if(!restored && !event.context.sourceError && (family.limit||current.partner) && (event.closed || event.requestedVideoId || event.updatedAt - (current.lastFamilyUpdate ?? current.startedAt) > 60000)){
      current.lastFamilyUpdate=event.updatedAt
      void family.count(current.meta,current.videoId,current.partner).catch(fail)
    }
    if(!restored && !event.context.sourceError && (event.closed||event.requestedVideoId))
      rememberViewing(playbackScope,current.meta,current.videoId,event.position,event.duration)
    current.recovery?.update(event)
    if (event.requestedVideoId) {
      episodeRequest.current(event)
      return
    }
    if (!event.closed) {
      if(!restored && event.position>0 && event.duration>0 && autoQueue.current){
        const queue=autoQueue.current;autoQueue.current=null;queue()
      }
      if (!restored) warmNext.current?.(event)
      return
    }
    current.closed = true
    movieQueue.current=null
    sessionCarry.current=null
    // On Android the focus restore may deliver this exact playback's final
    // snapshot before the live event. The matching session and closed guard above
    // keep the handoff single-use in either order.
    if (!event.context.sourceError && event.context.castConnected &&
        current.profileId === state.activeProfileId && !current.party && !current.partner &&
        !guest && !family.limit && !Object.keys(current.stream.behaviorHints?.proxyHeaders?.request ?? {}).length) {
      setCastTarget({meta:current.meta, stream:{...current.stream,url:current.url}, profileId:current.profileId,
        videoId:current.videoId, position:event.position, connected:event.context.castConnected})
    }
    if (current.party && !event.context.sourceError) void partyRequest(token, 'leave', {code:current.party.code}).catch(() => {})
    setPlayback(null)
    if (event.context.sourceError && current.recovery) {
      recordDiagnostic('player', 'Stream unavailable')
      if (launchLock.current) pendingRecovery.current = current
      else void recoverPlayback(current)
    }
  }
  async function recoverPlayback(previous: Playback) {
    const recovery = previous.recovery
    if (!recovery || state.activeProfileId !== previous.profileId || (token ? email : 'local') !== previous.accountId) return
    const sequence = sourceSequence.current
    sourceResume.current = { videoId: previous.videoId, position: recovery.position }
    const next = navigator.onLine && state.settings.autoSource!==false ? await recovery.next() : undefined
    if (sequence !== sourceSequence.current || playbackScope !== previousPlaybackScope.current || launchLock.current) return
    if (next && navigator.onLine) {
      notify(t('Préparation de la source…'))
      await play(next, { meta: previous.meta, id: previous.videoId, party:previous.party,partner:previous.partner }, recovery)
    } else {
      notify(t('La source ne répond pas. Essayez une autre source.'))
      void chooseSources(previous.meta, previous.videoId, undefined, true, previous.party,previous.partner)
    }
  }
  episodeRequest.current = (event) => {
    if (
      !event.requestedVideoId ||
      !event.actionId ||
      handledEpisode.current === event.actionId ||
      !playback ||
      (event.context?.accountId ?? 'local') !== (token ? email : 'local') ||
      event.context.profileId !== state.activeProfileId
    )
      return
    handledEpisode.current = event.actionId
    const current = playback
    // Both players can emit a second close event during teardown. The new
    // episode owns the same room and must not be disconnected by that event.
    current.closed = true
    const party = current.party
    sourceResume.current =
      event.requestedVideoId === current.videoId
        ? { videoId: current.videoId, position: event.position }
        : null
    setPlayback(null)
    sessionCarry.current={scope:playbackScope,id:event.requestedVideoId,sleep:event.context.sleepSession}
    const movies=movieQueue.current
    if(movies?.scope===playbackScope && movies.items[0]?.id===current.videoId && movies.items[1]?.id===event.requestedVideoId&&!party&&!current.partner){
      const next=movies.items[1]
      movieQueue.current={scope:playbackScope,items:movies.items.slice(1)}
      void chooseSources(next,next.id,true,false,undefined,undefined,false,true)
      return
    }
    if (party && event.requestedVideoId !== current.videoId) {
      const nextId = event.requestedVideoId
      const sequence = ++sourceSequence.current
      const next = { ...party, videoId: nextId, position: 0, epoch: (party.epoch ?? 0) + 1,
        participants: undefined, waiting: true }
      void partyRequest(token, 'status', {code: party.code}).then(snapshot => {
        if (sequence !== sourceSequence.current || playbackScope !== previousPlaybackScope.current) return
        void chooseSources(current.meta, snapshot.videoId, true, false,
          {...snapshot, advertise:party.advertise})
      }, () => {
        if (sequence === sourceSequence.current && playbackScope === previousPlaybackScope.current)
          void chooseSources(current.meta, nextId, undefined, true, next)
      })
      return
    }
    void chooseSources(
      current.meta,
      event.requestedVideoId,
      !!event.autoPlay && event.requestedVideoId !== current.videoId,
      !event.autoPlay,
      party,current.partner,
    )
  }
  async function play(stream: Stream, override?: SourceTarget, retry?: Recovery) {
    if ((!sourceTarget && !override) || launchLock.current) return
    launchLock.current = true
    setLaunching(true)
    const sequence = sourceSequence.current
    const target = { ...(override ?? sourceTarget!) }
    try {
      // Sources may arrive before the metadata request finishes. Always hydrate
      // episodic playback here too, including launches from Continue Watching.
      if (target.meta.type !== 'movie' && !target.meta.videos?.length) {
        target.meta = await metadata(catalogAddons, target.meta)
        if (sequence !== sourceSequence.current) return
      }
      if(target.partner&&!state.profiles.some(p=>p.id===target.partner))throw Error(t('Profil indisponible'))
      const access=await family.inspect(target.meta,target.id,target.partner)
      if(sequence!==sourceSequence.current)return
      if((access.controlled||target.partner)&&(stream.externalUrl&&!stream.url||isAndroid()&&state.settings.player==='external'))throw Error(t('Utilisez le lecteur intégré.'))
      const url = playbackUrl(stream)
      if (target.party && (stream.externalUrl && !stream.url || (isAndroid() && state.settings.player === 'external'))) throw Error(t('Watch Party nécessite le lecteur intégré.'))
      if (stream.externalUrl && !stream.url) {
        await openLink(url)
        return
      }
      const native = isTauri()
      const external = state.settings.player === 'external' && isAndroid()
      const { aniSkip, skipIntro, skipRecaps, autoNextEpisode } = state.settings
      const extrasKey = (id: string,meta=target.meta) => JSON.stringify([playbackScope, meta.type, meta.id, id,
        catalogAddons.map(a => a.url), aniSkip, skipIntro, skipRecaps])
      const prepare = (id: string,meta=target.meta) => prepareExtras(
        subtitles(catalogAddons, meta.type, id), skipSegments(meta, id, state.settings))
      const cached = warmed.current && warmed.current.key === extrasKey(target.id) &&
        Date.now() - warmed.current.at < nextEpisodeTtl ? warmed.current : null
      warmed.current = null
      const extras = external ? prepareExtras(Promise.resolve([]), Promise.resolve([])) :
        cached?.extras ?? prepare(target.id)
      const [remembered, options, ranking] = await Promise.all([
        rememberSource(state.settings, target.meta, target.id, stream),
        native ? import('./downloads').then(m => m.playerOptions(state.settings)) : undefined,
        plugins.length ? import('./plugin-runtime') : undefined,
        native ? undefined : extras.settled,
      ])
      if (sequence !== sourceSequence.current) return
      const { subs, segments, afterOpen } = extras.snapshot(stream.subtitles ?? [])
      const fingerprint = remembered.sourcePreferences?.find(p => p.contentId === target.meta.type + ':' + target.meta.id && p.videoId === target.id)?.fingerprint
      if (target.party) {
        const status = await partyRequest(token,'loading',{code:target.party.code,epoch:target.party.epoch})
        if (sequence !== sourceSequence.current) return
        if (status.videoId !== target.id || status.epoch !== target.party.epoch) {
          void chooseSources(target.meta, status.videoId, undefined, true, status)
          return
        }
        target.party = {...status, advertise:target.party.advertise}
      }
      const position = target.partner && !retry ? Math.min(resumePosition(state.progress,target.meta.type,target.id),resumePosition(state.profiles.find(p=>p.id===target.partner)?.progress??[],target.meta.type,target.id)) : target.party ? target.party.position : retry?.position ?? (
        sourceResume.current?.videoId === target.id
          ? sourceResume.current.position
          : state.settings.rememberPosition
            ? resumePosition(state.progress, target.meta.type, target.id)
            : 0)
      const mediaSession = crypto.randomUUID?.() ?? Date.now() + '-' + sequence
      const sourceId=native&&token&&fingerprint&&!access.controlled ? await scopeId(mediaSession+fingerprint) : undefined
      if(sequence!==sourceSequence.current)return
      const pool = sourcePool.current
      const rank = (items: Stream[]) => health.rank(equivalentSources(ranking ? ranking.rankSources(items, plugins) : items, remembered, target.meta).items)
      const recovery = native && !external && pool
        ? retry ?? sourceRecovery(stream, position, () => rank(pool.items), pool.completed.then(rank))
        : undefined
      const p: Playback = { partner:target.partner,meta: target.meta, videoId: target.id, stream, url, subs, fingerprint, party:target.party,
        sessionId: recovery ? mediaSession : undefined, recovery,
        startedAt: Date.now(), profileId: state.activeProfileId, accountId: token ? email : 'local' }
      setState(s => ({ ...s, settings: { ...s.settings, sourcePreferences: remembered.sourcePreferences } }))
      currentPlayback.current = p
      setPlayback(p)
      if (native) {
        const queue = episodeQueue(target.meta, target.id, Date.now(), hideSpoilers, state.progress, target.party ? undefined : guides.skip(target.meta))
        const movies=movieQueue.current
        const movieNext=movies?.scope===playbackScope && target.meta.type==='movie' && movies.items[0]?.id===target.id &&
          !external&&!access.controlled&&!target.party&&!target.partner&&!guest ? movies.items[1] : undefined
        if(movieNext)queue.nextVideoId=movieNext.id
        const nextMeta=movieNext??target.meta
        const currentEpisode = queue.episodes.find(item => item.current)
        const current = () => currentPlayback.current === p && previousPlaybackScope.current === playbackScope
        autoQueue.current=!movieNext && smart.now.current.next && queue.nextVideoId && !external && !target.party && !access.controlled ? ()=>{
          void smartDownload(target.meta,queue.nextVideoId,p.profileId,p.accountId,state.progress,catalogAddons,remembered,
            ()=>current()&&smart.now.current.next,items=>ranking?ranking.rankSources(items,plugins):items)
            .catch(()=>recordDiagnostic('download','Automatic episode download unavailable'))
        }:null
        warmNext.current = state.settings.smartPreload!==false && (autoNextEpisode||!!movieNext) && queue.nextVideoId && !external && !target.party && !access.controlled && !target.meta.shuffleEpisode ? event => {
          if (!current() || event.updatedAt < p.startedAt || event.context?.videoId !== p.videoId ||
              event.context.profileId !== p.profileId || (event.context.accountId ?? 'local') !== p.accountId ||
              event.context.depleting || !nearEnd(event.position, event.duration, extras.segments, event.context.chapterOutro) || !navigator.onLine ||
              (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return
          warmNext.current = null
          const id=queue.nextVideoId
          void invoke<boolean>('unmetered_connection').then(async allowed => {
            if (!allowed || !current() || p.closed) return
            const warmKey=crypto.randomUUID?.()
            warmed.current = { warmKey, key: extrasKey(id,nextMeta), at: Date.now(), extras: prepare(id,nextMeta) }
            const result=await preloader.prepare(nextMeta.type,id,nextEpisodeTtl,true)
            if (!current() || p.closed || warmed.current?.warmKey !== warmKey) return
            const saved = remembered.sourcePreferences?.find(choice =>
              choice.contentId === nextMeta.type + ':' + nextMeta.id && choice.videoId === id)
            if (saved?.failedAt) return
            const ranked = rank(result.items)
            const s = await previouslyUsedSource(ranked, remembered, nextMeta, id) ??
              equivalentSources(ranked, remembered, nextMeta).equivalent ?? (movieNext ? ranked.find(stream=>stream.url) : undefined)
            // The preloader retains the Stream instance. Its probe is shared
            // with autoplay, including a tap while the check is still running.
            if (!s || !measurable(s) || !await health.mayAutoplay(s)) return
            if (warmKey && current() && !p.closed && !smart.now.current.next && warmed.current?.warmKey === warmKey &&
                resumePosition(state.progress,nextMeta.type,id) <= 0) {
              await invoke('warm_episode',{url:s.url,key:warmKey})
            }
          }).catch(()=>{})
        } : null
        if(!retry&&access.controlled)await family.count(target.meta,target.id,target.partner)
        if(!current())return
        await invoke('play_media', {
          url,
          title: playbackTitle(target.meta, target.id),
          external,
          position,
          playerExtra: JSON.stringify({
            theme: resolveTheme(plugins, state.settings.oledAccent),
            mediaSession,
            allowEpisodeHandoff: !!queue.nextVideoId && !!p.sessionId && !external && !target.party && !target.partner &&
              !access.controlled && !guest && !family.pair(target.meta) && !target.meta.shuffleEpisode,
            canTransfer: !!token && online && !expired && !tv && !target.party && !target.partner && !access.controlled && !guest,
            canCast: !tv && !target.party && !target.partner && !access.controlled && !guest &&
              !Object.keys(stream.behaviorHints?.proxyHeaders?.request ?? {}).length,
            stopAt:access.stopAt,
            canLearn:!access.controlled,
            warmKey:cached?.warmKey,
            sourceChanged: !!retry,
            party: target.party && {code:target.party.code,host:target.party.host,revision:target.party.revision,
              lastMessage:target.party.lastMessage,lastReaction:target.party.lastReaction,epoch:target.party.epoch,
              canSwitch:target.party.canSwitch,autoNext:autoNextEpisode && !target.meta.shuffleEpisode},
            shuffleEpisode: target.meta.shuffleEpisode,
            ...queue,
            ...options,
            resumePercent: !target.party && !target.partner && !retry && !position ? state.progress.find(p=>p.type===target.meta.type&&p.videoId===target.id)?.resumePercent : undefined,
            originalTrackLanguage: target.meta.originalLanguage,
            displayTitle: target.meta.name.toLocaleUpperCase(language),
            episodeLabel: currentEpisode?.episode
              ? t('Saison {n}', {n:currentEpisode.season}) + '  ·  ' + t('Épisode {n}', {n:currentEpisode.episode})
              : undefined,
            movieNext: movieNext?.name,
            sleepSession: sessionCarry.current?.scope===playbackScope && sessionCarry.current.id===target.id ? sessionCarry.current.sleep : undefined,
            autoNextEpisode: !target.party && !target.meta.shuffleEpisode && (!!movieNext||autoNextEpisode),
            trackPreferences: state.settings.trackPreferences?.find(
              (p) => p.contentId === target.meta.id && (!p.contentType || p.contentType===target.meta.type),
            ),
          }),
          progressContext: JSON.stringify({
            sessionId: p.sessionId,
            playbackSession: mediaSession,
            sourceId,
            platform: tv ? 'tv' : currentDevicePlatform(),
            discordRelay: discord.relay,
            profileId: state.activeProfileId,
            accountId: token ? email : 'local',
            meta: playbackMeta(target.meta, target.id),
            videoId: target.id,
            sourceFingerprint: fingerprint,
          }),
          headers: stream.behaviorHints?.proxyHeaders?.request ?? {},
          subtitles: subs,
          language: audioPreference(state.settings, target.meta),
          subtitleLanguage: state.settings.subtitleLanguage,
          seekBackward: state.settings.seekBackward,
          seekForward: state.settings.seekForward,
          subtitleSize: state.settings.subtitleSize,
          playbackSpeed: state.settings.playbackSpeed,
          hardwareDecoding: state.settings.hardwareDecoding,
          showSubtitles: state.settings.subtitles,
          cacheSizeGb: state.settings.cacheSizeGb,
          skipSegments: segments,
          autoSkipIntro: state.settings.autoSkipIntro,
        })
        if (sequence !== sourceSequence.current) return
        if (external) setPlayback(null)
        else afterOpen(current, patch => {
          void invoke('update_media', { session: mediaSession, ...patch })
            .catch(() => recordDiagnostic('player', 'Optional media update failed'))
        })
      } else if (state.settings.player === 'external') {
        setPlayback(null)
        throw Error(t('Le choix des lecteurs externes est disponible dans l’application Android.'))
      }
      sourceResume.current = null
      ++sourceSequence.current
      setAdvancing(false)
      setSourceLoading(false)
      setSourceTarget(null)
    } catch (e) {
      if (sequence === sourceSequence.current) {
        setState(s => ({ ...s, settings: failSavedSource(s.settings, target.meta, target.id, currentPlayback.current?.fingerprint) }))
        setPlayback(null)
        if (target.party) void partyRequest(token,'choosing',{code:target.party.code,epoch:target.party.epoch}).catch(() => {})
        if (retry) setSourceTarget(target)
        setSourceError(message(e))
      }
    } finally {
      launchLock.current = false
      setLaunching(false)
      const pending = pendingRecovery.current
      pendingRecovery.current = null
      if (pending) void recoverPlayback(pending)
    }
  }
  async function downloadSource(stream: Stream) {
    if(sourceTarget&&family.check(sourceTarget.meta,sourceTarget.id)){notify(t(family.check(sourceTarget.meta,sourceTarget.id)));return}
    if (!sourceTarget) return
    if (!isTauri()) {
      notify(t('Les téléchargements sont disponibles sur Android.'))
      return
    }
    try {
      const url = playbackUrl(stream)
      if (!stream.url) throw Error(t('Cette source ouvre un service externe.'))
      const episode = sourceTarget.meta.videos?.find((v) => v.id === sourceTarget.id)
      const title =
        sourceTarget.meta.name +
        (episode ? ' · S' + (episode.season ?? 1) + ' E' + (episode.episode ?? 1) : '')
      await invoke('download_start', {
        url,
        title,
        metadata: {
          meta: {
            id: sourceTarget.meta.id,
            type: sourceTarget.meta.type,
            name: sourceTarget.meta.name,
            poster: sourceTarget.meta.poster,
            logo: sourceTarget.meta.logo,
            category: sourceTarget.meta.category,ageRating:sourceTarget.meta.ageRating,
          },
          videoId: sourceTarget.id,
          profileId: state.activeProfileId,
          accountId: token ? email : 'local',
        },
        headers: stream.behaviorHints?.proxyHeaders?.request ?? {},
        wifiOnly: state.settings.downloadWifiOnly,
      })
      notify(t('Téléchargement ajouté à Ma liste'))
    } catch (e) {
      setSourceError(message(e))
    }
  }
  async function playOffline(item: OfflineItem) {
    const sequence = sourceSequence.current
    try {
      const denied=family.check(item.meta.meta,item.meta.videoId)
      if(denied)throw Error(t(denied))
      if(family.limit)await family.count(item.meta.meta,item.meta.videoId)
      const options = await (await import('./downloads')).playerOptions(state.settings)
      if (sequence !== sourceSequence.current) return
      const p: Playback = {
        meta: item.meta.meta,
        videoId: item.meta.videoId,
        stream: {},
        url: '',
        subs: [],
        startedAt: Date.now(),
        profileId: state.activeProfileId,
        accountId: token ? email : 'local',
      }
      setPlayback(p)
      await invoke('play_download', {
        id: item.id,
        options: {
          theme: resolveTheme(plugins, state.settings.oledAccent),
          ...options,
          stopAt:endTime(family.limit),
          canLearn:!family.limit,
          deleteWatched:!item.meta.automatic&&!smart.policy.pinned.includes(item.id)&&options.deleteWatched,
          trackPreferences: state.settings.trackPreferences?.find(
            (p) => p.contentId === item.meta.meta.id && (!p.contentType || p.contentType===item.meta.meta.type),
          ),
          title: item.title,
          displayTitle: item.meta.meta.name.toLocaleUpperCase(language),
          ...episodeQueue(
            item.meta.meta,
            item.meta.videoId,
            Date.now(),
            hideSpoilers,
            state.progress,
            guides.skip(item.meta.meta),
          ),
          context: {
            profileId: state.activeProfileId,
            accountId: token ? email : 'local',
            meta: playbackMeta(item.meta.meta, item.meta.videoId),
            videoId: item.meta.videoId,
          },
          position: state.settings.rememberPosition
            ? resumePosition(state.progress, item.meta.meta.type, item.meta.videoId)
            : 0,
        },
      })
    } catch (e) {
      setPlayback(null)
      fail(e)
    }
  }
  async function copyManifest(url: string) {
    try {
      if (isTauri()) await invoke('copy_text', { text: url })
      else await navigator.clipboard.writeText(url)
      notify(t('Lien du manifeste copié'))
    } catch {
      setManifestCopy(url)
    }
  }
  async function copyDetail(meta: Meta) {
    try {
      const url = detailShareUrl(meta)
      if (isTauri()) await invoke('copy_text', { text: url })
      else await navigator.clipboard.writeText(url)
      setDetailActions(false)
      notify(t('Lien de la fiche copié'))
    } catch (e) {
      fail(e)
    }
  }
  async function checkAddon(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      setCandidate(await inspectAddon(addonInput))
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  function installAddon(a: Addon) {
    if (state.addons.length >= 100 && !state.addons.some(item => item.url === a.url)) {
      setError(t('Limite de 100 addons atteinte.'))
      return
    }
    if (a.manifest.behaviorHints?.configurationRequired) {
      setError(t('Configurez cet addon sur son site, puis collez le manifeste configuré.'))
      return
    }
    setState((s) => ({
      ...s,
      addons: [...s.addons.filter((x) => x.url !== a.url), { url: a.url, enabled: true }],
    }))
    setCandidate(null)
    setAddOpen(false)
    setAddonInput('')
    notify(a.manifest.name + t(' installé'))
  }
  const [verification, setVerification] = useState<
    (VerificationChallenge & { register: boolean }) | null
  >(null)
  async function finishAuthentication(result: Authenticated, address: string, signup: boolean) {
    if (token) {
      // This is a renewal, not a fresh installation. Let the sync queue read
      // the last common snapshot and merge edits made offline on both devices.
      const owner = email.trim().toLowerCase()
      if (signup || !owner || owner !== address.trim().toLowerCase())
        throw Error(t('Reconnectez-vous au même compte pour conserver vos modifications.'))
      await writeSecure('session', JSON.stringify({ token: result.token, email, version: syncVersion }))
      setToken(result.token)
      setAuthOpen(false)
      setVerification(null)
      return
    }
    // Restore the account before enabling either sync hook: a fresh installation
    // must not upload its placeholder "main" profile into an existing account.
    const remote = readRevision(await api<{ version: number; state: UserState | null }>(
      '/account/sync', 'GET', undefined, result.token,
    ))
    if (remote.state) {
      const restored = remote.state
      const next = switchProfile(restored, restored.activeProfileId)
      if (changingSession.current || playbackScope !== previousPlaybackScope.current) return
      changingSession.current = true
      const session = { token: result.token, email: address, version: remote.version }
      try {
        await stageLogin(session, next)
        try {
          await finishLogin(session, next)
        } catch {
          setAuthOpen(false)
          setVerification(null)
          setReady(false)
          setRestoreError(true)
          return
        }
      } finally { changingSession.current = false }
      setState(next)
      setOnboarding(false)
      setMustChooseProfile(true)
      setProfileGate(true)
    }
    setToken(result.token)
    setEmail(address)
    setAuthOpen(false)
    setVerification(null)
    const next = signup
      ? {
          ...state,
          profiles: state.profiles.map((p) =>
            p.id === state.activeProfileId ? { ...p, name: result.user.username ?? p.name } : p,
          ),
        }
      : state
    if (signup && !remote.state) setState(next)
    setSyncVersion(remote.version)
    startupChecked.current = remote.state ? address.toLowerCase() : ''
    notify(signup ? t('Compte créé') : t('Connexion réussie'))
  }

  const nativeAuthActive = useRef(false)
  const [useRemote, setUseRemote] = useState(false)
  const pairTv = authOpen && tv && !register && !useRemote
  useEffect(() => {
    if (!authOpen) setUseRemote(false)
    if (!authOpen || pairTv || !isAndroid() || nativeAuthActive.current) return
    nativeAuthActive.current = true
    void invoke<
      (Authenticated | VerificationChallenge) & {
        cancelled?: boolean
        email: string
        register: boolean
      }
    >('native_auth', { register })
      .then(async (result) => {
        if (result.cancelled) return
        if ('verificationRequired' in result) {
          setVerification(result)
          return
        }
        await finishAuthentication(result, result.email, result.register)
      })
      .catch(fail)
      .finally(() => {
        nativeAuthActive.current = false
        setAuthOpen(false)
      })
  }, [authOpen, register, pairTv])
  async function authenticate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setAuthBusy(true)
    setError('')
    try {
      const email = String(f.get('email')).trim().toLowerCase(),
        password = String(f.get('password'))
      if (register && password !== f.get('passwordConfirmation'))
        throw Error(t('Les mots de passe ne correspondent pas.'))
      const result = await api<Authenticated | VerificationChallenge>(
        '/auth/' + (register ? 'signup' : 'login'),
        'POST',
        {
          emailVerification: true,
          captchaId: f.get('captchaId'),
          captchaAnswer: f.get('captchaAnswer'),
          email,
          password,
          ...(register
            ? {
                fullName: null,
                username: String(f.get('username')),
                passwordConfirmation: String(f.get('passwordConfirmation')),
                termsAccepted: f.get('terms') === 'on',
                termsVersion: '2026-09-23',
              }
            : {}),
        },
      )
      if ('verificationRequired' in result) {
        setAuthOpen(false)
        setVerification({ ...result, register })
      } else await finishAuthentication(result, email, register)
    } catch (e) {
      retryAuth(n => n + 1)
      fail(e)
    } finally {
      setAuthBusy(false)
    }
  }
  async function sync() {
    if (expired) return reconnect()
    if (!token) {
      requestLogin()
      return
    }
    setSyncing(true)
    try {
      await accountSync.sync()
    } finally {
      setSyncing(false)
    }
  }
  async function prepareIntegrationProfile() {
    const remote = readRevision(await api<{ version: number; state: UserState | null }>(
      '/account/sync',
      'GET',
      undefined,
      token,
    ))
    if (remote.state?.profiles?.some((p) => p.id === state.activeProfileId)) return
    if (remote.version !== syncVersion)
      throw Error(t('Synchronisez votre profil avant de connecter un service.'))
    const result = await api<{ version: number }>(
      '/account/sync',
      'PUT',
      { version: remote.version, state: snapshotState(state) },
      token,
    )
    setSyncVersion(result.version)
  }
  async function logout(deleting = false) {
    if(!deleting&&!await family.authorize())return
    if (loggingOut || changingSession.current) return
    changingSession.current = true
    setLoggingOut(true)
    const previousToken = token
    const removedOwner=deleting?accountOwner(email):undefined
    try {
      if (deleting) {
        await api('/account', 'DELETE', undefined, previousToken)
        deletedAccount.current = {language:state.settings.uiLanguage,owner:accountOwner(email)}
        setDeleteOpen(false)
      }
      // Local sign-out also works offline or with an expired/revoked token.
      // Persist the empty credential first, including for the native player.
      try {
        await markLogout(state.settings.uiLanguage,writeSecure,removedOwner)
        deletedAccount.current = null
      } catch (e) {
        if (!deleting) throw e
        // The server already deleted this account. Only the local marker
        // can be retried, without reactivating the previous credentials.
        setReady(false)
        setState(createState())
        setRestoreError(true)
      }
      setToken('')
      setEmail('')
      setSyncVersion(0)
      setProfileGate(false)
      setMustChooseProfile(false)
      setOnboarding(true)
      navigate('home')
      if (deletedAccount.current !== null) return
      if (previousToken && !deleting) void api('/account/logout', 'POST', undefined, previousToken).catch(() => {})
      try {
        setState(await finishLogout(state.settings.uiLanguage,writeSecure,removedOwner))
      } catch {
        // Never re-enable the old account or its persistence after clearing credentials.
        setReady(false)
        setState(createState())
        setRestoreError(true)
        return
      }
      notify(t(deleting ? 'Compte supprimé' : 'Déconnecté'))
    } catch (e) {
      fail(e)
    } finally {
      changingSession.current = false
      setLoggingOut(false)
    }
  }
  const dismissed=useMemo(()=>negatives(state.settings),[state.settings.opinions,state.settings.dismissedRecommendations])
  const animePool=useAnimePool(catalogAddons,ready&&online,playbackScope,state.library,dismissed)
  const home=useHomeRows(catalogAddons,state.settings.homeRows,ready&&online,state.settings.uiLanguage,snapshot?.rows)
  useSaveSnapshot(snapshotKey,snapshotAllowed && online && !addonsLoading && !busy,liveCatalogue,home.live)
  const editor=<HomeEditor key={playbackScope} addons={catalogAddons} settings={state.settings}
    previews={new Map(home.results).set('resume', continuing.map(p=>p.meta??p)).set('discover',catalogue)
      .set('movie',catalogue.filter(m=>m.type==='movie')).set('series',catalogue.filter(m=>m.type==='series')).set('anime',animePool.items)}
    save={homeRows=>setState(s=>({...s,settings:{...s.settings,homeRows,showContinue:!homeRows.find(r=>r.id==='resume')?.hidden}}))}/>
  const featured = useFeatured(
    catalogAddons,
    catalogue,
    state.library,
    tab === 'home' && !lumio && !selected && !playback,
    dismissed,
    continuing,
    home.featured,
    animePool.items, state.settings.ratings, state.progress,
  )
  const { hero, artwork } = useBannerImage(featured.current?.meta,playbackScope),
    saved = (m: Meta) => state.library.some((x) => x.id === m.id && x.type === m.type)
  const detailsId = useMemo(() => selected && watchVideoId(selected, state.progress,Date.now(),guides.skip(selected)), [selected, state.progress,guides.get])
  const detailsProgress = selected && detailsId ? findProgress(state.progress, selected.type, detailsId) : undefined
  const currentEpisode = selected?.videos?.find(v => v.id === detailsId)
  const community = useTitleVotes(selected, token, playbackScope, notify)
  const watchControls=selected && (
    <div className="watch-controls">
      <StatusChoice
        meta={selected}
        progress={state.progress}
        settings={state.settings}
        metas={releases.metas}
        onChange={(status) =>
          setState((s) => ({
            ...s,
            settings: {
              ...s.settings,
              titleStates: [
                ...(s.settings.titleStates ?? []).filter(
                  (x) => x.id !== collectionKey(selected),
                ),
                {
                  id: collectionKey(selected),
                  status,
                  updatedAt: Date.now(),
                  progressSignature: progressSignature(
                    s.progress.filter(
                      (p) => p.id === selected.id && p.type === selected.type,
                    ),
                  ),
                },
              ].slice(-2000),
            },
          }))
        }
      />
      <button
        type="button"
        className="share-title"
        aria-label={t('Partager')}
        title={t('Partager')}
        onClick={() => void copyDetail(selected)}
      >
        <Share2 size={19} aria-hidden="true" />
      </button>
      <RateButton value={state.settings.ratings?.find(r=>r.id===ratingKey(selected))?.score}
        community={!!token} onRate={n=>{setState(s=>rate(s,selected,n));void community.vote(n)}}/>
      <button type="button" className="reviews-toggle" aria-label={t('Avis')+' · '+(community.totals?.reviews??'')}
        title={t('Avis')} onClick={()=>{
          setDetailActions(false)
          setDetailSection('reviews')
          requestAnimationFrame(()=>document.querySelector<HTMLElement>('.feature-detail .section-reviews')?.focus({preventScroll:true}))
        }}>
        <MessageCircle size={20} aria-hidden="true"/>
        {community.totals?.reviews!=null&&<span>{community.totals.reviews}</span>}
      </button>
    </div>
  )
  const preload = selected && detailsId && !detailLoading && !refreshingDetail && online &&
    !profileGate && !profileLocked && !playback && !sourceTarget && !addonsLoading &&
    shouldPrepare(selected, state.library, state.progress) ? selected.type : null
  useEffect(() => {
    if (!preload || !detailsId) return
    const connection = (navigator as Navigator & {connection?: {saveData?:boolean}}).connection
    if (connection?.saveData) return
    const timer = setTimeout(() => preloader.prepare(preload, detailsId), 180)
    return () => { clearTimeout(timer); preloader.clear() }
  }, [preload, detailsId, preloader])
  const discoverCards=useMemo(()=>groupAnimeCards(catalogue),[catalogue])
  const poster = (m: Meta) => posterWithActions(m)
  const posterWithActions = (m: Meta, why?:()=>void) => (
    <PosterTile
      play={meta=>void chooseSources(meta)}
      why={why}
      key={m.type + ':' + m.id}
      meta={m}
      watched={isWatched(findProgress(state.progress, m.type, m.id))}
      onOpen={details}
    />
  )
  const activeCollection = state.collections?.find(c => c.id === collectionId)
  const preloadCollections = ready && online && !addonsLoading && !onboarding && !profileGate && !profileLocked &&
    tab === 'library' && state.library.length > 0 && shouldPreloadCollections(state.library, state.collections, librarySort)
  const collectionMetadata = useCollectionMetadata(state.library, catalogAddons, preloadCollections, playbackScope)
  const libraryMetas = useMemo(
    () => [...releases.metas, ...collectionMetadata.metas],
    [releases.metas, collectionMetadata.metas],
  )
  const searchItems = useMemo(() => [
    ...state.progress.slice().sort((a,b) => b.updatedAt - a.updatedAt).slice(0,20),
    ...state.library, ...libraryMetas, ...(selected?[selected]:[]), ...catalogue, ...animePool.items, ...[...home.results.values()].flat(),
  ], [state.progress, state.library, libraryMetas, selected, catalogue, animePool.items, home.results])
  useEffect(() => {
    if (!collectionMetadata.metas.length) return
    const full = new Map(collectionMetadata.metas.map(m => [collectionKey(m), m]))
    setState(s => {
      let changed = false
      const library = s.library.map(m => {
        const meta = full.get(collectionKey(m))
        if (m.poster || !meta?.poster) return m
        changed = true
        return { ...m, poster: meta.poster, name: meta.name || m.name, category: meta.category ?? m.category }
      })
      return changed ? { ...s, library } : s
    })
  }, [collectionMetadata.metas])
  const preloadedCovers = useRef(new Set<string>())
  useEffect(() => {
    if (!unlocked || !state.collections?.length) return
    for (const collection of state.collections) {
      const members = collectionMembers(collection, state.library, libraryMetas, state.progress, state.settings)
      const art = members.find(m => m.background)?.background ?? members.find(m => m.poster)?.poster
      if (!art || preloadedCovers.current.has(art)) continue
      preloadedCovers.current.add(art)
      const image = new Image()
      image.referrerPolicy = 'no-referrer'
      image.src = art
    }
  }, [unlocked, state.collections, state.library, libraryMetas, state.progress, state.settings])
  const showingLibrary = tab === 'library' && !selected && !pluginPage
  const visibleLibrary = useMemo(() => {
    if (!showingLibrary) return []
    const members = activeCollection
      ? collectionMembers(activeCollection, state.library, libraryMetas, state.progress, state.settings)
      : state.library
    const history = libraryStatus === 'all' ? null : historyByTitle(state.progress)
    const filtered = members.filter(m =>
      matchesCategory(m, libraryFilter) &&
      (!history || viewingStatus(m, history.get(collectionKey(m)) ?? [], state.settings, libraryMetas) === libraryStatus) &&
      (!state.settings.hideWatched || !titleWatched(m, state.progress, releases.metas)))
    return sortCollection(filtered, activeCollection?.sortRules?.length ? activeCollection.sortRules :
        [{ key: librarySort as import('./types').CollectionSortKey, direction: libraryDescending ? 'desc' : 'asc' }],
      state.library, libraryMetas, state.progress, state.settings, activeCollection?.items)
  }, [showingLibrary, activeCollection, state.library, state.progress, state.settings, libraryMetas,
    libraryFilter, libraryStatus, librarySort, libraryDescending, releases.metas, releases.now])
  const reconnectNotice = (
    <div className="reconnect-notice" role="status">
      <div><strong>{t('Session expirée')}</strong>
        <p>{t('Reconnectez-vous pour synchroniser votre liste et votre historique.')}</p>
      </div>
      <button className="primary" onClick={reconnect}>{t('Se reconnecter')}</button>
      {tab !== 'library' && tab !== 'account' && tab !== 'history' &&
        <button className="icon" aria-label={t('Fermer')} onClick={() => setReminderHidden(true)}><X /></button>}
    </div>
  )
  const heading = (
    title: string,
    back = !['home', 'explore', 'library', 'calendar'].includes(tab),
    library = false,
    more?: import('react').ReactNode,
  ) => (
    <header className="page-head">
      {back && (
        <button className="icon glass back-button" aria-label={t('Retour')} onClick={goBack}>
          <ArrowLeft />
        </button>
      )}
      <h1 className={library ? 'library-title' : undefined}>
        {title}
        {library && (
          <small className="library-title-count" aria-label={t(state.library.length === 1 ? '{n} titre' : '{n} titres', { n: state.library.length })}>
            {state.library.length}
          </small>
        )}
      </h1>
      {more}
      {title===t('Explorer')&&tab==='explore'&&family.loaded&&!family.limit&&!guest&&
        <button className="secondary live-entry" aria-label={t('Direct')} title={t('Direct')} onClick={()=>navigate('direct')}><TvMinimalPlay size={19}/><span>{t('Direct')}</span></button>}
      {library && (
          <div className="library-header-actions">
          <button className="icon" aria-label={t('Historique')} title={t('Historique')} onClick={() => navigate('history')}>
            <History />
          </button>
          <button className="icon" aria-label={t('Sorties')} title={t('Sorties')} onClick={() => navigate('calendar')}>
          <CalendarDays />
        </button>
          </div>
      )}
    </header>
  )
  const settingsDirectory = (
    <aside className="settings-directory">
      <button className="settings-intro" onClick={() => setProfileGate(true)}>
        <img src={avatarUrl(activeProfile.avatar)} alt="" />
        <span><strong>{activeProfile.name}</strong><small>{t('Changer de profil')}</small></span><ChevronRight />
      </button>
      {(
        [
          [Play, 'player', t('Lecture'), t('Lecteur')],
          [Captions, 'subtitles', t('Sous-titres'), t('Langue des sous-titres')],
          [SlidersHorizontal, 'options', t('Options'), t('Apparence et navigation')],
          [Blocks, 'addons', t('Addons'), t('Catalogues et sources')],
          [PluginIcon, 'plugins', t('Plugins'), t('Personnaliser Primio')],
          [UserRound, 'account', t('Compte et profils'), t('Connexion, synchronisation et profils')],
          [RefreshCw, 'integrations', t('Services connectés'), 'ChatGPT · Discord · Trakt · AniList · MyAnimeList'],
          [Download, 'downloads', t('Téléchargements'), t('Vidéos hors connexion et stockage')],
          [History, 'history', t('Historique'), t('Retrouver vos visionnages')],
          [Bell, 'notifications', t('Notifications'), t('Sorties')],
          [SlidersHorizontal, 'diagnostics', t('Diagnostic'), t('Rapports et assistance')],
        ] as const
      ).map(([Icon, id, label, description]) => (
        <button key={id} aria-label={label + " " + description} aria-current={tab === id ? "page" : undefined} className="settings-link glass" onClick={() => navigate(id)}>
          <Icon />
          <span>
            <strong>{label}</strong>
            <small>{description}</small>
          </span>
          <ChevronRight />
        </button>
      ))}
      <button className="settings-link glass" data-destination="party" onClick={()=>setInvitation({})}>
        <UsersRound /><span><strong>Watch Party</strong></span><ChevronRight />
      </button>
      <button className="settings-link glass" data-destination="circles" onClick={()=>showCircles()}>
        <UsersRound /><span><strong>{t('Salons entre amis')}</strong></span><ChevronRight />
      </button>
    </aside>
  )
  const navigationTab = tab==='direct'?'explore':tab === 'history' ? 'library' : tab === 'anime' ? 'explore'
    : ['notifications', 'continue'].includes(tab) ? 'home' : tab
  const page = selected ? 'detail' : pluginPage ? 'plugin' : lumio ? 'lumio' : tab
  useEffect(() => { if (page !== 'home') setDockOpen(false) }, [page])
  const visitedPages = useRef(new Set<string>())
  const pageScroll = useRef(new Map<string, number>())
  const lumioFocus = useRef(new Map<string, HTMLElement>())
  useEffect(() => { lumioFocus.current.clear() }, [playbackScope])

  const previousPage = useRef<typeof page | null>(null)
  const screenKey =
    state.activeProfileId +
    ':' +
    (selected ? 'detail:' + selected.id : pluginPage ? 'plugin:' + pluginPage.id :
      lumio ? 'lumio:' + lumio.path.length : tab)
  function openCollection(scope: string, folder: Folder, session?: LumioSession) {
    const path = lumio?.scope === scope ? lumio.path : []
    if (path.length >= 16 || (folder.id && path.some(parent => parent.id === folder.id))) return
    savePageScroll()
    // An old sibling at this depth must not determine a new collection's position.
    pageScroll.current.delete(state.activeProfileId + ':lumio:' + (path.length + 1))
    setLumio({scope, path: [...path, folder], session})
  }
  if (tab === 'home' || tab === 'explore' || tab === 'anime')
    visitedPages.current.add(state.activeProfileId + ':' + (tab === 'anime' ? 'explore' : tab))
  function savePageScroll() {
    const scroller = isDesktop() ? document.querySelector<HTMLElement>('.page-slide') : null
    pageScroll.current.set(screenKey, scroller ? scroller.scrollTop : window.scrollY)
  }
  useLayoutEffect(() => {
    const scroller = isDesktop() ? document.querySelector<HTMLElement>('.page-slide') : null
    const initial = previousPage.current === null
    const backToHome = page === 'home' && previousPage.current === 'detail'
    const returning = previousPage.current === 'detail' || previousPage.current === 'lumio'
    const origin = !tv && returning ? lumioFocus.current.get(screenKey) : undefined
    previousPage.current = page
    const top = backToHome && !tv ? 0 : (pageScroll.current.get(screenKey) ?? 0)
    const restore = () => {
      if (scroller) scroller.scrollTop = top
      else window.scrollTo({ top, behavior: 'instant' })
    }
    // The first page is already at its origin. Writing scrollTop during mount
    // forces layout before the native shell has even attached its classes.
    if (!initial) restore()
    if (origin && (page === 'home' || page === 'lumio')) {
      lumioFocus.current.delete(screenKey)
      const fallback = page === 'home' ? '.lumio .lumio-tile' : '.lumio-page:not([hidden]) .back-button'
      const target = origin.isConnected && !origin.closest('[hidden],[inert]') && !origin.matches(':disabled')
        ? origin : pageRef.current?.querySelector<HTMLElement>(fallback)
      target?.focus({ preventScroll: true })
    }
    const frame = initial ? undefined : requestAnimationFrame(restore)
    const target = scroller ?? window
    const remember = () => {
      const y = scroller ? scroller.scrollTop : window.scrollY
      document.documentElement.classList.toggle('scrolled', y > 32)
      pageScroll.current.set(screenKey, y)
    }
    if (!initial) remember()
    target.addEventListener('scroll', remember, { passive: true })
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      target.removeEventListener('scroll', remember)
    }
  }, [screenKey, page, tv])
  useTvFocus(tv && ready,profileGate?'profiles':onboarding?'welcome':screenKey)
  useLayoutEffect(() => {
    const from = posterOrigin.current
    posterOrigin.current = null
    const swipe=swipeDirection.current
    swipeDirection.current=null
    if (!allowMotion()) return
    if (swipe) {
      const transition=pageRef.current?.animate([
        {transform:'translateX('+(swipe==='left'?16:-16)+'px)',opacity:.78},
        {transform:'none',opacity:1},
      ],{duration:160,easing:motionOut})
      return ()=>transition?.cancel()
    }
    if (!selected || !from?.width) return
    const poster=pageRef.current?.querySelector<HTMLElement>('.detail-poster')
    if(!poster?.animate)return
    const to=poster.getBoundingClientRect()
    if(!to.width||!to.height||to.bottom<=0)return
    const x=from.left+from.width/2-to.left-to.width/2
    const y=from.top+from.height/2-to.top-to.height/2
    const move=poster.animate([
      {transform:'translate('+x+'px,'+y+'px) scale('+from.width/to.width+')'},
      {transform:'none'},
    ],{duration:185,easing:motionOut})
    const fade=pageRef.current?.querySelector('.detail-art > .media-image')?.animate(
      [{opacity:0},{opacity:1}],{duration:160,easing:motionOut})
    return ()=>{move.cancel();fade?.cancel()}
  }, [screenKey])
  const featuredSwipe = useFeaturedSwipe(featured.index, featured.items.length, featured.setIndex,
    canOpenDock && state.settings.swipeNavigation ? () => setDockOpen(true) : undefined)
  useEffect(() => {
    if (canPreloadDetails && tab === 'home' && hero) preloadDetail(hero)
  }, [canPreloadDetails, tab, hero, preloadDetail])
  const homePage = (
    <main
      key={state.activeProfileId + ':home'}
      hidden={page !== 'home'}
    >
      <section
        className="hero"
        data-category={featured.current?.category}
        {...featuredSwipe}
      >
        <MediaImage key={playbackScope} className="banner-art" src={artwork || '/brand/orbit.webp'} fallback={hero?.background} bannerPoster={hero?.poster} eager retain />
        <div className="hero-copy">
          {hero && <span className="eyebrow">
            {[isAnime(hero) ? t('Anime') : hero.type === 'movie' ? t('Film') : t('Série'),
              hero.genres?.[0] && genreLabel(hero.genres[0]), hero.releaseInfo, seasonLabel(hero)].filter(Boolean).join('   •   ')}
          </span>}
          <BannerTitle title={hero?.name ?? t('Votre cinéma, autrement.')} />
          {hero && imdbScore(hero)>0 && <span className="hero-rating">IMDb · ★ {imdbScore(hero).toFixed(1)}/10</span>}
          <p>{hero?.description || (!hero && t('Tous vos univers, au même endroit.'))}</p>
          <div className="hero-actions">
            {tv && handoff.remote && !sourceTarget && !boundCircle && (
              <button className="tv-resume secondary" onClick={()=>{
                const remote=handoff.remote
                if(!remote)return
                void sendRemoteCommand(state.activeProfileId,remote.session,token,{type:'pause'})
                receiveOnTv(remote)
              }}><TvMinimalPlay/><span>{t('Reprendre sur TV')}<small>{handoff.remote.name}</small></span></button>
            )}
            <button className="primary" disabled={(addonsLoading || busy) && !hero}
              onClick={() => hero ? chooseSources(hero) : navigate('addons')}>
              <TrailerPlay fill="currentColor" />{!hero ? t('Explorer les addons') : t('Regarder')}
            </button>
            {hero && <>
              <button className="secondary hero-details" onClick={() => details(hero)}><DetailsIcon />{t('Détails')}</button>
              <button className="icon hero-bookmark" aria-label={saved(hero) ? t('Retirer de ma liste') : t('Ajouter à ma liste')} onClick={e => bookmark(hero,e.currentTarget)}>
                <Bookmark fill={saved(hero) ? 'currentColor' : 'none'} />
              </button>
            </>}
          </div>
        </div>
        {featured.items.length > 1 && (
          <div className="hero-pagination" aria-label={t('Recommandations')}>
            <button className="hero-step" aria-label={t('Précédent')} onClick={() => featured.setIndex(featured.index - 1)}><Previous /></button>
            {featured.items.map((item, index) => (
              <button
                key={collectionKey(item.meta)} className="hero-dot"
                aria-label={item.meta.name}
                aria-pressed={item === featured.current}
                onClick={() => featured.setIndex(index)}
              >
                <span /><MediaImage src={item.meta.background ?? item.meta.poster} />
              </button>
            ))}
            <button className="hero-step" aria-label={t('Suivant')} onClick={() => featured.setIndex(featured.index + 1)}><Next /></button>
            <button
              className="featured-pause"
              aria-label={t(
                featured.paused ? 'Reprendre le défilement' : 'Mettre le défilement en pause',
              )}
              onClick={() => featured.setPaused(!featured.paused)}
            >
              <svg className="featured-clock" viewBox="0 0 40 40" aria-hidden="true">
                <circle className="clock-track" cx="20" cy="20" r="17" />
                <circle ref={featured.clockRef} className="clock-time" cx="20" cy="20" r="17" pathLength="1" />
              </svg>
              {featured.paused ? <Play size={15} /> : <Pause size={15} />}
            </button>
          </div>
        )}
      </section>
      {home.rows.filter(row=>row.id==='resume'?state.settings.showContinue:!row.hidden).map(row=>{
        const title=row.title||row.label
        if(row.id==='lumio')return lumioProviders.map(({addon,scope})=>{
          return <Lumio key={scope+allowLumio} scope={scope} addon={addon}
            title={lumioProviders.length>1 ? title+' · '+addon.manifest.name : title}
            active={page==='home'&&unlocked} allowPrivate={allowLumio}
            browse={(folder,session)=>openCollection(scope,folder,session)} />
        })
        if(row.id==='resume')return state.settings.showContinue && continuing.length>0 && (
          <section key={row.id} className="shelf">
            <div className="section-head">
              <h2>{title}</h2>
              <button onClick={() => navigate('continue')}>{t('Tout voir')}</button>
            </div>
            <div className="continue-grid">
              {continuing
                .slice(0, 10)
                .map((p) => (
                  <ContinueCard tv={tv}
                    key={p.type + p.videoId}
                    item={p} onDetails={() => details(p.meta ?? p)}
                    onPlay={() => chooseSources(p.meta ?? p, p.videoId)}
                  />
                ))}
            </div>
          </section>
        )
        if(row.id==='discover')return (
      <section key={row.id} className="shelf">
        <div className="section-head">
          <h2>{title}</h2>
          <button onClick={() => navigate('explore')}>{t('Tout voir')}</button>
        </div>
        {(addonsLoading || busy) && !catalogue.length ? (
          <div className="skeleton-grid" aria-label={t('Chargement du catalogue')}>
            {[1, 2, 3].map((i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        ) : catalogue.length ? (
          <div className="poster-rail">{discoverCards.filter(m => !hero || collectionKey(m) !== collectionKey(hero)).slice(0, 12).map(poster)}</div>
        ) : (
          <Empty
            title={t('Votre cinéma commence ici')}
            action={
              <button className="secondary" onClick={() => navigate('addons')}>
                <Plus /> {t('Ajouter un addon')}
              </button>
            }
          >
            {t('Installez vos catalogues et sources favoris.')}
          </Empty>
        )}
      </section>
      )
      if(row.source){
        const {catalog:c,addon,anime}=row.source
        return <CatalogShelf key={row.id} title={title} items={home.results.get(row.id)}
          poster={poster} retry={home.retry} more={()=>{
            setQuery('');setGenre('');setKind(anime?'anime':c.type);setCatalogChoice(addon.url+'|'+c.type+'|'+c.id)
            navigate('explore')
          }}/>
      }
      const category=row.id
      if(category!=='plugins')return (
        <Recommendations heading={title} scope={playbackScope}
          key={(token ? email : 'local') + ':' + state.activeProfileId + category}
          category={category}
          animePool={category==='anime'?animePool:undefined}
          movies={category==='movie'&&!pluginCatalogs.length?catalogue:undefined}
          moviesLoading={category==='movie' && (busy || addonsLoading)}
          ratings={state.settings.ratings}
          addons={catalogAddons}
          library={state.library}
          progress={state.progress}
          dismissed={dismissed} opinions={state.settings.opinions}
          onDismiss={(m,key) =>
            setState((s) => ({
              ...s,
              settings: {
                ...s.settings,
                dismissedRecommendations: [
                  ...new Set([...(s.settings.dismissedRecommendations ?? []), key??(m.type + ':' + m.id)]),
                ].slice(-2000),
              },
            }))
          }
          onRestore={m => setState(s => ({
            ...s,
            settings: {
              ...s.settings,
              dismissedRecommendations: s.settings.dismissedRecommendations?.filter(key => key !== m.type + ':' + m.id),
            },
          }))}
          renderItem={posterWithActions}
          onExplore={() => {
            navigate('explore')
            setKind(category)
          }}
        />
      )
      return plugins.some((p) => p.pages?.length) && (
        <section key={row.id} className="shelf">
          <h2>{title}</h2>
          {plugins.flatMap((p) =>
            (p.pages ?? []).map((page) => (
              <button
                key={p.id + page.id}
                className="row"
                onClick={() => setPluginPage({ plugin: p, id: page.id })}
              >
                {page.title}
                <ChevronRight />
              </button>
            )),
          )}
        </section>
      )
      })}
    </main>
  )
  const seasonal = animeFilter && (catalogChoice === 'seasonal' ||
    (kind === 'anime' && catalogChoice === 'all' && !genre && !addonsLoading &&
      !catalogTargets(catalogAddons, 'anime', 'all', searchQuery, true).length))
  const searching = !seasonal && (!!searchQuery ||
    Object.values(discoveryFilters).some(value => value !== undefined && value !== ''))
  const explorePage = (
    <main
      key={state.activeProfileId + ':explore'}
      hidden={!!selected || !!pluginPage || !(tab === 'explore' || tab === 'anime')}
    >
      {heading(tab === 'anime' ? t('Animes') : t('Explorer'))}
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
            collections={state.collections ?? []}
            onSelect={setQuery}
            onOpen={details}
            onCollection={(id) => {
              setCollectionId(id)
              navigate('library')
            }}
          />
        </div>
        <RandomPick key={JSON.stringify([email,kind,genre,catalogChoice,discoveryFilters])}
          accountId={token ? email : 'local'} slot={drawSlot} onOpen={details} onConfigure={() => navigate('integrations')}
          filters={{...discoveryFilters, type: animeFilter ? 'anime' : kind === 'all' ? undefined : kind,
            genre: catalogChoice === 'seasonal' ? undefined : genre || undefined}} />
        <button className="icon glass search-filter-toggle" aria-label={t('Filtres avancés')} title={t('Filtres avancés')} aria-expanded={advancedSearchOpen} aria-controls="advanced-search-filters" onClick={() => setAdvancedSearchOpen(open => !open)}>
          <SlidersHorizontal size={21} />
        </button>
        </div>
        <div className="browse-tools">
          <div className="chips type-chips" role="group" aria-label={t('Type')}>
            {[['all', t('Tous')], ['movie', t('Films')], ['series', t('Séries')], ['anime', t('Animes')]].map(([id, label]) =>
              <button key={id} className={(animeFilter ? 'anime' : kind) === id ? 'selected' : ''} aria-pressed={(animeFilter ? 'anime' : kind) === id}
                onClick={() => { setKind(id); setTab('explore'); setCatalogChoice('all'); setGenre('') }}>{label}</button>)}
          </div>
          <div className="explorer-filters">
          <Choice
            floating hideLabel searchable
            label={t('Catalogue')}
            value={seasonal ? 'seasonal' : catalogChoice}
            options={[
              ['all', t('Catalogue')],
              ...(animeFilter ? [['seasonal', t('Par saison')] as [string, string]] : []),
              ...Array.from(
                new Map(
                  catalogTargets(
                    catalogAddons,
                    kind,
                    'all',
                    searchQuery,
                    animeFilter,
                    genre,
                    true,
                  ).filter(({catalog}) => searchQuery || !catalog.extra?.some(e => e.name === 'search' && e.isRequired))
                  .map(({ addon, catalog: c }) => [
                    addon.url + '|' + c.type + '|' + c.id,
                    [
                      addon.url + '|' + c.type + '|' + c.id,
                      addon.manifest.name + ' · ' + (c.name ?? c.id),
                    ] as [string, string],
                  ]),
                ).values(),
              ),
            ]}
            onChange={(v) => {
              setCatalogChoice(v)
              setGenre(v === 'seasonal' ? currentSeason() : '')
            }}
          />
          <Choice
            floating hideLabel searchable
            label={t('Genre')}
            value={seasonal ? genre || currentSeason() : genre}
            options={
              seasonal
                ? seasonOptions()
                : [
                    ['', t('Genre')],
                    ...Array.from(
                      new Set(
                        catalogTargets(
                          catalogAddons,
                          kind,
                          catalogChoice,
                          searchQuery,
                          animeFilter,
                          '',
                          true,
                        ).flatMap(
                          ({ catalog: c, genre: facet }) =>
                            facet ? [facet] : c.extra?.find((e) => e.name === 'genre')?.options ?? [],
                        ),
                      ),
                    )
                      .filter((g) => catalogChoice !== 'all' || !/^\d{4}$/.test(g))
                      .sort((a, b) => genreLabel(a).localeCompare(genreLabel(b)))
                      .map((g) => [g, genreLabel(g)] as [string, string]),
                  ]
            }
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
            onChange={(key) =>
              setState((s) => ({
                ...s,
                settings: {
                  ...s.settings,
                  explorerSort: { ...sort, key: key as typeof sort.key },
                },
              }))
            }
          />
          <button
            className="sort-direction"
            aria-label={t(sort.direction === 'asc' ? 'Croissant' : 'Décroissant')}
            title={t(sort.direction === 'asc' ? 'Croissant' : 'Décroissant')}
            onClick={() =>
              setState((s) => ({
                ...s,
                settings: {
                  ...s.settings,
                  explorerSort: {
                    ...sort,
                    direction: sort.direction === 'asc' ? 'desc' : 'asc',
                  },
                },
              }))
            }
          >
            {sort.direction === 'asc' ? <ArrowUp /> : <ArrowDown />}
            <span>{t(sort.direction === 'asc' ? 'Croissant' : 'Décroissant')}</span>
          </button>
        </div>
        </div>
        <AdvancedFilters open={advancedSearchOpen} value={discoveryFilters} onChange={setDiscoveryFilters} />
        <div className="draw-slot" ref={setDrawSlot} />
        <Suspense fallback={searching ? <div className="muted" role="status">{t('Chargement…')}</div> : null}>
          {searching && <SearchPanel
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
        </Suspense>
        {seasonal ? (
          <SeasonalAnime
            key={genre + searchQuery}
            season={genre || currentSeason()}
            filterItem={(m) => matchesDiscovery(m, discoveryFilters)}
            query={searchQuery}
            renderItem={poster}
            sort={sort}
          />
        ) : !searching && (
          <CatalogFeed
            key={JSON.stringify([playbackScope, language, animeFilter, kind, catalogChoice, genre, searchQuery, catalogAddons])}
            targets={explorerTargets(
              catalogAddons,
              kind,
              catalogChoice,
              searchQuery,
              animeFilter,
              genre,
            )}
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
                      onClick={() => {
                        setAddonInput('https://anime-kitsu.strem.fun/manifest.json')
                        setAddOpen(true)
                        setCandidate(null)
                      }}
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
    </main>
  )
  return (
    <QueueContext.Provider value={!guest&&!family.limit&&family.loaded&&!(isAndroid()&&state.settings.player==='external')?items=>{
      movieQueue.current={scope:playbackScope,items}
      void chooseSources(items[0],items[0].id,undefined,false,undefined,undefined,false,true)
    }:null}>
    <DetailPreloadProvider enabled={canPreloadDetails} preload={preloadDetail} unqueue={unqueueDetail}>
    <div
      className={
        'app cinema posters-' +
        (pluginLayout.density ?? state.settings.posterSize) +
        ((pluginLayout.labels ?? state.settings.showPosterLabels) ? '' : ' hide-poster-labels')
      }
      data-library-mode={tv || isAndroid() || pluginLayout.columns || state.settings.contentColumns !== 3 || !state.settings.showPosterLabels || state.settings.posterSize === 'compact' ? 'grid' : 'rows'}
      style={
        {
          // Keep the synced profile and plugin preferences intact for other devices.
          '--content-columns': tv ? 6 : isAndroid() ? undefined : pluginLayout.columns ?? state.settings.contentColumns,
        } as React.CSSProperties
      }
    >
      {!ready && (
        <div className="boot-screen" role="status">
          <Brand />
          {restoreError ? <>
            <p role="alert">{t('Impossible de restaurer les données locales.')}</p>
            <button className="secondary" onClick={() => setRestoreAttempt(attempt => attempt + 1)}>{t('Réessayer')}</button>
          </> : <span className="boot-spinner" />}
        </div>
      )}
      {profileAvailable&&family.loaded&&!family.limit&&!guest&&<LiveReminders key={playbackScope} scope={playbackScope} notify={notify}/>}
      <div className="app-notices">
        {!online && <div className="offline" role="status">
          <WifiOff size={19} /><span>{t('Hors connexion · votre liste reste disponible')}</span>
        </div>}
        {error ? (
          <div className="notice" role="alert">
            <DetailsIcon size={20} /><span>{error}</span>
            <button className="icon" aria-label={t('Fermer le message')} onClick={() => setError('')}>
              <X size={18} />
            </button>
          </div>
        ) : online && (providers.unavailable.length > 0 || catalogueUnavailable) && (
          <div className="notice provider-notice" role="status">
            <Puzzle size={20} />
            {providers.unavailable.length ? <span>
              <strong>{t('Indisponible')}</strong>
              {providers.unavailable.map(url => new URL(url).hostname).join(', ')}
            </span> : <span>{t('Le catalogue est indisponible. Réessayez dans un instant.')}</span>}
            <button className="icon" aria-label={t('Réessayer')} onClick={providers.retry}><RefreshCw size={18} /></button>
            <button className="icon" aria-label={t('Fermer le message')} onClick={() => {
              providers.dismiss()
              setCatalogueUnavailable(false)
            }}><X size={18} /></button>
          </div>
        )}
      </div>
      <div
        data-page={page}
        ref={pageRef}
        onClickCapture={event => {
          const origin = (event.target as Element).closest<HTMLElement>('.lumio-tile, .lumio-page .poster')
          if (!tv && origin && event.currentTarget.contains(origin)) lumioFocus.current.set(screenKey, origin)
          posterOrigin.current = event.detail ? (event.target as Element).closest('.poster')?.querySelector('.media-image')?.getBoundingClientRect() ?? null : null
        }}
        inert={!ready || onboarding || profileGate || profileLocked}
        className="page-slide"
      >
        {visitedPages.current.has(state.activeProfileId + ':home') && homePage}
        {visitedPages.current.has(state.activeProfileId + ':explore') && explorePage}
        {lumio?.path.map((folder, index) => (
          <main className="lumio-page" key={lumio.scope + ':' + index}
            hidden={!!selected || index !== lumio.path.length - 1}>
            {heading(folder.label, true)}
            <section className="page-content">
              <Lumio folder={folder} session={lumio.session}
                open={next => openCollection(lumio.scope, next, lumio.session)}
                poster={poster} details={m => void details(m)} />
            </section>
          </main>
        ))}
        {selected ? (
          <main key={screenKey} className="detail feature-detail" data-tablet={tabletDetails || undefined} data-format={selected.videos?.length?'series':'movie'} data-section={detailSection}>
            <div className="detail-art">
              <MediaImage key={screenKey} src={selected.background ?? selected.poster} fallback={selected.poster} eager retain />
              {!isDesktop() && <div className="detail-toolbar">
                <button className="icon glass back-button" aria-label={t('Retour')} title={t('Retour')} onClick={goBack}>
                  <ArrowLeft />
                </button>
                {!wideDetails && trailerUrl(selected) && <button className="icon detail-trailer" title={t('Regarder la bande-annonce')} aria-label={t('Regarder la bande-annonce')}
                  onClick={()=>showTrailer(selected)}><TrailerIcon aria-hidden="true" size={21}/><span>{t('Bande-annonce')}</span></button>}
                {!selected.videos?.length && <button className="icon glass detail-download" aria-label={t('Télécharger')} onClick={() => chooseSources(selected, undefined, undefined, true)}><Download /></button>}
                {!wideDetails && <button className="icon glass detail-more" aria-label={t('Options')} onClick={() => setDetailActions(true)}><Ellipsis /></button>}
              </div>}
            </div>
            <section className="detail-copy">
              <CopyTitle key={selected.type+selected.id}
                title={selected.name}
                onCopied={() => notify(t('Titre copié'))}
                onError={fail}
              />

              <div className="detail-line">
                <span className="detail-basic">{[selected.releaseInfo, seasonLabel(selected), !selected.videos?.length && selected.runtime].filter(Boolean).join(' · ')}</span>
              {!!selected.genres?.length && (
                <div className="chips detail-genres">
                  {distinctGenres(selected.genres).map((g) => (
                    <button
                      key={g}
                      onClick={() => {
                        const type = isAnime(selected) ? 'anime' : selected.type
                        navigate('explore')
                        setKind(type)
                        setQuery('')
                        setGenre(g)
                      }}
                    >
                      {genreLabel(g)}
                    </button>
                  ))}
                </div>
              )}

                {community.badge}
                {!community.badge && selected.imdbRating && <span className="imdb-rating" title={'IMDb · '+selected.imdbRating+'/10'}>
                  <RatingStar size={16} aria-hidden="true" fill="currentColor"/>{selected.imdbRating}
                </span>}
              </div>
              {detailLoading ? (
                <div
                  className="detail-skeleton"
                  role="status"
                  aria-label={t('Chargement de la fiche')}
                >
                  <span className="skeleton skeleton-title" />
                  <span className="skeleton skeleton-title" />
                  <span className="skeleton skeleton-caption" />
                </div>
              ) : (
                (detailSection==='main' || isDesktop()) && selected.description && (
                  <Description key={'description:' + selected.id} text={selected.description} limit={155} />
                )
              )}

              <div className="detail-actions">
                <button className="primary detail-play" onClick={() => chooseSources(selected)}>
                  <Play />
                  <span>{detailsProgress?.position && !isWatched(detailsProgress) ? t('Reprendre') : t('Regarder')}
                    {episodeCode(currentEpisode) && ' · ' + episodeCode(currentEpisode)}
                  </span>
                </button>
                {detailsId && handoff.receiver && <button className="secondary detail-tv" disabled={sendingToTv}
                  aria-label={sendingToTv?t('Envoi vers la TV…'):t('Reprendre sur TV')} title={t('Reprendre sur TV')}
                  onClick={()=>sendTitleToTv(selected,detailsId)}><TvMinimalPlay/>
                  <span>{sendingToTv?t('Envoi vers la TV…'):t('Reprendre sur TV')}</span></button>}
                {detailsId && <button className="icon detail-group" aria-label="Watch Party" title="Watch Party" onClick={()=>setInvitation({seed:{meta:selected,videoId:detailsId,
                  position:resumePosition(state.progress, selected.type, detailsId)}})}><UsersRound/><span>{t('En groupe')}</span></button>}
                <button className="secondary detail-save" aria-label={saved(selected) ? t('Retirer de ma liste') : t('Ajouter à ma liste')}
                  title={t(saved(selected) ? 'Retirer de ma liste' : 'Ajouter à ma liste')}
                  aria-pressed={saved(selected)} onClick={e => bookmark(selected,e.currentTarget)}>
                  {saved(selected) ? <BookmarkCheck /> : <BookmarkPlus />}
                  <span>{t(saved(selected) ? 'Dans ma liste' : 'Ma liste')}</span>
                  {saved(selected) && <span className="compact-label">{t('Ma liste')}</span>}
                </button>
                {wideDetails&&<>
                <button className="icon glass detail-more" aria-label={t('Options')} onClick={() => setDetailActions(true)}><Ellipsis /></button>
                {trailerUrl(selected) && <button className="icon detail-trailer" title={t('Regarder la bande-annonce')} aria-label={t('Regarder la bande-annonce')}
                  onClick={()=>showTrailer(selected)}>
                  <span className="trailer-disc"><TrailerPlay aria-hidden="true" fill="currentColor" strokeWidth={0}/></span>
                  <span>{t('Bande-annonce')}</span>
                </button>}
                </>}
                <Remaining item={detailsProgress} />
              </div>
              <div className="detail-sections" data-section={detailSection}>
                <nav aria-label={selected.name}>
                  {([['main',selected.videos?.length?t('Épisodes'):t('Aperçu')],['about',selected.videos?.length?t('À propos'):t('Distribution')],['reviews',t('Avis')],['similar',t('Similaires')]] as const).map(([key,label])=>
                    <button key={key} className={'section-'+key} aria-pressed={detailSection===key}
                      onClick={()=>setDetailSection(key)}>{label}</button>)}
                </nav>
                {wideDetails && (detailSection==='main'?watchControls:<NextAir meta={selected}/>)}

              </div>
            </section>
              {!detailLoading &&
                selected.metadataStatus &&
                !usableDetail(selected) && (
                  <div className="metadata-status" role="status">
                    <p>
                      {t(
                        selected.type === 'series' || selected.type === 'anime'
                          ? 'Aucun épisode disponible pour ce contenu.'
                          : 'La fiche détaillée est indisponible pour le moment.',
                      )}
                    </p>
                    <button className="secondary" onClick={() => void details(selected, true)}>
                      {t('Réessayer')}
                    </button>
                  </div>
                )}

            {detailActions && <Dialog className="detail-options" title={selected.name} onClose={() => setDetailActions(false)}>
              <ContentLogo src={selected.logo} title={selected.name} />
              <DuoButton key={'DuoButton:'+playbackScope} family={family} state={state} m={selected} unlock={profilePins.unlock} play={(partner,id)=>{setDetailActions(false);void chooseSources(selected,id,undefined,false,undefined,partner)}}/>
              <TasteButtons meta={selected} settings={state.settings} change={settings=>setState(s=>({...s,settings}))}/>
              {!wideDetails && watchControls}
              {trailerUrl(selected) && <button className="detail-action" onClick={() => {
                setDetailActions(false)
                showTrailer(selected)
              }}><span><Clapperboard /></span>{t('Regarder la bande-annonce')}<ChevronRight /></button>}
              <button className="detail-action" onClick={() => {
                setDetailActions(false)
                void chooseSources(selected, undefined, undefined, true)
              }}><span><Layers3 /></span>{t('Choisir une source')}<ChevronRight /></button>
              {detailsId && <button className="detail-action" onClick={() => {
                setDetailActions(false)
                setInvitation({seed:{meta:selected, videoId:detailsId,
                  position:resumePosition(state.progress, selected.type, detailsId)}})
              }}><span><UsersRound /></span>Watch Party<ChevronRight /></button>}
              {detailsId && <button className="detail-action" onClick={() => {
                setDetailActions(false)
                showCircles({meta:selected, videoId:detailsId, position:0})
              }}><span><MessagesSquare /></span>{t('Salons entre amis')}<ChevronRight /></button>}
              <button className="detail-action" disabled={refreshingDetail} onClick={() => {
                setDetailActions(false)
                void details(selected, true)
              }}><span><RefreshCw /></span>{t('Actualiser les informations')}<ChevronRight /></button>
              {saved(selected) && <button className="detail-action" onClick={() => {
                setDetailActions(false)
                setQuickAdd({ meta: selected, open: true })
              }}><span><FolderPlus /></span>{t('Ajouter à une collection')}<ChevronRight /></button>}
              {!selected.videos?.length && (
                <button
                  className="watched-toggle secondary"
                  aria-pressed={isWatched(findProgress(state.progress, selected.type, selected.id))}
                  onClick={() => toggleWatched(selected, selected.id)}
                >
                  <Check size={18} />
                  {isWatched(findProgress(state.progress, selected.type, selected.id))
                    ? t('Vu · Marquer non vu')
                    : t('Marquer comme vu')}
                </button>
              )}


            </Dialog>}
            <section className="detail-body" data-section={detailSection}>
              {selected.videos?.length ? <div hidden={detailSection!=='main'}>
              {selected.videos?.length ? (
                <Episodes
                  key={'episodes:' + selected.id}
                  meta={selected}
                  guides={isAnime(selected)||selected.videos.some(v=>v.filler!=null)?guides:undefined}
                  online={online&&!family.limit}
                  currentId={detailsId ?? undefined}
                  spoilers={!hideSpoilers}
                  progress={state.progress}
                  random={id=>chooseSources(forShuffle(selected),id)}
                  score={id=>state.settings.ratings?.find(r=>r.id===ratingKey(selected,id))?.score}
                  onRate={(id,n)=>setState(s=>rate(s,selected,n,id))}
                  onToggleWatched={(id) => toggleWatched(selected, id)}
                  onPlay={(id) => chooseSources(selected, id)}
                />
              ) : null}
              </div> : null}
              {(detailSection==='about'||(detailSection==='main'&&!selected.videos?.length))&&
               <aside className="detail-about">
                {!!selected.description&&detailSection==='about'&&<div className="feature-synopsis"><h2>{t('Synopsis')}</h2>
                  <Description key={'description:'+selected.id} text={selected.description}/></div>}
                <div className="film-facts">
                {detailSection==='about'&&!!selected.cast?.length&&<h2>{t('Distribution')}</h2>}
              {selected.cast?.length || selected.director?.length || selected.country || selected.originalLanguage ? (
                <dl className="content-credits">
                  {!!selected.director?.length && (
                    <div>
                      <dt>{t('Réalisation')}</dt>
                      <dd><People key={playbackScope+selected.id} role="director" names={selected.director} account={token?email:'local'} current={selected} known={[...catalogue,...libraryMetas]} open={m=>void details(m)}/></dd>
                    </div>
                  )}
                  {selected.country && <div><dt>{t('Pays')}</dt><dd>{Array.isArray(selected.country) ? selected.country.join(', ') : selected.country}</dd></div>}
                  {selected.originalLanguage && <div><dt>{t('Langue')}</dt><dd>{selected.originalLanguage}</dd></div>}
                  {!!selected.cast?.length && (
                    <div>
                      <dt>{t('Distribution')}</dt>
                      <dd><People key={playbackScope+selected.id} role="cast" names={selected.cast} account={token?email:'local'} current={selected} known={[...catalogue,...libraryMetas]} open={m=>void details(m)}/></dd>
                    </div>
                  )}
                </dl>
              ) : null}

                </div>
                {!detailLoading&&(!selected.metadataStatus||usableDetail(selected))&&!selected.description&&!selected.cast?.length&&!selected.director?.length&&!selected.country&&!selected.originalLanguage&&
                  <p className="muted">{t('La fiche détaillée est indisponible pour le moment.')}</p>}
              </aside>}
              {detailSection==='reviews'&&<Reviews key={playbackScope+collectionKey(selected)} meta={selected} token={token}
                totals={community.totals} onCount={community.updateCount} login={()=>requestLogin()}/>}
              {(detailSection==='similar'||(detailSection==='main'&&!selected.videos?.length))&&<>
                <RelatedTitles key={collectionKey(selected)} meta={selected} addons={catalogAddons} movies={catalogue} poster={poster} />
              </>}
            </section>
          </main>
        ) : pluginPage ? (
          <main>
            {heading(
              pluginPage.plugin.pages?.find((p) => p.id === pluginPage.id)?.title ?? t('Plugin'),
              true,
            )}
            <section className="page-content">
              {pluginPage.plugin.pages
                ?.find((p) => p.id === pluginPage.id)
                ?.blocks.map((block, i) =>
                  block.kind === 'text' ? (
                    <p key={i}>{block.text}</p>
                  ) : block.kind === 'link' ? (
                    <button key={i} className="row" onClick={() => openLink(block.url).catch(fail)}>
                      {block.label}
                      <ExternalLink />
                    </button>
                  ) : (
                    <PluginCatalog key={i} block={block} onSelect={details} />
                  ),
                )}
            </section>
          </main>
        ) : ['home', 'explore', 'anime'].includes(tab) ? null : tab === 'continue' ? (
          <>
            {heading(t('Reprendre'))}
            <section className="page-content" aria-label={t('Reprendre')}>
              {continuing.length ? (
                <div className="continue-grid continue-all">
                  {continuing.map(p => (
                    <ContinueCard key={p.type + ':' + p.videoId} item={p} onDetails={() => details(p.meta ?? p)} onPlay={() => chooseSources(p.meta ?? p, p.videoId)} />
                  ))}
                </div>
              ) : <Empty title={t('Aucun contenu en cours')}>{t('Aucun résultat')}</Empty>}
            </section>
          </>
        ) : tab==='direct' && family.loaded && !family.limit && !guest ? (
          <main className="live-main">
           <LiveTv header={more=>heading(t('Direct'),true,false,more)} key={playbackScope} scope={playbackScope} settings={state.settings}/>
          </main>
        ) : tab === 'calendar' ? (
          <main>
            {heading(t('Sorties'))}
            <section className="page-content">
              <ReleaseCalendar releases={releases} onSelect={details} />
            </section>
          </main>
        ) : tab === 'notifications' ? (
          <main className="preferences-page panel-notifications">
            {heading(t('Notifications'))}
            <section className="page-content settings-content notification-center">
              {settingsDirectory}
              <EveningInvitations items={evenings} open={initialId=>setCircles({initialId})} />
              <NotificationCenter
                hasEvenings={evenings.length > 0}
                releases={releases}
                settings={state.settings}
                onSettings={(settings) => setState((s) => ({ ...s, settings }))}
                onSelect={details}
              />
            </section>
          </main>
        ) : tab === 'library' ? (
          <main>
            {heading(t('Ma liste'), false, true)}
            <section className="page-content">
              {expired && reconnectNotice}
              {token && accountSync.error && (
                <p className="muted" role="status">
                  {t('Synchronisation indisponible. Nouvel essai automatique.')}
                </p>
              )}
              {importSync.pending && (
                <p role="status" className="muted">
                  {t(
                    importSync.syncing
                      ? 'Synchronisation de l’import…'
                      : 'Import enregistré. En attente de synchronisation.',
                  )}
                </p>
              )}
              {selectingLibrary && <div className="library-selection-actions">
                  <>
                    <span>
                      {selectedLibrary.length} {t('sélectionnés')}
                    </span>
                    <button
                      onClick={() => {
                        setSelectingLibrary(false)
                        setSelectedLibrary([])
                      }}
                    >
                      {t('Annuler')}
                    </button>
                    {collectionId && (
                      <button
                        disabled={!selectedLibrary.length}
                        onClick={() => {
                          setState((s) => ({
                            ...s,
                            collections: (s.collections ?? []).map((c) =>
                              c.id === collectionId
                                ? {
                                    ...c,
                                    items: c.items.filter((key) => !selectedLibrary.includes(key)),
                                    excluded: c.rules ? [...new Set([...(c.excluded ?? []), ...selectedLibrary])].slice(0, 2000) : c.excluded,
                                  }
                                : c,
                            ),
                          }))
                          setSelectedLibrary([])
                          setSelectingLibrary(false)
                        }}
                      >
                        {t('Retirer de la collection')}
                      </button>
                    )}
                    <button
                      className="primary"
                      disabled={!selectedLibrary.length}
                      onClick={() => setCollectionPicker(true)}
                    >
                      {t('Ajouter à une collection')}
                    </button>
                  </>
              </div>}
              {collectionPicker && (
                <AddToCollection
                  state={state}
                  setState={setState}
                  items={selectedLibrary.filter((key) =>
                    state.library.some((m) => collectionKey(m) === key),
                  )}
                  onClose={() => {
                    setCollectionPicker(false)
                    setSelectingLibrary(false)
                    setSelectedLibrary([])
                  }}
                />
              )}
              {!selectingLibrary&&<Universes key={'universes:'+playbackScope} state={state} plugins={plugins}
                follow={id=>setState(s=>{
                  const ids=s.settings.followedUniverses??[]
                  const followedUniverses=ids.includes(id)?ids.filter(k=>k!==id):[id,...ids].slice(0,200)
                  return {...s,settings:{...s.settings,followedUniverses}}
                })} pool={[...catalogue,...libraryMetas]} open={m=>void details(m)} play={m=>void chooseSources(m)}/>}
              <Collections
                onRemove={async value=>{
                  await archive(playbackScope,{kind:'collection',value})
                  return playbackScope===previousPlaybackScope.current
                }}
                key={playbackScope}
                state={state}
                setState={setState}
                selected={collectionId}
                scope={playbackScope}
                metas={libraryMetas}
                addons={catalogAddons}
                onNotify={notify}
                onSelect={(id) => {
                  setCollectionId(id)
                  const c = state.collections?.find((c) => c.id === id)
                  setLibrarySort(c?.sortRules?.[0]?.key ?? c?.sort ?? 'manual')
                  setLibraryDescending(c?.sortRules?.[0] ? c.sortRules[0].direction === 'desc' : c?.descending ?? false)
                  setLibraryStatus(c?.statusFilter ?? 'all')
                }}
              />
              <div className="section-head library-subhead"><h2>{t('Mes titres')}</h2>
                {!selectingLibrary&&<QueueButton items={visibleLibrary}/>}
                <LibraryBin key={'LibraryBin:'+playbackScope} scope={playbackScope} state={state} change={setState}/>
                <button className="icon" aria-label={t('Filtres')} aria-expanded={libraryTools} onClick={() => setLibraryTools(open => !open)}><SlidersHorizontal /></button>
              </div>
              <div className="library-tools" data-expanded={libraryTools}>
              <div className="library-filters explorer-filters">
                <Choice
                  floating hideLabel searchable
                  label={t('État')}
                  value={libraryStatus}
                  options={['all', 'planned', 'watching', 'completed'].map((s) => [
                    s,
                    s === 'all'
                      ? t('Tous')
                      : statusLabel(s as 'planned' | 'watching' | 'completed'),
                  ])}
                  onChange={(v) => {
                    setLibraryStatus(v)
                    setState((s) => ({
                      ...s,
                      collections: s.collections?.map((c) =>
                        c.id === collectionId
                          ? {
                              ...c,
                              statusFilter: v as 'all' | 'planned' | 'watching' | 'completed',
                            }
                          : c,
                      ),
                    }))
                  }}
                />
                <Choice
                  floating hideLabel searchable
                  label={t('Trier par')}
                  value={librarySort}
                  options={[
                    ['manual', t(activeCollection ? 'Ordre de la collection' : 'Récemment ajouté')],
                    ['recent', t('Récemment regardé')],
                    ['rating', t('Note')],
                    ['year', t('Sortie')],
                    ['name', t('Nom')],
                    ['status', t('État')],
                    ['runtime', t('Durée')],
                  ]}
                  onChange={(v) => {
                    setLibrarySort(v)
                    setState((s) => ({
                      ...s,
                      collections: s.collections?.map((c) =>
                        c.id === collectionId
                          ? { ...c, sort: v as import('./types').CollectionSortKey, sortRules: [{ key: v as import('./types').CollectionSortKey, direction: libraryDescending ? 'desc' : 'asc' }, ...(c.sortRules?.slice(1).filter(r => r.key !== v) ?? [])] }
                          : c,
                      ),
                    }))
                  }}
                />
                <button
                  className="sort-direction"
                  aria-label={t(libraryDescending ? 'Ordre décroissant' : 'Ordre croissant')}
                  onClick={() => {
                    setLibraryDescending(!libraryDescending)
                    setState((s) => ({
                      ...s,
                      collections: s.collections?.map((c) =>
                        c.id === collectionId ? { ...c, descending: !libraryDescending, sortRules: [{ key: librarySort as import('./types').CollectionSortKey, direction: libraryDescending ? 'asc' : 'desc' }, ...(c.sortRules?.slice(1) ?? [])] } : c,
                      ),
                    }))
                  }}
                >
                  {libraryDescending ? <ArrowDown /> : <ArrowUp />}
                  <span>{t(libraryDescending ? 'Décroissant' : 'Croissant')}</span>
                </button>
              </div>
              <div className="chips" role="group" aria-label={t('Filtrer ma liste')}>
                {[
                  ['all', t('Tous')],
                  ['movie', t('Films')],
                  ['series', t('Séries')],
                  ['anime', t('Animes')],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    aria-pressed={libraryFilter === id}
                    className={libraryFilter === id ? 'selected' : ''}
                    onClick={() => setLibraryFilter(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <Toggle
                unlined
                label={t('Masquer les contenus vus')}
                checked={state.settings.hideWatched}
                onChange={(hideWatched) =>
                  setState((s) => ({ ...s, settings: { ...s.settings, hideWatched } }))
                }
              />
              </div>
              {visibleLibrary.length ? (
                <ProgressiveList
                  key={state.activeProfileId + libraryFilter + collectionId}
                  items={visibleLibrary}
                  renderItem={(m) => {
                    const enrichedMeta =
                      libraryMetas.find((x) => x.id === m.id && x.type === m.type) ??
                      continuing.find((p) => p.id === m.id && p.type === m.type)?.meta ??
                      m
                    const left = remainingEpisodesCount(enrichedMeta, state.progress)
                    return (
                      <SelectablePoster
                        key={collectionKey(m)}
                        label={m.name}
                        meta={m}
                        selected={selectedLibrary.includes(collectionKey(m))}
                        selecting={selectingLibrary}
                        onSelect={() => selectLibraryItem(m)}
                        onOpen={() => details(m)}
                      >
                        <MediaImage src={m.poster || enrichedMeta.poster} poster
                          fallback={enrichedMeta.poster !== m.poster ? enrichedMeta.poster : undefined}
                          bannerPoster={enrichedMeta.background || m.background} />
                        {left > 0 && (
                          <span
                            className="episodes-remaining"
                            aria-label={t(
                              left === 1 ? '{n} épisode restant' : '{n} épisodes restants',
                              { n: left },
                            )}
                          >
                            {t('{n} ép.', { n: left })}
                          </span>
                        )}
                        {isWatched(findProgress(state.progress, m.type, m.id)) && (
                          <span className="watched-badge">
                            <Check size={14} /> {t('Vu')}
                          </span>
                        )}
                        <strong>{m.name}</strong>
                        <Remaining item={continuing.find(p => p.type === m.type && p.id === m.id)} />
                        <small>
                          {isAnime(m) ? t('Animes') : m.type === 'series' ? t('Série') : t('Film')}
                        </small>
                      </SelectablePoster>
                    )
                  }}
                  className="poster-grid"
                />
              ) : (
                <Empty title={t(activeCollection ? 'Aucun titre ne correspond pour le moment.' : 'Gardez une place pour vos envies')}>
                  {!activeCollection && t('Touchez le marque-page d’un film ou d’une série pour le retrouver ici.')}
                </Empty>
              )}
            </section>
          </main>
        ) : tab === 'addons' ? (
          <main className="preferences-page panel-addons">
            <div className="management-heading">
              {heading(t('Addons'))}
              <div className="management-action">
                <button className="secondary" disabled={addonHealth.busy || !state.addons.some(a => a.enabled)} onClick={addonHealth.refresh}><RefreshCw size={16} />{t('Vérifier les addons')}</button>
                <button
                  className="primary"
                  onClick={() => {
                    setAddOpen(true)
                    setCandidate(null)
                  }}
                >
                  <Plus /> {t('Ajouter un addon')}
                </button>
              </div>
            </div>
            <section className="page-content settings-content addon-content">
              {settingsDirectory}
              <AddonRoster key={playbackScope} items={state.addons} manifests={addons} health={addonHealth.health}
                loading={addonsLoading} move={moveAddon} copy={copyManifest}
                configure={url=>openLink(url.replace(/\/manifest\.json(?=\?|$)/,'/configure')).catch(fail)}
                toggle={url=>setState(s=>({...s,addons:s.addons.map(x=>x.url===url?{...x,enabled:!x.enabled}:x)}))}
                remove={url=>setState(s=>({...s,addons:s.addons.filter(x=>x.url!==url)}))}/>
            </section>
          </main>
        ) : tab === 'plugins' ? (
          <main className="preferences-page panel-plugins">
            <div className="management-heading">
              {heading(t('Plugins'))}
              <div className="management-action">
                <label className="secondary file-picker">
                  <FileUp/> {t('Importer un fichier')}
                  <input
                    type="file"
                    accept=".json,.primio"
                    onChange={async (e) => {
                      try {
                        const file = e.target.files?.[0]
                        if (!file) return
                        if (file.size > 250000) throw Error(t('Plugin trop volumineux.'))
                        const { availablePlugin } = await import('./plugin-runtime')
                        const candidate = availablePlugin(JSON.parse(await file.text()))
                        if (previousPlaybackScope.current === playbackScope) setPluginCandidate(candidate)
                      } catch (e) {
                        fail(e)
                      } finally {
                        e.target.value = ''
                      }
                    }}
                  />
                </label>
              </div>
            </div>
            <section className="page-content settings-content addon-content">
              {settingsDirectory}
              <div className="extension-tabs">
                {(['installed','store'] as const).map(v=><button key={v} aria-pressed={pluginView===v}
                  aria-label={t(v==='store'?'Ouvrir le magasin de plugins':'Plugins installés')}
                  className={v===pluginView?'':'plugin-store-open'}
                  onClick={()=>{setPluginView(v);scrollToTop()}}>{t(v==='store'?'Magasin':'Installés')}</button>)}
              </div>
              {pluginView === 'store' ? <PluginStore
                installed={installedPlugins}
                onInstall={setPluginCandidate}
                onToggle={p => setPlugins(list => p.enabled === false ? enableInstalledPlugin(list, p) : list.map(x => x.id === p.id ? { ...x, enabled: false } : x))}
                onRemove={p => setPlugins(list => list.filter(x => x.id !== p.id))}
              /> : <InstalledPlugins
                installed={installedPlugins}
                onToggle={p => setPlugins(list => p.enabled === false ? enableInstalledPlugin(list, p) : list.map(x => x.id === p.id ? { ...x, enabled: false } : x))}
                onRemove={p => setPlugins(list => list.filter(x => x.id !== p.id))}
                onConfigure={plugin => setPluginConfiguration({ plugin, profileId:state.activeProfileId })}
              />}
            </section>
          </main>
        ) : (
          <main className={'preferences-page panel-' + tab}>
            {heading(
              (
                {
                  settings: t('Réglages'),
                  subtitles: t('Sous-titres'),
                  diagnostics: t('Diagnostic'),
                  integrations: t('Services connectés'),
                  account: t('Compte et profils'),
                  player: t('Lecteur'),
                  options: t('Options'),
                  history: t('Historique'),
                  downloads: t('Téléchargements'),
                } as Record<string, string>
              )[tab] ?? t('Paramètres'),
            )}
            <section
              className={
                'page-content settings-content' + (tab === 'settings' ? ' settings-hub' : '')
              }
            >
              {settingsDirectory}
              {tab === 'settings' && (
                <>
                  <button className="settings-link glass" onClick={() => setImportOpen(true)}>
                    <Download />
                    <span>
                      <strong>{t('Importer une bibliothèque')}</strong>
                      <small>Stremio · MyAnimeList · AniList · Trakt</small>
                    </span>
                    <ChevronRight />
                  </button>
                  <button className="row" onClick={() => setOnboarding(true)}>
                    {t('Revoir le guide de bienvenue')}
                    <ChevronRight />
                  </button>
                  <ManageExclusions state={state} items={catalogue} restore={key=>setState(s=>({...s,settings:{...s.settings,dismissedRecommendations:s.settings.dismissedRecommendations?.filter(k=>k!==key)}}))}/>
                  <DetailStorage onClear={() => { detailPreloader.clear(); clearReleaseCache() }} />
                  {isTauri() && <UpdateChannel onChange={releases.refresh} />}
                  <div className="about">
                    <Brand />
                    {isTauri() && (
                      <button
                        className="secondary"
                        onClick={() => window.dispatchEvent(new Event('primio-check-update'))}
                      >
                        {t('Rechercher une mise à jour')}
                      </button>
                    )}
                    <p>
                      {t('Version')} {version}
                    </p>
                  </div>
                </>
              )}
              {tab === 'account' && (
                <>
                  {' '}
                  <article className="account-card glass">
                    <UserRound />
                    <div>
                      <h2>{token ? t('Votre compte') : t('Votre cinéma vous suit')}</h2>
                      <p>{token ? email : t('Retrouvez votre liste et votre progression.')}</p>
                      {expired && <p role="status">{t('Session expirée')}</p>}
                      {token && !expired && accountSync.error && <p role="status">{t('Synchronisation indisponible. Nouvel essai automatique.')}</p>}
                      {token && !expired && !accountSync.error && accountSync.lastSync > 0 &&
                        <p className="last-synced">{t('Synchronisé à {time}', {time: new Date(accountSync.lastSync).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })})}</p>}
                    </div>
                    <button
                      className="secondary"
                      onClick={() => (token ? sync() : requestLogin())}
                      disabled={syncing}
                    >
                      {expired ? t('Se reconnecter') : token ? t('Synchroniser') : t('Se connecter')}
                    </button>
                  </article>
                  <Choice
                    label={t('Profil au démarrage')}
                    value={
                      state.profiles.some((p) => p.id === startupProfile) ? startupProfile : 'ask'
                    }
                    options={[
                      ['ask', t('Toujours demander')],
                      ...state.profiles.map((p) => [p.id, p.name] as [string, string]),
                    ]}
                    onChange={setAutomaticProfile}
                  />
                  <button className="secondary" onClick={() => setProfileGate(true)}>
                    {t('Changer de profil')}
                  </button>
                  <Profiles
                    key={token ? email : 'local'}
                    state={state}
                    setState={setState}
                    authorize={async p => await family.authorize() && await profilePins.unlock(p)}
                    connected={!!token}
                    onSync={sync}
                    onError={fail}
                    beforeRemove={async (profileId) => {
                      const owner=accountOwner(token?email:'local')
                      if (!isTauri()) return removeLocalData(owner,profileId)
                      const { items } = await invoke<{ items: OfflineItem[] }>('download_list')
                      for (const item of items.filter(
                        (i) =>
                          i.meta.profileId === profileId &&
                          i.meta.accountId === (token ? email : 'local'),
                      )) {
                        await invoke('download_remove', { id: item.id })
                      }
                      await removeLocalData(owner,profileId)
                    }}
                  />
                  <FamilySettings key={'FamilySettings:'+playbackScope} family={family} onProtected={()=>{navigationHistory.current=[];navigate('home',false)}}/>
                  <PinSettings
                    key={playbackScope}
                    profile={activeProfile}
                    unlock={profilePins.unlock}
                    onChange={(pin) => {
                      if (previousPlaybackScope.current !== playbackScope || latestState.current.activeProfileId !== activeProfile.id) return
                      profilePins.allow({ ...activeProfile, pin })
                      setState((s) => s.activeProfileId !== activeProfile.id ? s : ({
                        ...s,
                        profiles: s.profiles.map((p) =>
                          p.id === activeProfile.id ? { ...p, pin } : p,
                        ),
                      }))
                    }}
                  />
                  <h2>{t('Compte')}</h2>
                  {token ? (
                    <>
                      <button className="row" onClick={() => void logout()} disabled={loggingOut}>
                        {t('Se déconnecter')}
                        <ChevronRight />
                      </button>
                      <button className="row danger" disabled={loggingOut} onClick={() => setDeleteOpen(true)}>
                        {t('Supprimer mon compte')}
                        <Trash2 />
                      </button>
                    </>
                  ) : (
                    <button className="row" onClick={() => requestLogin()}>
                      {t('Créer un compte ou se connecter')}
                      <ChevronRight />
                    </button>
                  )}
                </>
              )}
              {tab === 'diagnostics' && <DiagnosticsPanel token={token} />}
              {tab === 'integrations' && (
                <>
                {isTauri() && <ChatSettings key={'chat'+playbackScope} scope={playbackScope} />}
                {isTauri() && <DiscordSettings key={'discord'+playbackScope} service={discord}/>}
                <MetadataSettings key={token ? email : 'local'} accountId={token ? email : 'local'} />
                <IntegrationsPanel
                  token={token}
                  profileId={state.activeProfileId}
                  prepareProfile={prepareIntegrationProfile}
                  sync={{scope:playbackScope,change:setState,enabled:simklEnabled}}
                />
                </>
              )}
              {tab==='options'&&allowTvHome&&tvResume.supported&&<section className="media-extra">
                <Toggle label={t('Afficher les lectures et épisodes suivants sur l’accueil Android TV')} checked={tvResume.enabled} onChange={tvResume.toggle}/>
                <p className="muted">{t(tvResume.failed?'Le lanceur TV n’a pas accepté la mise à jour.':state.settings.showContinue?'Les titres seront visibles sur ce téléviseur pour tous ses utilisateurs.':'Activez Reprendre pour afficher les lectures sur le téléviseur.')}</p>
              </section>}
              {tab==='options'&&family.loaded&&!family.limit&&!guest&&<BackupPanel key={playbackScope} state={state} change={setState}/>}
              {tab==='subtitles'&&!family.limit&&<Vocabulary scope={playbackScope} language={language}/>}
              {(tab === 'player' || tab === 'options' || tab === 'subtitles') && (
                <Preferences
                  section={tab}
                  editor={editor}
                  settings={state.settings}
                  onChange={(settings) => setState((s) => ({ ...s, settings }))}
                />
              )}
              {tab === 'history' && expired && reconnectNotice}
              {tab === 'history' && (
                <ViewingHistory
                  items={state.progress}
                  onPlay={(p) => chooseSources(p, p.videoId)}
                  onRemove={async p=>{
                    try{
                      await archive(playbackScope,{kind:'history',value:p})
                      if(playbackScope===previousPlaybackScope.current)setState(s=>s.activeProfileId===state.activeProfileId&&s.progress.some(x=>x.type===p.type&&x.videoId===p.videoId&&x.updatedAt===p.updatedAt)?removeProgress(s,p):s)
                    }catch{notify(t('Impossible de déplacer cet élément dans la corbeille.'))}
                  }}
                />
              )}
              {tab === 'downloads' && (
                <>
                  {' '}
                  <Downloads key={playbackScope} settings={state.settings}
                    policy={smart.policy} update={smart.update}
                    accountId={token ? email : 'local'}
                    profileId={state.activeProfileId}
                    onPlay={playOffline}
                    onError={fail}
                  />
                  <aside className="storage-options"><h2>{t('Sur cet appareil')}</h2>
                  <SmartControls config={smart}/>
                  <Preferences
                    section="storage"
                    settings={state.settings}
                    onChange={(settings) => setState((s) => ({ ...s, settings }))}
                  />
                  </aside>
                </>
              )}
            </section>
          </main>
        )}
      </div>
      {ready && !onboarding && !profileGate && !profileLocked && (
        <Navigation connectTv={!tv && !guest && isAndroid() ? connectTv : undefined} tv={tv} circleName={boundCircle?.name} search={()=>setQuickSearch('')} quickAccess={()=>setDockOpen(true)} circles={()=>showCircles()} pendingInvites={evenings.some(event=>event.attending===null)} back={selected && isDesktop() ? goBack : undefined} page={page} tab={navigationTab} navigate={navigate} profile={activeProfile} profiles={() => setProfileGate(true)} />
      )}
      {unlocked && !tv && isTauri() && !['direct','settings','options','integrations','player','subtitles','diagnostics','account','addons','plugins','downloads','history'].includes(page) &&
        !dockOpen && quickSearch === null && !sourceTarget && !invitation && !circles && !authOpen &&
        <ChatButton key={'conversation:'+playbackScope} state={state} scope={playbackScope} enriched={libraryMetas}
          items={searchItems} open={m=>void details(m)} search={setQuickSearch} authorize={family.authorize}/>}
      {unlocked && token && !expired && boundCircle && !circles && !sourceTarget && !invitation && !playback &&
        <CircleSession key={boundCircle.id} room={boundCircle} token={token} detach={bindCircle}
          open={()=>showCircles()} join={code=>setInvitation({code})}/>}
      {unlocked && page==='home' && <HomeDock key={'HomeDock:'+playbackScope} open={dockOpen} setOpen={setDockOpen}
        releases={releases} artwork={hero?.background} today={todayEpisodes} evenings={evenings} addons={state.addons} sources={addons} monitor={addonHealth}
        online={online} editor={editor} navigate={navigate} select={m=>void details(m)} invitation={initialId=>setCircles({initialId})}/>}
      {ready && expired && !reminderHidden && !onboarding && !profileGate && !profileLocked && !authOpen && !selected &&
        !['account', 'history', 'library'].includes(tab) && <div className="reconnect-float">{reconnectNotice}</div>}
      {ready && profileGate && !onboarding && (
        <div className="profile-picker">
          {guest&&<GuestSession addons={catalogAddons} language={language} close={()=>setGuest(false)}/>}
          <header className="onboarding-top">
            <span aria-hidden="true" />
            {token && family.loaded && <button className="secondary" onClick={()=>void logout()} disabled={loggingOut}>{t('Se déconnecter')}</button>}
            <button
              className="icon"
              aria-label={t('Fermer')}
              disabled={profileLocked || mustChooseProfile}
              onClick={() => setProfileGate(false)}
            >
              <X />
            </button>
          </header>
          <main>
            <h1 className="serif">{t('Qui regarde ?')}</h1>
            <div className="profile-grid">
              {state.profiles.map((p) => (
                <button
                  className="profile-card glass"
                  key={p.id}
                  onClick={async () => {
                    if(p.id!==state.activeProfileId&&!await family.authorize())return
                    if (!(await profilePins.unlock(p))) return
                    setState((s) => switchProfile(s, p.id))
                    setMustChooseProfile(false)
                    setProfileGate(false)
                    navigate('home')
                  }}
                >
                  <span className="profile-avatar" style={{ background: p.color }}>
                    <img src={avatarUrl(p.avatar)} alt="" />
                  </span>
                  <strong>{p.name}</strong>
                  {p.id === state.activeProfileId && <small>{t('Dernier profil utilisé')}</small>}
                </button>
              ))}
              {family.loaded&&!family.limit&&!playback&&<button className="profile-card glass" onClick={()=>setGuest(true)}><span className="profile-avatar"><img src={avatarUrl('12')} alt=""/></span><strong>{t('Invité')}</strong><small>{t('Session temporaire')}</small></button>}
            </div>
            {family.loaded&&!family.limit&&<CreateSession state={state} setState={setState} onCreated={() => {
              setMustChooseProfile(false)
              setProfileGate(false)
              navigate('home')
            }} />}
          </main>
        </div>
      )}
      {ready && onboarding && (
        <Onboarding
          tv={tv}
          account={email}
          state={state}
          setState={setState}
          connected={!!token}
          onAccount={(create) => {
            setRegister(create)
            requestLogin()
          }}
          onAddon={() => {
            setCandidate(null)
            setAddOpen(true)
          }}
          onFinish={async () => {
            try {
              await writeSecure('onboarding', 'done')
              setOnboarding(false)
              navigate('home')
            } catch (e) {
              fail(e)
            }
          }}
        />
      )}
      {castTarget && family.loaded && !family.limit && (
        <CastPanel
          target={castTarget}
          onClose={() => setCastTarget(null)}
          onProgress={(position, duration) =>
            setState((s) =>
              s.activeProfileId === castTarget.profileId
                ? {
                    ...s,
                    progress: recordProgress(
                      s.progress,
                      castTarget.meta,
                      castTarget.videoId,
                      position,
                      duration,
                    ),
                  }
                : {
                    ...s,
                    profiles: s.profiles.map((p) =>
                      p.id === castTarget.profileId
                        ? {
                            ...p,
                            progress: recordProgress(
                              p.progress,
                              castTarget.meta,
                              castTarget.videoId,
                              position,
                              duration,
                            ),
                          }
                        : p,
                    ),
                  },
            )
          }
        />
      )}
      {sourceTarget && !advancing && (
        <Dialog className="source-dialog"
          title={sourceTarget.party ? stage ? 'Primio WatchParty' : 'Watch Party · '+t('Choisir une source') : t('Choisir une source')}
          onClose={() => {
            setStage(undefined)
            if (sourceTarget.party) void partyRequest(token,'leave',{code:sourceTarget.party.code}).catch(() => {})
            ++sourceSequence.current
            preloader.cancel()
            sourceResume.current = null
            movieQueue.current=null;sessionCarry.current=null
            setSourceTarget(null)
          }}
        >
          {stage && sourceTarget.party && stage.code===sourceTarget.party.code ? <Waiting key={stage.code} room={sourceTarget.party} token={token}
            stream={stage.stream} meta={sourceTarget.meta}
            change={room=>{setStage(undefined);void chooseSources(sourceTarget.meta,room.videoId,undefined,true,room)}}
            start={()=>{setStage(undefined);void play(stage.stream)}}
            exit={()=>{preloader.cancel();++sourceSequence.current;setStage(undefined);setSourceTarget(null);void partyRequest(token,'leave',{code:stage.code}).catch(()=>{})}}/>:<>
          {sourceTarget.party && <PartyLobby key={sourceTarget.party.code} room={sourceTarget.party} token={token} active={!launching}/>}
          <div className="source-target-title">
            <MediaImage src={(!hideSpoilers && sourceEpisode?.thumbnail) || sourceTarget.meta.background || sourceTarget.meta.poster} />
            <div><strong>{playbackTitle(sourceTarget.meta, sourceTarget.id)}</strong>
              {!hideSpoilers && sourceEpisode?.title && <span>{sourceEpisode.title}</span>}
              {resumeAt > 0 && <small>{t('Reprise à {time}', { time: Math.floor(resumeAt / 60) + ':' + String(resumeAt % 60).padStart(2, '0') })}</small>}
            </div>
          </div>
            <Sources
              key={sourceTarget.id}
              items={sourceList} inspect={health.inspect} error={sourceError}
              resume={resumeAt > 0}
              onCancel={() => {
                if (sourceTarget.party) void partyRequest(token,'leave',{code:sourceTarget.party.code}).catch(() => {})
                ++sourceSequence.current
                preloader.cancel()
                sourceResume.current = null
                setSourceTarget(null)
              }}
              groups={sourceGroups}
              loading={sourceLoading}
              filters={state.settings.sourceFilters}
              onFiltersChange={(sourceFilters) =>
                setState((s) => ({ ...s, settings: { ...s.settings, sourceFilters } }))
              }
              busy={launching}
              onPlay={stream=>{if(sourceTarget.party && sourceTarget.party.started!==undefined&& !sourceTarget.party.started)setStage({code:sourceTarget.party.code,stream});else void play(stream)}}
              onDownload={downloadSource}
              onCast={
                !sourceTarget.party && !family.limit && !sourceTarget.partner && family.loaded && isTauri()
                  ? (stream) => {
                      ++sourceSequence.current
                      setSourceLoading(false)
                      setCastTarget({
                        meta: sourceTarget.meta,
                        videoId: sourceTarget.id,
                        stream,
                        position:
                          findProgress(state.progress, sourceTarget.meta.type, sourceTarget.id)
                            ?.position ?? 0,
                        profileId: state.activeProfileId,
                      })
                      setSourceTarget(null)
                    }
                  : undefined
              }
              empty={
                <Empty
                  title={t('Pas encore de source')}
                  action={
                    <button
                      className="secondary"
                      onClick={() => {
                        setSourceTarget(null)
                        navigate('addons')
                      }}
                    >
                      <Plus /> {t('Gérer les addons')}
                    </button>
                  }
                >
                  {t('Vos addons n’ont retourné aucun lien pour ce titre.')}
                </Empty>
              }
            />
          </>}
        </Dialog>
      )}
      {addOpen && (
        <Dialog
          title={candidate ? t('Installer cet addon') : t('Ajouter un addon')}
          error={error}
          onClose={() => setAddOpen(false)}
        >
          {candidate ? (
            <>
              <div className="addon-preview-head">
                <AddonIcon key={candidate.manifest.logo} logo={candidate.manifest.logo} />
                <h2>{candidate.manifest.name}</h2>
              </div>
              <Description text={candidate.manifest.description ?? ''} />
              <p className="muted">
                {t('Fourni par')} {new URL(candidate.url).hostname}
                {t('. Ce fournisseur recevra vos recherches et les titres consultés.')}
              </p>
              <div className="badges">
                {candidate.manifest.resources.map((r) => (
                  <span key={typeof r === 'string' ? r : r.name}>
                    {typeof r === 'string' ? r : r.name}
                  </span>
                ))}
              </div>
              {candidate.manifest.behaviorHints?.configurable && (
                <button
                  className="secondary"
                  onClick={() =>
                    openLink(candidate.url.replace(/\/manifest.json$/, '/configure')).catch(fail)
                  }
                >
                  <ExternalLink /> {t('Configurer')}
                </button>
              )}
              <button className="primary" onClick={() => installAddon(candidate)}>
                <Plus /> {t('Installer')}
              </button>
            </>
          ) : (
            <form onSubmit={checkAddon}>
              <p className="muted">{t('Collez le lien du manifeste d’un addon Stremio.')}</p>
              <label className="field">
                {t('Lien du manifeste')}
                <input
                  autoFocus
                  required
                  value={addonInput}
                  onChange={(e) => setAddonInput(e.target.value)}
                  placeholder="https://…/manifest.json"
                  autoCapitalize="off"
                  spellCheck={false}
                />
              </label>
              <button className="primary" disabled={busy}>
                {busy ? <LoaderCircle /> : <Plus />} {t('Vérifier l’addon')}
              </button>
            </form>
          )}
        </Dialog>
      )}
      {pluginConfiguration && <PluginConfigurationDialog key={pluginConfiguration.profileId + ':' + (pluginConfiguration.plugin?.id ?? 'intro-skipper')}
        plugin={pluginConfiguration.plugin} settings={state.settings} onSave={savePluginConfiguration} onClose={() => setPluginConfiguration(null)}
        onOpenPage={id => { if (pluginConfiguration.plugin) setPluginPage({ plugin:pluginConfiguration.plugin, id }); setPluginConfiguration(null) }}
        onAddon={manifest => { setPluginConfiguration(null); setAddonInput(manifest); setAddOpen(true); setCandidate(null) }}
      />}
      {skipOpen && (
        <Dialog title={t('Configurer le saut des génériques')} onClose={() => setSkipOpen(false)}>
          <Preferences
            section="skip"
            settings={state.settings}
            onChange={(settings) => setState((s) => ({ ...s, settings }))}
          />
        </Dialog>
      )}
      {solo&&<Dialog title={t('Séries à deux')} onClose={solo.cancel}>
        <p>{t('Vous regardez cette série avec {name}. Continuer en solo ?', {name:solo.name})}</p>
        <div className="family-actions"><button className="secondary" onClick={solo.cancel}>{t('Annuler')}</button><button className="primary" onClick={solo.continue}>{t('Continuer en solo')}</button></div></Dialog>}
      {profilePins.dialog}
      <CrashConsent ready={ready && !onboarding && !profileGate} token={token} onPending={setCrashPending} />
      {circles && token && unlocked && !authOpen && !expired &&
        <Circles key={'circles:'+playbackScope+(circles.invite ?? '')} token={token}
          bound={boundCircle} onBind={bindCircle} seed={circles.seed} invite={circles.invite} initialId={circles.initialId} onClose={()=>setCircles(null)}
          planning={circles.planning} onStart={startCircle}
          onJoin={code=>{setCircles(null);setInvitation({code})}}/>}
      {!circles && invitation && ready && !onboarding && !profileGate && !profileLocked && !authOpen && !playback &&
        <WatchParty key={'watchparty:'+playbackScope+(invitation.code ?? '')} invite={invitation} token={token}
          presence={discord.config.mode !== 'off'} close={() => setInvitation(null)}
          login={() => requestLogin()}
          plan={seed=>{setInvitation(null);setCircles({seed,planning:true})}}
          joinCircle={invite=>{setInvitation(null);setCircles({invite})}}
          start={(party, original) => {
            setInvitation(null)
            void chooseSources(original ?? {id:party.id,type:party.type,name:party.name},party.videoId,undefined,true,party)
          }}/>}
      {ready && <UpdatePanel ready={!onboarding && !profileGate && !crashPending} />}
      {importOpen && (
        <Dialog title={t('Importer une bibliothèque')} onClose={() => setImportOpen(false)}>
          <ImportPanel
            account={email}
            state={state}
            setState={setState}
            onDone={() => {
              setImportOpen(false)
              notify(t('Import terminé'))
            }}
          />
        </Dialog>
      )}
      {manifestCopy && (
        <Dialog title={t('Lien du manifeste')} onClose={() => setManifestCopy('')}>
          <p className="muted">
            {t(
              'Ce lien peut contenir une clé personnelle. Copiez-le uniquement vers une destination de confiance.',
            )}
          </p>
          <textarea
            readOnly
            className="manifest-link"
            value={manifestCopy}
            onFocus={(e) => e.target.select()}
          />
        </Dialog>
      )}
      {trailer && family.loaded && <TrailerPlayer {...trailer} onClose={() => setTrailer(null)} />}
      {verification && (
        <EmailVerification
          initial={verification}
          onClose={() => setVerification(null)}
          onVerified={(result) =>
            finishAuthentication(result, verification.email, verification.register)
          }
        />
      )}
      {phoneTv && token && !tv && !guest && unlocked && !loggingOut && !expired &&
        <PhoneTv token={token} onClose={() => setPhoneTv(false)} login={() => {setPhoneTv(false);reconnect()}} />}
      {pairTv && (
        <TvPairing
          onClose={() => setAuthOpen(false)}
          onRemote={() => setUseRemote(true)}
          onConnected={async result => {
            if (!result.user.email) throw Error()
            await finishAuthentication(result, result.user.email, false)
          }}
          owner={token ? email : undefined}
        />
      )}
      {authOpen && !pairTv && !isAndroid() && (
        <Dialog
          title={register ? t('Créer un compte') : t('Bon retour')}
          error={error}
          onClose={() => setAuthOpen(false)}
        >
          <form onSubmit={authenticate}>
            {register && (
              <label className="field">
                {t('Nom d’utilisateur')}
                <input
                  name="username"
                  autoComplete="username"
                  required
                  minLength={3}
                  maxLength={32}
                  pattern="[a-zA-Z0-9_]+"
                  placeholder={t('Votre pseudonyme')}
                />
                <small>{t('3 à 32 lettres, chiffres ou _')}</small>
              </label>
            )}
            <label className="field">
              {t('Adresse e-mail')}
              <input name="email" type="email" defaultValue={token ? email : ''} readOnly={!!token} autoComplete="email" required maxLength={254} />
            </label>
            <label className="field">
              {t('Mot de passe')}
              <PasswordField
                name="password"
                autoComplete={register ? 'new-password' : 'current-password'}
                minLength={register ? 12 : 1}
                maxLength={128}
                required
              />
            </label>
            {register && (
              <>
                <p className="muted">{t('12 caractères minimum.')}</p>
                <label className="field">
                  {t('Confirmer le mot de passe')}
                  <PasswordField
                    name="passwordConfirmation"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={128}
                    required
                  />
                </label>
                <label className="terms-check">
                  <input name="terms" type="checkbox" required />
                  <span>
                    {t('J’accepte les')}{' '}
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setTermsOpen(true)}
                    >
                      {t('conditions d’utilisation')}
                    </button>
                    .
                  </span>
                </label>
              </>
            )}
            <Captcha key={String(register) + authAttempt} action={register ? "signup" : "login"} busy={authBusy} />
            <button className="primary" disabled={authBusy}>
              {authBusy ? <LoaderCircle /> : null}
              {register ? t('Créer mon compte') : t('Se connecter')}
            </button>
            {!token && <button type="button" className="text-button" onClick={() => setRegister(!register)}>
              {register ? t('Déjà un compte ? Se connecter') : t('Créer un compte')}
            </button>}
          </form>
        </Dialog>
      )}
      {termsOpen && (
        <Dialog title={t('Conditions d’utilisation')} onClose={() => setTermsOpen(false)}>
          <p>{t('Version du 23 septembre 2026 · Préversion Primio.')}</p>
          <p>
            {t(
              'Primio est un lecteur et un gestionnaire de catalogues. L’application ne fournit pas de droit d’accès aux œuvres. Utilisez uniquement des sources auxquelles vous êtes autorisé à accéder et respectez les conditions de leurs fournisseurs.',
            )}
          </p>
          <p>
            {t(
              'Les addons sont des services tiers : leurs fournisseurs reçoivent les recherches et les demandes de contenus. Vous choisissez les addons installés et pouvez les retirer à tout moment.',
            )}
          </p>
          <p>
            {t(
              'Votre pseudonyme, votre e-mail et un mot de passe haché servent à gérer votre compte. Les listes, profils, préférences et progressions sont synchronisés à votre demande et chiffrés côté serveur. Vous pouvez supprimer votre compte et ses données depuis les préférences.',
            )}
          </p>
          <p>
            {t(
              'Cette préversion peut évoluer ou connaître des interruptions. Les versions et le suivi du projet sont disponibles sur GitHub : azksama/primio.',
            )}
          </p>
        </Dialog>
      )}
      {pluginCandidate && (
        <Dialog
          className="extension-sheet" title={t('Installer ') + pluginCandidate.name}
          onClose={() => setPluginCandidate(null)}
        >
          <small>{pluginCandidate.author} · {pluginCandidate.version}</small>
          <Description text={pluginCandidate.description ?? ''} />
          <p>{t('Ce plugin demande l’accès aux fonctions suivantes :')}</p>
          <ul>
            {pluginCandidate.permissions.map((p) => (
              <li key={p}>
                {
                  {
                    theme: t('Modifier les couleurs'),
                    pages: t('Ajouter des espaces et catalogues'),
                    addons: t('Proposer des addons à installer'),
                    sources: t('Filtrer et classer les sources'),
                    layout: t('Personnaliser la disposition'),
                    accessibility: t('Adapter le texte et les animations'),
                    spoilers: t('Masquer les épisodes non vus'),
                    watchOrder: t('Ajouter des ordres de visionnage'),
                  }[p]
                }
              </li>
            ))}
          </ul>
          <button className="secondary" disabled={pluginInstalling} onClick={()=>setPluginCandidate(null)}>{t('Annuler')}</button>
          <button
            className="primary"
            disabled={pluginInstalling}
            onClick={async () => {
              setPluginInstalling(true)
              try {
                const { activatePlugin } = await import('./plugin-runtime')
                if (previousPlaybackScope.current !== playbackScope) return
                const p = activatePlugin(pluginCandidate, pluginCandidate.permissions)
                if (defaultWatchOrder(p)) await createWatchCollection(p, undefined, false)
                setPlugins((list) => installPlugin(list, p))
                setPluginCandidate(null)
                setPluginView('installed')
                notify(t('Plugin installé'))
              } catch (error) { fail(error) }
              finally { setPluginInstalling(false) }
            }}
          >
            <Check /> {t('Autoriser et installer')}
          </button>
        </Dialog>
      )}
      {deleteOpen && (
        <Dialog title={t('Supprimer mon compte')} onClose={() => { if (!loggingOut) setDeleteOpen(false) }}>
          <p>
            {t(
              'Votre compte et toutes ses données synchronisées seront supprimés. Cette action est définitive.',
            )}
          </p>
          <button
            className="primary danger"
            disabled={loggingOut}
            onClick={() => void logout(true)}
          >
            {t('Supprimer définitivement')}
          </button>
        </Dialog>
      )}
      {playback && !isTauri() && (
        <Dialog
          title={playback.meta.name}
          onClose={() => {
            const v = videoRef.current
            if (v) saveProgress(playback, v.currentTime, v.duration || 0)
            setPlayback(null)
          }}
        >
          <video
            ref={videoRef}
            src={playback.url}
            controls
            autoPlay
            playsInline
            onLoadedMetadata={(e) => {
              e.currentTarget.currentTime = state.settings.rememberPosition
                ? resumePosition(state.progress, playback.meta.type, playback.videoId)
                : 0
            }}
            onTimeUpdate={(e) => {
              if (Math.floor(e.currentTarget.currentTime) % 10 === 0)
                saveProgress(playback, e.currentTarget.currentTime, e.currentTarget.duration)
            }}
            onError={() => {
              setState(s => ({ ...s, settings: failSavedSource(s.settings, playback.meta, playback.videoId, playback.fingerprint) }))
              setError(t('Ce flux nécessite le lecteur libmpv de l’application Android.'))
            }}
          />
          <p className="muted">{t('Aperçu navigateur · lecteur HTML5')}</p>
        </Dialog>
      )}
      {searchAvailable && quickSearch !== null && <QuickSearch key={'QuickSearch:'+playbackScope} scope={playbackScope} plugins={plugins} addons={catalogAddons} initialQuery={quickSearch}
        connecting={addonsLoading} unavailable={!!providers.unavailable.length} retryProviders={providers.retry}
        items={searchItems} onClose={() => setQuickSearch(null)} onOpen={m => { setQuickSearch(null); void details(m) }} />}
      {unlocked && collect && family.loaded && !family.limit && !playback && !sourceTarget && <BrowserCollection
        key={playbackScope+JSON.stringify(collect)} link={collect} profile={activeProfile.name} state={state} items={searchItems}
        addons={catalogAddons} save={setState} close={()=>setCollect(undefined)}
        done={()=>{setCollect(undefined);notify(t('Ajouté à votre bibliothèque'))}}/>}
      {unlocked && quickAdd && saved(quickAdd.meta) && (quickAdd.open
        ? <AddToCollection state={state} setState={setState} items={[collectionKey(quickAdd.meta)]} onClose={() => setQuickAdd(undefined)} />
        : <div className="quick-add" role="status">
            <Check size={18}/><span><strong>{quickAdd.meta.name}</strong>
              <button onClick={() => setQuickAdd({ ...quickAdd, open: true })}><FolderPlus size={18}/>{t('Ajouter à une collection')}</button>
            </span>
            <button className="icon" aria-label={t('Fermer')} onClick={() => setQuickAdd(undefined)}><X /></button>
          </div>)}
      {unlocked && pendingCollection && (
        <ImportCollectionDialog
          collection={pendingCollection}
          onImport={importSharedCollection}
          onClose={() => setPendingCollection(null)}
        />
      )}
      {!tv && unlocked && family.loaded && !family.limit && handoff.remote && (
        <HandoffControls key={handoff.remote.session}
          remote={handoff.remote}
          addons={!playback&&family.loaded&&!family.limit&&!tv?catalogAddons:undefined}
          profileId={state.activeProfileId}
          token={token}
          aboveMenu={!isSubpage}
          onResume={resumeRemotePlayback}
          onDismiss={handoff.dismissSession}
        />
      )}
      {toast && (
        <div className="toast glass" role="status">
          <Check size={18} />
          <span>{toast}</span>
        </div>
      )}
    </div>
    </DetailPreloadProvider>
    </QueueContext.Provider>
  )
}
