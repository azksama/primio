import { api, readSecure, writeSecure } from './platform'
import { removeProfileEntries } from './local-scope'
import { removeDetailPages } from './detail-cache'
import { createState, snapshotState } from './preferences'
import { appLanguages } from './i18n'
import { readRevision, readSnapshot } from './state-validation'
import type { UserState } from './types'

const signedOut = { token: '', email: '', version: 0 }

type Session = typeof signedOut

function validSession(session: Session) {
  return typeof session?.token === 'string' && session.token.trim() &&
    typeof session.email === 'string' && session.email.trim() &&
    Number.isSafeInteger(session.version) && session.version >= 0
}

// Stage an existing account in the encrypted sync baseline first. Before the
// marker the guest snapshot remains authoritative. Afterwards startup can
// complete the exact local writes without repeating authentication.
export async function stageLogin(session: Session, state: UserState, write = writeSecure) {
  if (!validSession(session)) throw Error('Invalid local session')
  const account = session.email.trim().toLowerCase()
  await write('accountSync', JSON.stringify({ account, state: snapshotState(state) }))
  await write('session', JSON.stringify({ ...signedOut, pendingLogin: session }))
}

export async function finishLogin(session: Session, state: UserState, write = writeSecure) {
  await write('state', JSON.stringify(snapshotState(state)))
  await write('onboarding', 'done')
  await write('session', JSON.stringify(session))
}

export async function removeLocalData(owner:string,profile?:string,read=readSecure,write=writeSecure){
  const keep=await removeProfileEntries(owner,profile,read,write)
  await removeDetailPages(keep,read,write)
}

export function markLogout(uiLanguage: string, write = writeSecure, removedOwner?:string) {
  return write('session', JSON.stringify({ ...signedOut, pendingLogout: true, uiLanguage, removedOwner }))
}

// An interrupted sign-out only repeats local cleanup. Keep the empty session
// marker durable until the last write succeeds, including across restarts.
export async function finishLogout(uiLanguage: string, write = writeSecure, removedOwner?:string,read=readSecure) {
  if(removedOwner!==undefined)await removeLocalData(removedOwner,undefined,read,write)
  const next = createState()
  next.settings.uiLanguage = appLanguages.find(([id]) => id === uiLanguage)?.[0] ?? 'en'
  await write('accountSync', '')
  await write('state', JSON.stringify(snapshotState(next)))
  await write('onboarding', '')
  await write('session', JSON.stringify(signedOut))
  return next
}

// Read and parse the complete snapshot before enabling persistence. A failed
// read must never replace the user's stored library with initial empty state.
export async function restoreLocalState(read = readSecure, write = writeSecure, request = api) {
  const session = await read('session')
  let parsedSession = session ? JSON.parse(session) : {}
  if (!parsedSession || typeof parsedSession !== 'object' || Array.isArray(parsedSession) ||
      parsedSession.token !== undefined && typeof parsedSession.token !== 'string' ||
      parsedSession.email !== undefined && typeof parsedSession.email !== 'string')
    throw Error('Invalid local session')
  if (parsedSession.pendingLogin !== undefined) {
    const next = parsedSession.pendingLogin
    if (parsedSession.token !== '' || parsedSession.email !== '' || parsedSession.version !== 0 ||
        parsedSession.pendingLogout !== undefined || !validSession(next))
      throw Error('Invalid local session')
    const staged = JSON.parse(await read('accountSync') ?? 'null')
    if (staged?.account !== next.email.trim().toLowerCase()) throw Error('Invalid sync baseline')
    parsedSession = { token: next.token, email: next.email, version: next.version }
    await finishLogin(parsedSession, readSnapshot(staged.state), write)
  } else if (parsedSession.pendingLogout === true) {
    if (parsedSession.token !== '' || parsedSession.email !== '' || parsedSession.version !== 0 ||
        typeof parsedSession.uiLanguage !== 'string')
      throw Error('Invalid local session')
    await finishLogout(parsedSession.uiLanguage, write,parsedSession.removedOwner,read)
  }
  const [saved, installed, onboarded] = await Promise.all(
    ['state', 'plugins', 'onboarding'].map(key => read(key)),
  )
  let state = saved === null ? undefined : readSnapshot(JSON.parse(saved))
  const plugins = installed ? JSON.parse(installed) : []
  if (!Array.isArray(plugins)) throw Error('Invalid local plugins')
  const parsed = plugins.length ? (await import('./plugin-runtime')).parseInstalled(plugins) : []
  const upgrade = parsed.some(p => p.id === 'primio.star-wars' && p.author === 'Primio' && p.version === '1.0.0')
    ? (await import('./plugin-store')).upgradeStorePlugin : undefined
  // A session that outlived its file must not start a sync with an empty
  // profile. Recover only from a complete, validated account read.
  if (!state && parsedSession.token) {
    const remote = readRevision(await request<{ version: number; state: UserState | null }>(
      '/account/sync', 'GET', undefined, parsedSession.token,
    ))
    if (!remote.state) throw Error('Missing local and remote state')
    state = remote.state
    parsedSession.version = remote.version
  }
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
