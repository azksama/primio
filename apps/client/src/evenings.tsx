import { useEffect, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { CalendarClock } from 'lucide-react'
import { api } from './platform'
import { locale, t } from './i18n'

export type Evening = {
  id: string
  circle: string
  circleId: string
  title: string
  startsAt: number
  attending: boolean | null
}

const lead = 15 * 60_000
export function reminders(events: Evening[], now: number) {
  return events.filter(event => event.attending === true && event.startsAt > now)
    .sort((a,b) => a.startsAt - b.startsAt)
    .slice(0, 400)
    .map(event => ({
      id: event.id,
      title: event.circle,
      body: new Date(event.startsAt).toLocaleTimeString(locale(), {hour:'2-digit', minute:'2-digit'}) + ' · ' + event.title,
      at: event.startsAt - lead,
      until: event.startsAt,
    }))
}

// Keep a separate schedule from episode announcements. The native worker
// checks the signed-in account before it displays a reminder.
let pending = Promise.resolve()
function schedule(account: string, entries: ReturnType<typeof reminders>) {
  if (!isTauri()) return
  const data = JSON.stringify({kind:'evenings', account, entries})
  pending = pending.then(() => invoke<void>('notification_config', {data})).catch(() => {})
}

export function useEvenings(ready: boolean, token: string, email: string, active: boolean, panel: boolean, language: string) {
  const [agenda,setAgenda] = useState<{account:string; events:Evening[]}>()
  useEffect(() => {
    if (!ready) return
    if (!token) {
      setAgenda(undefined)
      schedule('', [])
      return
    }
    if (!active) return
    let cancelled = false
    let busy = false
    let last = ''
    async function refresh() {
      if (busy || document.hidden) return
      busy = true
      try {
        const { events } = await api<{events: Evening[]}>('/account/circles','POST',{action:'agenda'},token)
        if (cancelled || !Array.isArray(events)) return
        const current = events.filter(e => e.attending !== false && e.startsAt > Date.now() - 3_600_000)
        const serialized = JSON.stringify(current)
        if (last !== serialized) {
          last = serialized
          setAgenda({account:email, events:current})
          schedule(email, reminders(current, Date.now()))
        }
      } catch {
        // A temporary network failure must not discard an offline reminder.
      } finally { busy = false }
    }
    void refresh()
    const timer = setInterval(refresh, 60_000)
    window.addEventListener('focus', refresh)
    window.addEventListener('primio-agenda',refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      cancelled = true
      clearInterval(timer)
      window.removeEventListener('focus',refresh)
      window.removeEventListener('primio-agenda',refresh)
      document.removeEventListener('visibilitychange',refresh)
    }
  },[ready, token, email, active, panel, language])
  return active && token && email && agenda?.account === email ? agenda.events : []
}

export function EveningInvitations({items,open}:{items:Evening[];open:(circleId:string)=>void}) {
  if (!items.length) return null
  return <section className="evenings">
    <h2>{t('Soirées entre amis')}</h2>
    {items.map(item => <button className="settings-link glass" key={item.id} onClick={()=>open(item.circleId)}>
      <CalendarClock/>
      <span><strong>{item.title}</strong>
      <small>{item.circle} · {new Date(item.startsAt).toLocaleString(locale(), {dateStyle:'medium',timeStyle:'short'})}</small>
      <small>{item.attending ? t('Participation confirmée') : t('Répondre à l’invitation')}</small></span>
    </button>)}
  </section>
}
