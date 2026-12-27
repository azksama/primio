export const appLanguages = [
  ['en', 'English'],
  ['fr', 'Français'],
  ['de', 'Deutsch'],
  ['es', 'Español'],
  ['pt', 'Português'],
  ['ja', '日本語'],
  ['zh-Hans', '简体中文'],
  ['zh-Hant', '繁體中文'],
] as const
type Dictionary = Record<string, string>
// Only strings visible before profile restoration. The selected dictionary is
// packaged with the app and loaded locally, including on the first offline boot.
const startup: Dictionary = {
  "Fiche invalide.": "Invalid title details.",
  "Lien trop long.": "Link too long.",
  "Lien non pris en charge.": "Link not supported.",
  "Manifeste manquant.": "Missing manifest.",
  "Mon profil": "My profile",
  "Quitter le plein écran": "Exit full screen",
  "Plein écran": "Full screen",
  "Réduire la fenêtre": "Minimize window",
  "Restaurer la fenêtre": "Restore window",
  "Agrandir la fenêtre": "Maximize window",
  "Fermer la fenêtre": "Close window",
  "Réessayer": "Try again",
  "Action impossible. Réessayez.": "Could not complete the action. Try again.",
  "Impossible de restaurer les données locales.": "Unable to restore local data.",
  "Chargement…": "Loading…",
  "Langue indisponible.": "Language unavailable.",
  "Hors connexion · votre liste reste disponible": "Offline · your list remains available"
}
const dictionaries: Record<string, Dictionary> = Object.create(null)
const loaders = new Map<string, () => Promise<{ default: Dictionary }>>([
  ['en', () => import('./locales/en.json')],
  ['de', () => import('./locales/de.json')],
  ['es', () => import('./locales/es.json')],
  ['pt', () => import('./locales/pt.json')],
  ['ja', () => import('./locales/ja.json')],
  ['zh-Hans', () => import('./locales/zh-Hans.json')],
  ['zh-Hant', () => import('./locales/zh-Hant.json')],
])
const dictionaryFor = (value: string) => loaders.has(value) || value === 'fr' ? value : 'en'
export const localeReady = (value: string) =>
  value === 'fr' || !!(dictionaries.en && dictionaries[dictionaryFor(value)])

// These chunks ship inside both installers and work offline. Loading a dictionary
// does not select it, as the user may have switched profiles in the meantime.
export async function loadLocale(value: string) {
  if (localeReady(value)) return
  const code = dictionaryFor(value)
  // Older locales still rely on the English fallback for some labels.
  await Promise.all((code === 'en' ? ['en'] : [code, 'en']).map(async id => {
    const load = loaders.get(id)
    if (load && !dictionaries[id]) dictionaries[id] = (await load()).default
  }))
}

let current = 'en'
export const locale = () => current
export function setLocale(value: string) {
  current = appLanguages.some(([id]) => id === value) ? value : 'en'
  if (typeof document !== 'undefined') document.documentElement.lang = current
}
export function t(key: string, values: Record<string, string | number> = {}) {
  const text =
    current === 'fr' ? key : (dictionaries[current]?.[key] ?? dictionaries.en?.[key] ?? startup[key] ?? key)
  return text.replace(/\{(\w+)\}/g, (match, name) =>
    values[name] === undefined ? match : String(values[name]),
  )
}
export function languageName(code: string, fallback: string) {
  const aliases: Record<string, string> = {
    fra: 'fr',
    eng: 'en',
    jpn: 'ja',
    kor: 'ko',
    spa: 'es',
    por: 'pt',
    deu: 'de',
    ita: 'it',
    ara: 'ar',
    zho: 'zh',
    hin: 'hi',
    rus: 'ru',
    ukr: 'uk',
    pol: 'pl',
    nld: 'nl',
    tur: 'tr',
    swe: 'sv',
    dan: 'da',
    nor: 'no',
    fin: 'fi',
    ell: 'el',
    ces: 'cs',
    ron: 'ro',
    heb: 'he',
    tha: 'th',
    vie: 'vi',
    ind: 'id',
    msa: 'ms',
  }
  try {
    return aliases[code]
      ? (new Intl.DisplayNames([current], { type: 'language' }).of(aliases[code]) ?? t(fallback))
      : t(fallback)
  } catch {
    return t(fallback)
  }
}
