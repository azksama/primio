import type { Addon, Meta, Progress } from './types'
import { streams, type StreamResults } from './addons'
import { detailMembers } from './anime-seasons'
import { isWatched } from './progress'

export function shouldPrepare(meta: Meta, library: Meta[], progress: Progress[]) {
  const members = detailMembers(meta)
  if (library.some(m => members.some(item => m.id === item.id && m.type === item.type))) return true
  return progress.some(p => p.position > 0 && members.some(m => m.id === p.id && m.type === p.type)
    && (meta.type !== 'movie' || !isWatched(p)))
}

// One short-lived lookup for the visible title. The caller creates a new
// instance when the profile or addon list changes. No media or disk access.
export function sourcePreloader(addons: Addon[]) {
  type Update = (value: StreamResults) => void
  type Lookup = {
    key: string; at: number; ttl:number; latest?: StreamResults; notify?: Update
    controller:AbortController; result: Promise<StreamResults>
  }
  let pending: Lookup | undefined
  let active:AbortController|undefined
  function cancel(){active?.abort();active=undefined}
  function clear(){pending?.controller.abort();pending=undefined}
  function prepare(type: string, id: string, ttl=60_000, keepPartial=false) {
    const key = JSON.stringify([type, id])
    if (pending?.key === key && Date.now() - pending.at < pending.ttl) return pending.result
    clear()
    const controller=new AbortController()
    const slot: Lookup = {
      controller,
      key, ttl, at: Date.now(),
      result: Promise.resolve().then(() => streams(addons, type, id, result => {
        if(controller.signal.aborted)return
        slot.latest = result
        slot.notify?.(result)
      },controller.signal)),
    }
    pending = slot
    void slot.result.then(result => {
      if (pending === slot && (!result.items.length || (result.failed && !keepPartial))) pending = undefined
    }).catch(() => { if (pending === slot) pending = undefined })
    return slot.result
  }
  function consume(type: string, id: string, notify: Update) {
    cancel()
    const slot = pending
    pending = undefined
    if (!slot || slot.key !== JSON.stringify([type, id]) || Date.now() - slot.at >= slot.ttl){
      slot?.controller.abort()
      active=new AbortController()
      return streams(addons,type,id,notify,active.signal)
    }
    active=slot.controller
    slot.notify = notify
    if (slot.latest) notify(slot.latest)
    return slot.result
  }
  return { prepare, consume, clear, cancel }
}
