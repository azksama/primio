import { describe, expect, it } from 'vitest'
import { createState } from './preferences'
import { rate } from './profile-media'
import { express, hiddenByProfile, negatives, rankForProfile } from './taste'
import { universes } from './universes'
import { profileContext, suggestions } from './conversation'
import { mayQueue } from './smart-downloads'
import { compatible } from './source-recovery'
import type { Meta, Progress, UserState } from './types'
import type { OfflineItem } from './downloads'

const film: Meta={type:'movie',id:'1',name:'Northbound',genres:['Drama'],cast:['Alix']}
const sequel: Meta={...film,id:'2',name:'Northbound II'}
const show: Meta={type:'series',id:'3',name:'Between'}
const seen=(m:Meta):Progress=>({...m,videoId:'episode',position:50,duration:50,watched:true,updatedAt:10})

describe('Private, scoped discovery',()=>{
  it('only uses the current profile, strips non-title data and supports explicit taste over ratings',()=>{
    const s:UserState=rate(rate(createState(),sequel,1),film,9)
    s.profiles.push({...s.profiles[0],id:'other',progress:[seen({...film,name:'Secret'})]})
    s.progress=[seen({...film,poster:'https://example.test/a'}),seen({...show,name:'https://example.test/b'})]
    s.settings=express(s.settings,film,false)
    const rows=profileContext(s,[])
    expect(rows.filter(r=>r.section===4).map(r=>r.title).sort()).toEqual([film.name,sequel.name])
    expect(rows.some(r=>r.section===2)).toBe(false)
    expect(rows.some(r=>r.section===1&&r.title===film.name)).toBe(true)
    expect(JSON.stringify(rows)).not.toMatch(/https|Secret/)
    expect(JSON.stringify(suggestions(rows))).not.toContain('Northbound')
    expect(express(s.settings,film,false).opinions).toEqual([])
  })
  it('bounds each category and avoids duplicate title signals for multiple episodes',()=>{
    const s=createState()
    s.progress=Array.from({length:50},(_,i)=>seen({...film,id:String(i),name:'Series '+i}))
    s.progress.unshift({...s.progress[0],videoId:'other'})
    const rows=profileContext(s,[]).filter(r=>r.section===0)
    expect(rows).toHaveLength(12)
    expect(new Set(rows.map(r=>r.title)).size).toBe(12)
  })
  it('applies explicit exclusions consistently across titles, translated genres and franchises',()=>{
    const s=createState()
    expect(hiddenByProfile(film,new Set(negatives(express(s.settings,film,false))))).toBe(true)
    for(const key of ['@genre:drama','@actor:alix','@saga:northbound','movie:2']){
      expect(hiddenByProfile({...sequel,genres:['Drame']},new Set([key]))).toBe(true)
      expect(hiddenByProfile(show,new Set([key]))).toBe(false)
    }
  })
  it('groups known franchises, respects exclusions and never mutates manual collections',()=>{
    const s=createState()
    expect(universes(s,[sequel,film],[])).toEqual([])
    s.library=[film]
    const before=JSON.stringify(s)
    expect(universes(s,[sequel,film,sequel],[])[0].items).toEqual([film,sequel])
    expect(JSON.stringify(s)).toEqual(before)
    s.settings.dismissedRecommendations=['movie:2']
    expect(universes(s,[sequel],[])).toEqual([])
  })
  it('prioritizes liked signals, avoids watched titles and defers repeated franchises',()=>{
    const other={...show,genres:['Comedy']}
    const comedy={...other,id:'c',name:'Comedy'}
    const repeat={...sequel,id:'3',name:'Northbound III'}
    const ranked=rankForProfile([comedy,sequel,repeat,film],[film,other],'similar',[seen(film)],express(createState().settings,film,true))
    expect(ranked.map(r=>r.meta)).toEqual([sequel,comedy,repeat])
    expect(ranked[0].evidence[0].seed).toBe(film)
  })
})
describe('Playback continuity',()=>{
  it('rejects a different edition or missing language on failover',()=>{
    const first={name:'Extended',title:'Audio: French'}
    expect(compatible(first,{...first,title:'Audio: English'})).toBe(false)
    expect(compatible(first,{...first,name:'Theatrical'})).toBe(false)
    expect(compatible(first,{...first,title:'Audio: French English'})).toBe(true)
  })
  it('does not double queue, skip to another series, or cross profile boundaries',()=>{
    const queued={meta:{profileId:'main',accountId:'me',meta:show,videoId:'episode'}} as OfflineItem
    const test=(m:Meta,history:Progress[],list:OfflineItem[]=[])=>mayQueue(m,'episode','main','me',history,list)
    expect(test(show,[],[queued])).toBe(false)
    expect(test(show,[],[{...queued,meta:{...queued.meta,profileId:'other'}}])).toBe(true)
    expect(test(show,[seen(show)])).toBe(false)
    expect(test(show,[seen({...show,id:'another'})])).toBe(true)
    expect(test(film,[])).toBe(false)
    expect(test({...show,shuffleEpisode:true},[])).toBe(false)
  })
})
