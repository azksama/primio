import { SubtitleFontImport, useSubtitleFonts, selectFont } from './subtitle-font-picker'
import { InterfaceFonts } from './font-settings'
import { bundledFonts, bundledFontFamily, bundledFontId } from './bundled-fonts'
import { LanguageFlag } from './language-flag'
import { isAndroid, isDesktop } from './platform'
import { t, locale, appLanguages, languageName } from './i18n'
import { Choice, Toggle } from './components'
import type { Settings } from './types'
import { languages, defaults } from './preferences'

export function Preferences({
  settings, editor,
  onChange,
  section = 'player',
}: {
  editor?: React.ReactNode
  section?: 'subtitles' | 'player' | 'options' | 'storage' | 'skip'
  settings: Settings
  onChange: (s: Settings) => void
}) {
  const customFonts = useSubtitleFonts()
  const update = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    onChange({ ...settings, [key]: value })
  return (
    <>
      {section === 'subtitles' && (
        <>
          <div className="subtitle-preview" role="img" aria-label={t('Aperçu des sous-titres')}>
            <small>{t('Aperçu des sous-titres')}</small>
            <span
              style={{
                fontFamily:
                  customFonts.family ??
                  bundledFontFamily(settings.subtitleFont),
                fontSize: settings.subtitleSize / 2,
                color: settings.subtitleColor,
                background: settings.subtitleBackground ? '#000B' : 'transparent',
                WebkitTextStroke: `${settings.subtitleOutline / 2}px black`,
                paintOrder: 'stroke fill',
              }}
            >
              {t('La lumière vient de se rallumer.')}
            </span>
          </div>
          <Toggle
            label={t('Afficher les sous-titres')}
            checked={settings.subtitles}
            onChange={(v) => update('subtitles', v)}
          />
          {settings.subtitles && <Toggle label={t('Adapter les sous-titres à la langue audio')} checked={!!settings.smartSubtitles} onChange={v=>update('smartSubtitles',v)}/>}
          {settings.subtitles && settings.smartSubtitles && <p className="muted">{t('Si le son est déjà dans la langue des sous-titres, seuls les passages étrangers sont traduits lorsqu’une piste forcée existe.')}</p>}
          <Toggle label={t('Synchroniser avec une piste intégrée')} checked={settings.syncCues !== false} onChange={v => update('syncCues', v)} />
          <Choice
            label={t('Langue des sous-titres')}
            value={settings.subtitleLanguage}
            options={[['auto', t('Piste par défaut')], ...languages]}
            onChange={(v) => update('subtitleLanguage', v)}
          />
          <Toggle
            label={t('Toujours utiliser le style Primio')}
            checked={settings.forceSubtitleStyle}
            onChange={(v) => update('forceSubtitleStyle', v)}
          />
          <Choice
            label={t('Taille des sous-titres')}
            value={String(settings.subtitleSize)}
            options={[
              ['32', t('Petite')],
              ['40', t('Moyenne')],
              ['48', t('Grande')],
              ['56', t('Très grande')],
            ]}
            onChange={(v) => update('subtitleSize', Number(v))}
          />
          <Choice
            label={t('Police')}
            value={customFonts.selected || bundledFontId(settings.subtitleFont)}
            options={[
              ...bundledFonts.map(f => [f.id, f.name] as [string, string]),
              ...customFonts.fonts.map((f): [string, string] => [f.id, f.family]),
            ]}
            onChange={(v) => {
              const custom = customFonts.fonts.some((f) => f.id === v)
              selectFont(custom ? v : '')
              if (!custom) update('subtitleFont', v as Settings['subtitleFont'])
            }}
          />
          <SubtitleFontImport selected={customFonts.selected} />
          <Choice
            label={t('Couleur')}
            value={settings.subtitleColor}
            options={[
              ['#FFFFFF', t('Blanc')],
              ['#F5DE93', t('Ivoire')],
              ['#BDE6FF', t('Bleu clair')],
              ['#BFE3C2', t('Vert clair')],
            ]}
            onChange={(v) => update('subtitleColor', v)}
          />
          <Choice
            label={t('Contour')}
            value={String(settings.subtitleOutline)}
            options={[
              ['0', t('Aucun')],
              ['1', t('Fin')],
              ['2', t('Moyen')],
              ['4', t('Épais')],
            ]}
            onChange={(v) => update('subtitleOutline', Number(v))}
          />
          <Toggle
            label={t('Fond des sous-titres')}
            checked={settings.subtitleBackground}
            onChange={(v) => update('subtitleBackground', v)}
          />

        </>
      )}
      {section === 'player' && (
        <>
          <h2>{t('Lecture')}</h2>
          <Toggle label={t('Bascule automatique')} checked={settings.autoSource!==false} onChange={v=>update('autoSource',v)}/>
          <p className="muted">{t('En cas de coupure, reprendre au même instant avec une source compatible.')}</p>
          <Toggle label={t('Normaliser le volume')} checked={!!settings.nightAudio} onChange={v => update('nightAudio', v)} />
          {!isDesktop() && (
            <Choice
              label={t('Lecteur par défaut')}
              value={settings.player}
              options={[
                ['internal', t('Intégré')],
                ['external', t('Lecteur externe')],
              ]}
              onChange={(v) => update('player', v as Settings['player'])}
            />
          )}
          <Choice
            label={t('Langue audio')}
            value={settings.audioLanguage}
            options={[
              ['original', t('Langue d’origine')],
              ['auto', t('Piste par défaut')],
              ...languages,
            ]}
            flags
            onChange={(v) => update('audioLanguage', v)}
          />
          {(['movie', 'series', 'anime'] as const).map((kind) => (
            <Choice
              key={kind}
              flags
              label={t(
                kind === 'movie'
                  ? 'Audio · Films'
                  : kind === 'series'
                    ? 'Audio · Séries'
                    : 'Audio · Animes',
              )}
              value={settings.audioByType?.[kind] ?? 'inherit'}
              options={[
                ['inherit', t('Réglage général')],
                ['original', t('Langue d’origine')],
                ['auto', t('Piste par défaut')],
                ...languages,
              ]}
              onChange={(value) =>
                update('audioByType', { ...settings.audioByType, [kind]: value })
              }
            />
          ))}
          <h2>{t('Priorité des pistes')}</h2>
          {(['audioFallback','audioThird'] as const).map((field,i)=><Choice key={field}
            label={t(i ? 'Dernier choix' : 'Langue de repli')} value={settings[field] ?? 'auto'} flags
            options={[[ 'auto', t('Piste par défaut') ],['original',t('Langue d’origine')], ...languages]}
            onChange={v=>update(field,v)}/>)}
          <Choice label={t('Variante du français')} value={settings.audioRegion??'auto'} options={[['auto',t('Automatique')],['fr',t('France')],['ca',t('Canada')]]} onChange={v=>update('audioRegion',v as Settings['audioRegion'])}/>
          <Choice label={t('Audiodescription')} value={settings.descriptionMode??'auto'} options={[['auto',t('Automatique')],['avoid',t('Éviter')],['prefer',t('Privilégier')]]} onChange={v=>update('descriptionMode',v as Settings['descriptionMode'])}/>
          <Toggle label={t('À langue égale, privilégier la qualité audio')} checked={!!settings.audioQuality} onChange={v=>update('audioQuality',v)}/>
          <h2>{t('Écran et son')}</h2>
          <Choice label={t('Sortie audio')} value={settings.audioOutput??'auto'} options={[['auto',t('Automatique')],['decode',t('Décoder dans Primio')],['passthrough',t('Transmettre à l’ampli')]]} onChange={v=>update('audioOutput',v as Settings['audioOutput'])}/>
          {settings.audioOutput==='passthrough' && <p className="muted">{t('Réservé aux appareils compatibles. En cas de silence, choisissez Décoder dans Primio. La normalisation nécessite le décodage.')}</p>}
          <Toggle label={t('Adapter la fréquence de l’écran à la vidéo')} checked={!!settings.matchRate} onChange={v=>update('matchRate',v)}/>
          <p className="muted">{t('Un changement de fréquence peut brièvement éteindre un écran compatible.')}</p>
          {(['seekBackward', 'seekForward'] as const).map((key) => (
            <label className="range-field" key={key}>
              <span>
                {key === 'seekBackward' ? t('Reculer de') : t('Avancer de')}
                <strong>
                  {settings[key]} {t('secondes')}
                </strong>
              </span>
              <input
                aria-label={key === 'seekBackward' ? t('Durée du retour') : t('Durée de l’avance')}
                type="range"
                min="5"
                max="60"
                step="1"
                value={settings[key]}
                onChange={(e) => update(key, Number(e.target.value))}
              />
              <small>{t('5 s — 60 s · boutons et double toucher')}</small>
            </label>
          ))}
          <Toggle label={t('Écran ultralarge')} checked={!!settings.ultrawide}
            onChange={v=>update('ultrawide',v)}/>
          <p className="muted">{t('Détecter les bandes noires intégrées sur les écrans larges et conserver les sous-titres.')}</p>
          <Choice
            label={t('Vitesse de lecture')}
            value={String(settings.playbackSpeed)}
            options={[
              ['0.5', '0,5×'],
              ['0.75', '0,75×'],
              ['1', t('Normale')],
              ['1.25', '1,25×'],
              ['1.5', '1,5×'],
              ['2', '2×'],
            ]}
            onChange={(v) => update('playbackSpeed', Number(v))}
          />
          <Toggle
            label={t('Décodage matériel')}
            checked={settings.hardwareDecoding}
            onChange={(v) => update('hardwareDecoding', v)}
          />
          <Toggle
            label={t('Reprendre à la dernière position')}
            checked={settings.rememberPosition}
            onChange={(v) => update('rememberPosition', v)}
          />
        </>
      )}
      {(section === 'player' || section === 'skip') && (
        <>
          <h2>{t('Enchaînement des épisodes')}</h2>
          <Toggle
            label={t('Épisode suivant automatiquement')}
            checked={settings.autoNextEpisode}
            onChange={(v) => update('autoNextEpisode', v)}
          />
          <Toggle label={t('Précharger le prochain épisode')} checked={settings.smartPreload!==false}
            onChange={v=>update('smartPreload',v)}/>
          <p className="muted">{t('Jusqu’à 1 Mio sur les sources compatibles, si la lecture automatique est activée.')}</p>
          <Toggle
            label={t('Passer les intros · IntroDB')}
            checked={settings.skipIntro}
            onChange={(v) => update('skipIntro', v)}
          />
          <Toggle
            label={t('Openings, endings et récaps · AniSkip')}
            checked={settings.aniSkip}
            onChange={(v) => update('aniSkip', v)}
          />
          <Toggle
            label={t('Passer automatiquement les intros')}
            checked={settings.autoSkipIntro}
            onChange={(v) => update('autoSkipIntro', v)}
          />
          <Toggle
            label={t('Proposer de passer les récaps')}
            checked={settings.skipRecaps ?? true}
            onChange={(v) => update('skipRecaps', v)}
          />
          <Toggle
            label={t('Passer automatiquement les récaps')}
            checked={settings.autoSkipRecap ?? false}
            onChange={(v) => update('autoSkipRecap', v)}
          />
        </>
      )}
      {section === 'storage' && (
        <>
          <Choice
            label={t('Cache vidéo sur disque')}
            value={String(settings.cacheSizeGb)}
            options={[
              ['0', t('Désactivé')],
              ['0.25', '250 Mo'],
              ['0.5', '500 Mo'],
              ['1', '1 Go'],
              ['2', '2 Go'],
              ['5', '5 Go'],
              ['10', '10 Go'],
            ]}
            onChange={(v) => update('cacheSizeGb', Number(v))}
          />
          <Toggle
            label={t('Télécharger uniquement en Wi-Fi')}
            checked={settings.downloadWifiOnly}
            onChange={(v) => update('downloadWifiOnly', v)}
          />
          <Toggle
            label={t('Supprimer les téléchargements manuels après visionnage')}
            checked={settings.deleteWatchedDownloads}
            onChange={(v) => update('deleteWatchedDownloads', v)}
          />
          <p className="muted">{t('À partir de 95 % de lecture.')}</p>
          <Choice
            label={t('Supprimer (sans visionnage) :')}
            value={String(settings.unwatchedDownloadDays)}
            options={[
              ['0', t('Jamais')],
              ...[1, 3, 7, 14, 30, 60, 90].map(
                (n) =>
                  [String(n), n === 1 ? t('Après 1 jour') : t('Après {n} jours', { n })] as [
                    string,
                    string,
                  ],
              ),
            ]}
            onChange={(v) => update('unwatchedDownloadDays', Number(v))}
          />
        </>
      )}
      {section === 'options' && (
        <>
          {editor}
          <h2>{t('Apparence et navigation')}</h2>
          <InterfaceFonts settings={settings} onChange={font => update('interfaceFont', font)} />
          <Choice
            label={t('Mode TV')}
            value={settings.tvMode ?? 'auto'}
            options={[
              ['auto', t('Automatique')],
              ['on', t('Activé')],
              ['off', t('Désactivé')],
            ]}
            onChange={(v) => update('tvMode', v as Settings['tvMode'])}
          />
          <Choice
            label={t('Langue de l’application')}
            value={settings.uiLanguage}
            options={appLanguages}
            onChange={(v) => update('uiLanguage', v)}
          />
          {!isDesktop() && !isAndroid() && (
            <Choice
              label={t('Colonnes de contenus')}
              value={String(settings.contentColumns)}
              options={[
                ['3', '3'],
                ['4', '4'],
                ['5', '5'],
              ]}
              onChange={(v) => update('contentColumns', Number(v) as 3 | 4 | 5)}
            />
          )}
          <Toggle
            label={t('Afficher les titres et dates')}
            checked={settings.showPosterLabels}
            onChange={(v) => update('showPosterLabels', v)}
          />
          <Toggle
            label={t('Afficher les images et synopsis des épisodes')}
            checked={settings.showSpoilers}
            onChange={(v) => update('showSpoilers', v)}
          />
          <Toggle
            label={t('Afficher Reprendre sur l’accueil')}
            checked={settings.showContinue}
            onChange={(v) => update('showContinue', v)}
          />
          <Toggle
            label={t('Glisser entre les pages')}
            checked={settings.swipeNavigation}
            onChange={(v) => update('swipeNavigation', v)}
          />
          <Toggle
            label={t('Réduire les animations')}
            checked={settings.reduceMotion}
            onChange={(v) => update('reduceMotion', v)}
          />
          <Choice
            label={t('Taille des affiches')}
            value={settings.posterSize}
            options={[
              ['comfortable', t('Confortable')],
              ['compact', t('Compacte')],
            ]}
            onChange={(v) => update('posterSize', v as Settings['posterSize'])}
          />
        </>
      )}
    </>
  )
}
