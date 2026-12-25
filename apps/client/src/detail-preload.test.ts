import { describe, expect, it, vi } from 'vitest'
import { createDetailPreloader } from './detail-preload'
import type { Meta } from './types'

const movie = (id: string): Meta => ({
  id,
  type: 'movie',
  name: `Movie ${id}`,
  description: `Synopsis for ${id}`,
  background: `https://images.example/${id}.jpg`,
  metadataStatus: 'loaded',
})

describe('detail-preload', () => {
  it('preloads detail sheets, warms artwork, and returns them synchronously on consume', async () => {
    const onClear = vi.fn()
    const onWarm = vi.fn()
    const preloader = createDetailPreloader({ onClear, onWarm })
    const full = movie('m1')

    preloader.enqueue('movie:m1', async () => full)
    await vi.waitFor(() => expect(preloader.size()).toBe(1))

    expect(onWarm).toHaveBeenCalledWith(full)
    expect(preloader.consume('movie:m1')).toEqual({ ready: full })

    preloader.clear()
    expect(preloader.size()).toBe(0)
    expect(onClear).toHaveBeenCalledTimes(1)
    expect(preloader.consume('movie:m1')).toEqual({})
  })

  it('lets a consumed in-flight preload complete even after clear() invalidates other preloads', async () => {
    const onClear = vi.fn()
    const preloader = createDetailPreloader({ maxConcurrent: 2, onClear, onWarm: vi.fn() })
    let resolveFirst!: (m: Meta) => void
    let resolveSecond!: (m: Meta) => void
    let firstAlive!: () => boolean
    let secondAlive!: () => boolean

    preloader.enqueue('movie:1', (alive) => {
      firstAlive = alive
      return new Promise((r) => {
        resolveFirst = r
      })
    })
    preloader.enqueue('movie:2', (alive) => {
      secondAlive = alive
      return new Promise((r) => {
        resolveSecond = r
      })
    })

    const consumed = preloader.consume('movie:1')
    expect(consumed.pending).toBeDefined()

    preloader.clear()
    expect(onClear).toHaveBeenCalledTimes(1)
    expect(firstAlive()).toBe(true)
    expect(secondAlive()).toBe(false)

    resolveFirst(movie('1'))
    resolveSecond(movie('2'))

    await expect(consumed.pending).resolves.toMatchObject({ id: '1' })
    // Neither entry is stored back into the cleared cache.
    expect(preloader.size()).toBe(0)
  })

  it('drops off-screen queued items via unqueue and prioritizes newest visible items (LIFO)', async () => {
    const started: string[] = []
    let releaseFirst!: () => void
    const preloader = createDetailPreloader({ maxConcurrent: 1, onClear: vi.fn(), onWarm: vi.fn() })

    preloader.enqueue('movie:1', () => {
      started.push('1')
      return new Promise((r) => {
        releaseFirst = () => r(movie('1'))
      })
    })
    preloader.enqueue('movie:2', async () => {
      started.push('2')
      return movie('2')
    })
    preloader.enqueue('movie:3', async () => {
      started.push('3')
      return movie('3')
    })
    preloader.unqueue('movie:2')

    releaseFirst()
    await vi.waitFor(() => expect(preloader.pendingCount()).toBe(0))
    expect(started).toEqual(['1', '3'])
    expect(preloader.peek('movie:2')).toBeUndefined()
    expect(preloader.peek('movie:3')).toBeDefined()
  })
})
