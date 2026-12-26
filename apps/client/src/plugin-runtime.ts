// Loaded only when a plugin is installed or being reviewed. Keep validation
// and permission checks in the SDK for both restored and imported manifests.
import { pluginSchema } from '@primio/sdk'
import { retiredThemeIds } from '@primio/sdk/catalog'
import { t } from './i18n'
export { activatePlugin, rankSources } from '@primio/sdk'

export function availablePlugin(input: unknown) {
  const plugin = pluginSchema.parse(input)
  if (retiredThemeIds.includes(plugin.id)) throw Error(t('Ce plugin n’est plus disponible.'))
  return plugin
}

export function parseInstalled(plugins: unknown[]) {
  return plugins.map(plugin => pluginSchema.parse(plugin)).filter(p => !retiredThemeIds.includes(p.id))
}
