import { useEffect, useRef } from 'react'
import { changeLocal, loadLocal } from './local-scope'
import { reminderId, type LiveData } from './live-guide'

const time = (x: number) =>
  new Date(x).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

export function LiveReminders({ scope, notify }: { scope: string; notify: (s: string) => void }) {
  const ref = useRef(notify)
  ref.current = notify
  useEffect(() => {
    let timer: number | undefined,
      revision = 0
    async function check() {
      const seq = ++revision
      clearTimeout(timer)
      const data = await loadLocal<LiveData>('liveChannels', scope)
      if (seq !== revision || !data?.reminders.length) return
      const selected = new Set(data.reminders)
      const now = Date.now(),
        reminders = data.programmes.filter((p) => selected.has(reminderId(p)))
      const due = reminders.filter((p) => p.start <= now + 120000)
      if (due.length) {
        const channels = new Map(data.channels.map(c => [c.id, c.name]))
        const labels = due
          .filter((p) => p.end > now)
          .map(
            (p) =>
              channels.get(p.channel) +
              ' · ' +
              p.name +
              ' · ' +
              time(p.start),
          )
        if (labels.length) ref.current(labels.join(' / '))
        const ids = new Set(due.map(reminderId))
        await changeLocal<LiveData>(
          'liveChannels',
          scope,
          (d) => d && { ...d, reminders: d.reminders.filter((x) => !ids.has(x)) },
        )
        if (seq !== revision) return
        window.dispatchEvent(new Event('live-reminded'))
      }
      const next = reminders.find((p) => p.start > now + 120000)
      if (next) timer = window.setTimeout(schedule, Math.min(2147483647, next.start - now - 120000))
    }
    const schedule = () => void check().catch(() => {})
    schedule()
    window.addEventListener('live-updated', schedule)
    window.addEventListener('focus', schedule)
    return () => {
      revision++
      clearTimeout(timer)
      window.removeEventListener('live-updated', schedule)
      window.removeEventListener('focus', schedule)
    }
  }, [scope])
  return null
}
