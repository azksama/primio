import { expect, it } from 'vitest'
import { reminders } from './evenings'
it('schedules one 15-minute reminder only for each confirmed upcoming event', () => {
  const now = 1800000000000
  const event = {id:'one',circle:'Friends',circleId:'a',title:'Film',attending:true,startsAt: now+1200000}
  const entries = reminders([event, {...event,id:'two',startsAt:now+60000}, {...event,id:'no',attending:false},
    {...event,id:'undecided',attending:null}, {...event,id:'past',startsAt:now}], now)
  expect(entries.map(e=>e.id)).toEqual(['two','one'])
  expect(entries[1].at).toBe(now + 300000)
  expect(entries[1].until).toBe(event.startsAt)
  expect(entries[0].at).toBeLessThan(now)
  expect(entries[0]).not.toHaveProperty('circleId')
})
