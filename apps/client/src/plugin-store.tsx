import { SkipForward, ChevronRight, LockKeyhole, SlidersHorizontal } from 'lucide-react'
import { Dialog } from './app-ui'
import { useState } from 'react'
import { type PrimioPlugin } from '@primio/sdk'
import { useMarketplace } from './marketplace'
import { Check, Download, Search, Trash2, Play, Settings, Puzzle, Sparkles, Clapperboard, Bookmark, Eye } from './icons'
import { configurablePlugin } from './plugin-configuration'
import { t } from './i18n'
import { comparePluginVersions } from './marketplace'

export { officialPlugins as storePlugins } from '@primio/sdk/catalog'
import { officialPlugins as storePlugins } from '@primio/sdk/catalog'

export function upgradeStorePlugin(p: PrimioPlugin) {
  return p.id === 'primio.star-wars' && p.author === 'Primio' && p.version === '1.0.0'
    ? { ...storePlugins.find(s => s.id === p.id)!, enabled: p.enabled }
    : p
}

export function InstalledPlugins({ installed, onConfigure, onToggle, onRemove }: {
  installed: PrimioPlugin[]; onConfigure: (p: PrimioPlugin | null) => void;
  onToggle: (p: PrimioPlugin) => void; onRemove: (p: PrimioPlugin) => void;
}) {
  const [removing,confirm]=useState<PrimioPlugin>()
  const enabled=installed.filter(p=>p.enabled!==false).length
  return <section className="installed-plugins extension-roster" aria-label={t('Plugins installés')}>
    <p className="extension-stats"><b>{enabled+1} {t(enabled?'actifs':'actif')}</b>
      <span>{installed.length-enabled} {t(installed.length-enabled>1?'désactivés':'désactivé')}</span></p>
    {[null,...installed].map(p=>{
      const name=p?t(p.name):'Primio Intro Skipper'
      const configurable=!p||configurablePlugin(p)
      return <article className="installed-plugin extension-row" key={p?.id??'builtin'}>
        <div className="installed-plugin-heading extension-name">
          {p?<PluginIcon plugin={p}/>:<span className="plugin-art"><SkipForward/></span>}
          <div className="store-copy"><div className="installed-title"><h2>{name}</h2><small className="extension-version">{p?.version??'0.2.2'}</small></div>
          <p>{t(p?.description??'Passer les intros et les génériques.')}</p></div>
        </div>
        {p?<><span className={'ext-state '+(p.enabled===false?'':'enabled')}>{t(p.enabled===false?'Désactivé':'Activé')}</span>
          <button role="switch" aria-label={t('Activer ')+name} aria-checked={p.enabled!==false} className={'switch '+(p.enabled===false?'':'on')} onClick={()=>onToggle(p)}><span/></button></>
          :<><span className="ext-state"><LockKeyhole size={15}/>{t('Intégré')}</span><SlidersHorizontal className="builtin-settings" size={17}/></>}
        {configurable&&<button className="icon plugin-configure" aria-label={t('Configurer')} title={t('Configurer')} aria-haspopup="dialog" onClick={()=>onConfigure(p)}><ChevronRight/></button>}
        {p&&<button className="icon plugin-uninstall" aria-label={t('Désinstaller ')+name} title={t('Désinstaller')} onClick={()=>confirm(p)}><Trash2 size={17}/></button>}
      </article>
    })}
    {removing&&<Dialog className="extension-sheet" title={t('Désinstaller ')+t(removing.name)} onClose={()=>confirm(undefined)}>
      <p>{t('Vos collections et votre progression seront conservées.')}</p>
      <button className="row remove-extension" onClick={()=>{onRemove(removing);confirm(undefined)}}><Trash2/>{t('Confirmer la désinstallation')}</button>
      <button className="secondary" onClick={()=>confirm(undefined)}>{t('Annuler')}</button>
    </Dialog>}
  </section>
}

export { installPlugin, enableInstalledPlugin } from './plugin-actions'
function PluginIcon({ plugin }: { plugin: PrimioPlugin }) {
  const [failed, setFailed] = useState<string>()
  if (plugin.icon && failed !== plugin.icon) return <span className="plugin-art" aria-hidden="true"><img src={plugin.icon} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(plugin.icon)} /></span>
  if (plugin.theme) return <span className="plugin-art plugin-theme-art" aria-hidden="true" style={{ background: plugin.theme.background, borderColor: plugin.theme.accent }}>
    <span style={{ background: plugin.theme.surface }}><Play size={20} style={{ color: plugin.theme.accent }} /></span>
  </span>
  const Icon = plugin.watchOrder ? Clapperboard : plugin.sources ? Play : plugin.layout ? Bookmark : plugin.accessibility || plugin.spoilers ? Eye : Puzzle
  return <span className="plugin-art" aria-hidden="true"><Icon /></span>
}
export function PluginStore({
  installed,
  onInstall,
  onToggle,
  onRemove,
}: {
  installed: PrimioPlugin[]
  onInstall: (p: PrimioPlugin) => void
  onToggle: (p: PrimioPlugin) => void
  onRemove: (p: PrimioPlugin) => void
}) {
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('all')
  const marketplace = useMarketplace()
  const available = marketplace.entries.map(entry => {
    const current = installed.find(plugin => plugin.id === entry.manifest.id)
    // An offline bundled catalog must never offer to downgrade an installed plugin.
    return current && comparePluginVersions(current.version, entry.manifest.version) >= 0 ? current : entry.manifest
  })
  const list = [
    ...available,
    ...installed.filter((p) => !available.some((s) => s.id === p.id)),
  ].filter(
    (p) =>
      (category === 'all' ||
        (category === 'installed' && installed.some((i) => i.id === p.id)) ||
        p.category === category) &&
      (t(p.name) + ' ' + t(p.description)).toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  )
  return (
    <section className="plugin-store" aria-label={t('Magasin de plugins')}>
      <p className="muted">
        {t('Des extensions Primio prêtes à installer. Vous gardez le contrôle des permissions.')}
      </p>
      {marketplace.status === 'offline' && <div className="marketplace-status" role="status"><span>{t('Magasin temporairement indisponible. Le catalogue local reste accessible.')}</span><button className="secondary" onClick={marketplace.refresh}>{t('Réessayer')}</button></div>}
      {marketplace.status === 'loading' && <p className="muted" role="status">{t('Actualisation du magasin…')}</p>}
      <label className="search-box">
        <Search />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('Rechercher un plugin')}
          aria-label={t('Rechercher un plugin')}
        />
      </label>
      <div className="plugin-filters" aria-label={t('Catégories')}>
        {[
          ['all', 'Tous'],
          ['theme', 'Thèmes'],
          ['library', 'Bibliothèque'],
          ['sources', 'Sources'],
          ['accessibility', 'Accessibilité'],
          ['installed', 'Installés'],
        ].map(([id, label]) => (
          <button key={id} aria-pressed={category === id} onClick={() => setCategory(id)}>
            {t(label)}
          </button>
        ))}
      </div>
      <div className="plugin-store-list">
        {list.map((p) => {
          const existing = installed.find((i) => i.id === p.id),
            enabled = existing?.enabled !== false
          const badges = marketplace.entries.find(entry => entry.manifest === p ||
            (entry.manifest.id === p.id && entry.manifest.version === p.version &&
            entry.manifest.name === p.name && entry.manifest.author === p.author))
          return (
            <article key={p.id} className="store-entry">
              {p.theme ? (
                <div
                  className={'theme-swatch' + (p.theme.material === 'neumorphic' ? ' theme-swatch-neo' : '')}
                  aria-hidden="true"
                  style={{
                    background: p.theme.background,
                    color: p.theme.text,
                    borderColor: p.theme.accent,
                  }}
                >
                  {p.theme.material === 'neumorphic' ? <>
                    <span className="theme-swatch-play" style={{color:p.theme.accent, background:p.theme.surface, boxShadow:`4px 4px 8px ${p.theme.shadowDark}, -4px -4px 8px ${p.theme.shadowLight}`}}><Play /></span>
                    <span className="theme-swatch-track" style={{boxShadow:`inset 2px 2px 3px ${p.theme.shadowDark}, inset -2px -2px 3px ${p.theme.shadowLight}`}}><i style={{background:p.theme.accent}} /></span>
                  </> : <>
                    <span style={{ background: p.theme.surface }} />
                    <span style={{ background: p.theme.accent }} />
                    <span style={{ background: p.theme.muted }} />
                  </>}
                </div>
              ) : <PluginIcon plugin={p} />}
              <div className="store-copy">
                <div className="plugin-title">
                  <h3>{t(p.name)}</h3>
                  {badges && <div className="plugin-badges">
                    {badges.official && <span className="official"><Check size={12}/>{t('Officiel')}</span>}
                    {badges.featured && <span>{t('Mis en avant')}</span>}
                  </div>}
                </div>
                <p>{t(p.description)}</p>
                <small>
                  {p.author} · {p.version}
                </small>
              </div>
              <div className="store-actions">
                {existing && existing.version === p.version ? (
                  <>
                    <button
                      className="secondary"
                      aria-pressed={enabled}
                      onClick={() => onToggle(existing)}
                    >
                      {enabled ? <Check size={16} /> : null}
                      {t(enabled ? 'Activé' : 'Activer')}
                    </button>
                    <button
                      className="icon"
                      aria-label={t('Désinstaller ') + t(p.name)}
                      onClick={() => onRemove(p)}
                    >
                      <Trash2 size={18} />
                    </button>
                  </>
                ) : (
                  <button className="secondary" onClick={() => onInstall(p)}>
                    <Download size={16} />
                    {t(existing ? 'Mettre à jour' : 'Installer')}
                  </button>
                )}
              </div>
            </article>
          )
        })}
      </div>
      {!list.length && <p role="status">{t('Aucun plugin ne correspond à votre recherche.')}</p>}
    </section>
  )
}
