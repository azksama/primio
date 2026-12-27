import { it, expect, vi } from 'vitest'
import { readSecure, writeSecure } from './platform'
import { accountOwner, changeLocal, loadLocal, localOwner } from './local-scope'
import { markLogout, finishLogout, restoreLocalState, removeLocalData } from './restore-state'
import { detailSlot } from './detail-cache'
import { setCatalogScope, flushPages, catalogSlot } from './catalog-cache'
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: vi.fn() }))

const account = 'tester@example.invalid'
const first = JSON.stringify([account, 'main'])
const second = JSON.stringify([account, 'second'])
const other = JSON.stringify(['another@example.invalid', 'main'])
const owner = accountOwner(account)
const film = { name: 'Local film', type: 'movie', id: 'local:1', description: 'Original synopsis' }
const snapshot = (profile: string) =>
  JSON.stringify([profile, 'fr', ['https://example.invalid/configuration'], []])

it('removes only the requested profile, all of its cache variants and reciprocal links', async () => {
  const keys = [first, second, other]
  for (const key of keys) {
    await changeLocal('familyRules', key, () => ({ duos: [{ partner: 'main' }] }))
    await changeLocal('libraryBin', key, () => ['local item'])
    await changeLocal('profileTools', JSON.stringify(['episodes', key]), () => ['guide'])
    await changeLocal('homeSnapshot', snapshot(key), () => ({ catalogue: [], rows: [] }))
    const slot = await detailSlot([], film, JSON.stringify([key, 'fr']))
    await slot.save(film)
    setCatalogScope(snapshot(key))
    catalogSlot('page', false)?.save([film])
    await flushPages()
  }
  setCatalogScope()
  expect(localOwner(snapshot(first))).toEqual(localOwner(first))
  expect(await readSecure('catalogPages')).not.toMatch(/configuration|tester@/)
  expect(await readSecure('libraryBin')).not.toContain(account)
  const pending = changeLocal('sourceHealth', first, () => ['last event'])
  await removeLocalData(accountOwner(account.toUpperCase()), 'main')
  await pending
  expect(await loadLocal('sourceHealth', first)).toBeUndefined()
  for (const key of keys) {
    const removed = key === first
    expect(await loadLocal('libraryBin', key)).toEqual(removed ? undefined : ['local item'])
    expect(await loadLocal('profileTools', JSON.stringify(['episodes', key]))).toEqual(
      removed ? undefined : ['guide'],
    )
    expect(await loadLocal('homeSnapshot', snapshot(key))).toEqual(
      removed ? undefined : { catalogue: [], rows: [] },
    )
    const slot = await detailSlot([], film, JSON.stringify([key, 'fr']))
    expect(!!(await slot.read())).toBe(!removed)
    setCatalogScope(snapshot(key))
    expect(!!(await catalogSlot('page', false)?.read())).toBe(!removed)
  }
  setCatalogScope()
  expect(await loadLocal('familyRules', first)).toBeUndefined()
  expect(await loadLocal('familyRules', second)).toEqual({ duos: [] })
  expect(await loadLocal('familyRules', other)).toEqual({ duos: [{ partner: 'main' }] })
})

it('preserves profile data on ordinary logout and resumes local erasure only after account deletion', async () => {
  for (const key of [first, second, other])
    await changeLocal('searchHistory', key, () => ['history'])
  await markLogout('fr')
  await finishLogout('fr')
  expect(await loadLocal('searchHistory', first)).toEqual(['history'])
  await markLogout('fr', writeSecure, owner)
  await expect(
    finishLogout(
      'fr',
      async (k, v) => {
        if (k === 'searchHistory') throw Error('interrupted cleanup')
        return writeSecure(k, v)
      },
      owner,
    ),
  ).rejects.toThrow('interrupted cleanup')
  expect(await readSecure('session')).not.toContain(account)
  expect(JSON.parse((await readSecure('session'))!)).toMatchObject({
    token: '',
    pendingLogout: true,
    removedOwner: owner,
  })
  const request = vi.fn()
  const restored = await restoreLocalState(readSecure, writeSecure, request)
  expect(request).not.toHaveBeenCalled()
  expect(restored.session.token).toBe('')
  expect(await loadLocal('searchHistory', first)).toBeUndefined()
  expect(await loadLocal('searchHistory', second)).toBeUndefined()
  expect(await loadLocal('searchHistory', other)).toEqual(['history'])
  expect(JSON.parse((await readSecure('session'))!).removedOwner).toBeUndefined()
  await expect(removeLocalData(accountOwner('local'))).rejects.toThrow()
})
