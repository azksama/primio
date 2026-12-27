import { useEffect, useRef, useState } from 'react'
import { Plane, CheckCircle2, CircleAlert } from 'lucide-react'
import { invoke } from '@tauri-apps/api/core'
import type { OfflineItem } from './downloads'
import type { Settings } from './types'
import { languageName, t } from './i18n'
import { audioPreference } from './preferences'

type Tracks = { duration: number; audio: string[]; subtitles: string[] }
type Result = { stamp: string; tracks?: Tracks }
function lang(code: string) {
  const c = code.toLowerCase().split(/[-_]/)[0]
  return (
    (
      {
        fr: 'fra',
        fre: 'fra',
        en: 'eng',
        ja: 'jpn',
        de: 'deu',
        ger: 'deu',
        es: 'spa',
        zh: 'zho',
        chi: 'zho',
        pt: 'por',
        it: 'ita',
        ko: 'kor',
        ru: 'rus',
        ar: 'ara',
      } as Record<string, string>
    )[c] || c
  )
}
const stamp = (it: OfflineItem) => [it.id, it.bytes, it.total, it.status].join(':')
const names = (codes: string[]) =>
  [...new Set(codes.map(lang))]
    .map((k) => languageName(k, k === 'und' ? t('Langue inconnue') : k.toUpperCase()))
    .join(', ') || t('Aucun')
export function trackWarnings(it: OfflineItem, tracks: Tracks, s: Settings) {
  const m = it.meta.meta
  const p = s.trackPreferences?.find(
    (v) => v.contentId === m.id && (!v.contentType || v.contentType === m.type),
  )
  const audio = p?.audio?.language || audioPreference(s, m)
  const subtitle = p?.subtitle?.language || s.subtitleLanguage
  return [
    audio &&
    !['any', 'original', 'auto', 'und'].includes(audio) &&
    !tracks.audio.map(lang).includes(lang(audio))
      ? t('Audio préféré non confirmé')
      : null,
    (p?.subtitle ? !p.subtitle.off : s.subtitles) &&
    subtitle &&
    !tracks.subtitles.map(lang).includes(lang(subtitle))
      ? t('Sous-titres préférés non confirmés')
      : null,
  ].filter(Boolean)
}
export function useTravel(items: OfflineItem[], settings: Settings) {
  const [results, set] = useState<Map<string, Result>>(new Map())
  const [progress, checking] = useState<{ total: number; done: number }>()
  const generation = useRef(0)
  useEffect(
    () => () => {
      generation.current++
    },
    [],
  )
  function stop() {
    generation.current++
    checking(undefined)
  }
  const files = items.filter((it) => it.status === 'complete')
  async function start() {
    const job = ++generation.current
    set(new Map())
    checking({ total: files.length, done: 0 })
    for (const [index, it] of files.entries()) {
      const { profileId, accountId } = it.meta
      let tracks: Tracks | undefined
      try {
        const data = await invoke<Tracks>('inspect_download', { id: it.id, profileId, accountId })
        if (data.audio?.length && Array.isArray(data.subtitles)) tracks = data
      } catch {
        /* Local failure for one file must not cancel the rest. */
      }
      if (job !== generation.current) return
      set((old) => new Map(old).set(it.id, { stamp: stamp(it), tracks }))
      checking({ total: files.length, done: index + 1 })
    }
    checking(undefined)
  }
  function info(it: OfflineItem) {
    const row = results.get(it.id)
    if (!row || row.stamp !== stamp(it)) return null
    if (!row.tracks)
      return (
        <p className="travel-alert">
          <CircleAlert size={16} />
          {t('Vérification impossible. Testez la lecture avant de partir.')}
        </p>
      )
    const { audio, subtitles, duration } = row.tracks
    const warnings = trackWarnings(it, row.tracks, settings)
    return (
      <div className="travel-info">
        <small>
          <CheckCircle2 size={16} />
          {t('Fichier vérifié')}
          {duration > 0 ? ' · ' + Math.ceil(duration / 60) + ' min' : ''}
        </small>
        <small>
          {t('Audio')} · {names(audio)}
        </small>
        <small>
          {t('Sous-titres')} · {names(subtitles)}
        </small>
        {!!warnings.length && (
          <small className="travel-alert">
            <CircleAlert size={16} />
            {warnings.join(' · ')}
          </small>
        )}
      </div>
    )
  }
  const done = files.filter(
    (it) => results.get(it.id)?.stamp === stamp(it) && results.get(it.id)?.tracks,
  ).length
  const header = items.length > 0 && (
    <section className="travel-header">
      <Plane />
      <div>
        <strong>{t('Mode voyage')}</strong>
        <small role="status">
          {progress
            ? t('Vérification · {n}/{total}', { n: progress.done, total: progress.total })
            : results.size
              ? t('{n} fichiers vérifiés sur {total}', { n: done, total: items.length })
              : t('Contrôlez les fichiers, les langues et les sous-titres avant de partir.')}
        </small>
        <small>{t('Épinglez un titre pour le protéger du nettoyage automatique.')}</small>
      </div>
      <button
        className="secondary"
        disabled={!progress && !files.length}
        onClick={progress ? stop : () => void start()}
      >
        {progress ? t('Arrêter') : t('Vérifier')}
      </button>
    </section>
  )
  return { header, info }
}
