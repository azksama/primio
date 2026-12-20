import { describe, expect, it } from 'vitest'
import { groupAnimeCards, mergeSeasons, episodeOrigin, expandSeasons } from './anime-seasons'
import { nextBroadcast } from './episode-order'
import { episodeQueue, watchVideoId } from './episodes'
import type { Meta, Progress } from './types'

const member = (id: string, name: string): Meta => ({
  type:'anime', id:'kitsu:'+id, name,
  videos:[{id:id+':1',season:1,episode:1,title:'Pilot'}],
})
const first=member('101','Arc'), second=member('202','Arc 2nd Season')
describe('Anime season identity', () => {
  it('combines explicit seasons while retaining the actual episode and segment identifiers', async () => {
    const cards=groupAnimeCards([second,first])
    expect(cards.map(m=>m.id)).toEqual([first.id])
    const show=(await expandSeasons([],cards[0],first,[],()=>true))!
    expect(show.videos?.map(v=>[v.id,v.season])).toEqual([['101:1',1],['202:1',2]])
    expect(episodeOrigin(show,'202:1').id).toBe(second.id)
    expect(episodeQueue(show,'101:1').nextVideoId).toBe('202:1')
    const old = {...second,videoId:'202:1',position:3,duration:20,updatedAt:10} as Progress
    expect(watchVideoId(show,[old])).toBe('202:1')
    expect(second.videos?.[0].season).toBe(1)
    expect(await expandSeasons([],cards[0],first,[],()=>false)).toBeUndefined()
  })
  it.each(['Arc S2','Arc - Saison 2','Arc 第2期','Arc Season 2','Arc (Season 2)'])('recognizes %s',name=>{
    expect(groupAnimeCards([first,member('2',name)])).toHaveLength(1)
  })
  it('keeps ambiguous remakes, different providers, films and overlapping IDs separate',()=>{
    for (const extra of [member('102','Arc'),member('3','Arc Part 2'),{...second,id:'mal:444'},{...second,type:'movie'}]) {
      expect(groupAnimeCards([first,extra])).toHaveLength(2)
    }
    expect(groupAnimeCards([first,member('11','Arc'),second])).toHaveLength(3)
    expect(mergeSeasons([first,{...second,videos:first.videos}])).toBeUndefined()
    expect(mergeSeasons([first,{...second,seasonCount:3}])).toBeUndefined()
  })
  it('uses the nearest confirmed episode with an explicit time zone and retires it at air time',()=>{
    const now=Date.parse('2026-10-01T10:00:00Z')
    const dates=['2026-10-01T10:01:00Z','2026-10-01T11:00:00+01:00','2026-10-02','2026-10-01T10:00:30','2026-10-01T12:00:40+02:00']
    const show={...first,videos:dates.map((released,i)=>({id:String(i),title:'',released,releaseUnconfirmed:i===0}))}
    expect(nextBroadcast(show,now)?.id).toBe('4')
    expect(nextBroadcast(show,now+40000)).toBeUndefined()
  })
})
