import { describe, expect, it } from 'vitest'
import { pendingCrashReport, type Diagnostic } from './diagnostics'

const notice = 'ResizeObserver loop completed with undelivered notifications.'
const entry = (time: number, detail: string, kind = 'javascript'): Diagnostic =>
  ({ id: String(time), time, kind, detail })

describe('startup crash reports', () => {
  it('leaves old resize notices available for manual diagnosis without a crash prompt', async () => {
    const log = [1, 2, 3].map(time => entry(time, notice))
    expect(await pendingCrashReport('', log, null)).toBeNull()
    expect(log.map(item => item.detail)).toEqual([notice, notice, notice])
  })

  it('retains the three most recent errors even when layout notices follow them', async () => {
    const log = [
      entry(1, 'older'), entry(2, 'newer'), entry(3, 'native', 'crash'), entry(4, 'last'),
      entry(5, notice), entry(6, notice), entry(7, notice),
    ]
    const result = await pendingCrashReport('System', log, null)
    expect(result?.detail).toBe('System\n\n2 · javascript\nnewer\n\n3 · crash\nnative\n\n4 · javascript\nlast')
    expect(await pendingCrashReport('System', log, result!.id)).toBeNull()
    expect(await pendingCrashReport('System', [...log, entry(8, 'another')], result!.id)).not.toBeNull()
  })

  it('never drops a native report or a different exception mentioning ResizeObserver', async () => {
    const result = await pendingCrashReport('Native failure', [entry(1, notice)], null)
    expect(result?.detail).toBe('Native failure')
    expect((await pendingCrashReport('', [entry(2, notice, 'crash')], null))?.detail).toContain(notice)
    const error = 'TypeError: ' + notice
    expect((await pendingCrashReport('', [entry(3, error)], null))?.detail).toContain(error)
  })

  it('honors a decision made before the layout notice was excluded', async () => {
    const prior = '1 · javascript\nChallenge\n\n2 · javascript\n' + notice
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(prior))
    const reviewed = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')
    const log = [entry(1, 'Challenge'), entry(2, notice)]
    expect(await pendingCrashReport('', log, reviewed)).toBeNull()
  })
})
