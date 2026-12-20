import { pluginSchema } from '@primio/sdk'
import { retiredThemeIds } from '@primio/sdk/catalog'
import { readSecure } from './platform'
import { normalizeState } from './preferences'

// Read and parse the complete snapshot before enabling persistence. A failed
// read must never replace the user's stored library with initial empty state.
export async function restoreLocalState(read = readSecure) {
  const [saved, session, installed, onboarded] = await Promise.all(
    ['state', 'session', 'plugins', 'onboarding'].map(key => read(key)),
  )
  const state = saved ? normalizeState(JSON.parse(saved)) : undefined
  const parsedSession = session ? JSON.parse(session) : {}
  if (!parsedSession || typeof parsedSession !== 'object' || Array.isArray(parsedSession) ||
      parsedSession.token !== undefined && typeof parsedSession.token !== 'string' ||
      parsedSession.email !== undefined && typeof parsedSession.email !== 'string')
    throw Error('Invalid local session')
  const plugins = installed ? JSON.parse(installed) : []
  if (!Array.isArray(plugins)) throw Error('Invalid local plugins')
  const parsed = plugins.map(plugin => pluginSchema.parse(plugin)).filter(p => !retiredThemeIds.includes(p.id))
  const upgrade = parsed.some(p => p.id === 'primio.star-wars' && p.author === 'Primio' && p.version === '1.0.0')
    ? (await import('./plugin-store')).upgradeStorePlugin : undefined
  return {
    state,
    session: {
      token: parsedSession.token ?? '',
      email: parsedSession.email ?? '',
      version: Number.isSafeInteger(parsedSession.version) && parsedSession.version >= 0 ? parsedSession.version : 0,
    },
    plugins: upgrade ? parsed.map(upgrade) : parsed,
    onboarding: onboarded !== 'done',
  }
}
