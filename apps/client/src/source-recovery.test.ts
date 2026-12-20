import { describe, expect, it } from 'vitest'
import { sourceRecovery } from './source-recovery'
import type { NativeProgress } from './progress'

describe('Automatic source switching', () => {
  const first = { url: 'https://a.example/one' }
  const second = { url: 'https://b.example/two' }
  it('uses direct links once each, prevents a downgrade and limits attempts', async () => {
    const chain = sourceRecovery(first, 77, () => [
      first, { url: first.url + '#duplicate' }, { externalUrl: 'https://outside.example/' },
      { url: 'http://insecure.example/' }, { url: 'https://user@example.com/' }, { url: 'invalid' },
      second, second, { url: 'https://c.example/' }, { url: 'https://d.example/' },
    ], Promise.resolve([]))
    expect(await chain.next()).toBe(second)
    expect(await chain.next()).toEqual({ url: 'https://c.example/' })
    expect(await chain.next()).toBeUndefined()
  })
  it('includes late providers and preserves the last seek across an opening failure', async () => {
    const chain = sourceRecovery(first, 100, () => [first], Promise.resolve([first, second]))
    chain.update({ position: 72.5, duration: 300 } as NativeProgress)
    chain.update({ sourceFailed: true, position: 0, duration: 0 } as NativeProgress)
    expect(chain.position).toBe(72.5)
    expect(await chain.next()).toBe(second)
    expect(await chain.next()).toBeUndefined()
  })
})
