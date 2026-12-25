import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { loadLocale, appLanguages, locale, setLocale, t } from './i18n'
import { avatars, avatarUrl, createState, freeAvatar, normalizeState } from './preferences'
beforeAll(async () => { await Promise.all(appLanguages.map(([code]) => loadLocale(code))) })
afterEach(() => setLocale('en'))
describe('Application languages and profile images', () => {
  it('defaults to English, switches all eight languages, and preserves interpolation', () => {
    expect(locale()).toBe('en')
    for (const [code] of appLanguages) {
      setLocale(code)
      expect(locale()).toBe(code)
      expect(t('Avatar {n}', { n: 7 })).toContain('7')
      expect(t('Paramètres')).toBeTruthy()
    }
    setLocale('unsupported')
    expect(t('Paramètres')).toBe('Settings')
  })
  it('ships the same translations and placeholders to the WebView and native player', () => {
    for (const file of readdirSync('src/locales').filter((f) => f.endsWith('.json'))) {
      const json = readFileSync('src/locales/' + file, 'utf8')
      expect(
        JSON.parse(
          readFileSync('src-tauri/gen/android/app/src/main/assets/locales/' + file, 'utf8'),
        ),
      ).toEqual(JSON.parse(json))
      expect(
        JSON.parse(readFileSync('src-tauri/resources/windows/player/locales/' + file, 'utf8')),
      ).toEqual(JSON.parse(json))
      for (const [key, value] of Object.entries(JSON.parse(json))) {
        expect((String(value).match(/\{\w+\}/g) ?? []).sort(), file + ':' + key).toEqual(
          (key.match(/\{\w+\}/g) ?? []).sort(),
        )
      }
    }
  })
  it('includes the detail, room and player controls in every non-French dictionary', () => {
    const keys = [
      'État de visionnage', 'À voir', 'En cours', 'Terminé', 'Noter', 'Avis', 'Bande-annonce',
      'Une séance est déjà en cours dans ce salon.', 'Lire ensemble', 'Lire avec', 'Changer de source',
      'Vitesse', 'Ajuster à l’écran', 'Remplir l’écran', 'Recherche de téléviseurs…',
      'Fond', 'Jaune', 'Sous-titre ', 'Votre prochaine histoire commence ici.',
      'Openings, endings et récaps · AniSkip', 'Proposer de passer les récaps',
      'Passer automatiquement les récaps', 'Partager', 'Lien de la fiche copié',
    ]
    for (const [language] of appLanguages) {
      if (language === 'fr') continue
      // t() falls back to English, which would mask a missing entry.
      const copy = JSON.parse(readFileSync('src/locales/' + language + '.json', 'utf8'))
      for (const key of keys) {
        expect(copy[key], language + ' · ' + key).toMatch(/\S/)
      }
    }
  })
  it('migrates duplicate and missing avatars without losing profiles or their libraries', () => {
    const base = createState()
    const profiles = Array.from({ length: 6 }, (_, i) => ({
      ...base.profiles[0],
      id: String(i),
      avatar: i < 3 ? '02' : undefined,
    }))
    const result = normalizeState({ ...base, profiles })
    expect(new Set(result.profiles.map((p) => p.avatar)).size).toBe(6)
    expect(result.profiles.map((p) => p.id)).toEqual(profiles.map((p) => p.id))
    expect(result.profiles[0].avatar).toBe('14')
    expect(avatars).toHaveLength(21)
    const reserved = normalizeState({ ...base, profiles: profiles.map((p, i) => ({ ...p, avatar: ['02','14','11','12','13','02'][i] })) })
    expect(reserved.profiles.map(p => p.avatar)).toEqual(['15', '14', '11', '12', '13', '16'])
    expect(normalizeState(reserved).profiles).toEqual(reserved.profiles)
    expect(result.profiles.some((p) => p.avatar === freeAvatar(result.profiles))).toBe(false)
    expect(avatarUrl('../outside')).toBe('/avatars/01.jpg')
    for (const id of avatars)
      expect(readFileSync('public' + avatarUrl(id)).length).toBeGreaterThan(1000)
  })
})
