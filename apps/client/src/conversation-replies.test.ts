import { describe, expect, it } from 'vitest'
import { indexTitles, localTitle, preferredVoice, replyBlocks, spokenReply } from './conversation-replies'

describe('chat recommendations', () => {
  it('handles the original plain list and the numbered title format without losing prose', () => {
    const text = 'Un conseil ?\n\n1. Tulsa King — La série mère.\n2. **The Gentlemen** (2024) — Pour son humour.\n\nAutre chose ?'
    expect(replyBlocks(text)).toEqual([
      'Un conseil ?',
      { order:1, title:'Tulsa King', reason:'La série mère.' },
      { order:2, title:'The Gentlemen', year:'2024', reason:'Pour son humour.' },
      'Autre chose ?',
    ])
    expect(spokenReply(text)).toBe('Un conseil ?\nTulsa King. La série mère.\nThe Gentlemen. Pour son humour.\nAutre chose ?')
  })

  it('never promotes model links or HTML into catalog actions', () => {
    for (const raw of ['Texte simple', '1. [Titre](https://test.invalid) — raison','1. <iframe> — raison','1. https://test.invalid — test']) {
      expect(replyBlocks(raw)).toEqual([raw])
    }
  })

  it('requires an unambiguous title and respects the release year', () => {
    const a = {name:'Shōgun', type:'series', id:'first', releaseInfo:'1980'}
    const b = {...a, id:'second', releaseInfo:'2024–',poster:'local.jpg'}
    const pick = {title:'Shogun',reason:'',order:1}
    const index = indexTitles([a,b,b])
    expect(localTitle(index,pick)).toBeUndefined()
    expect(localTitle(index,{...pick,year:'1999'})).toBeUndefined()
    expect(localTitle(index,{...pick,year:'2024'})).toEqual(b)
    expect(localTitle(index,{...pick,title:'Shogun 2'})).toBeUndefined()
  })

  it('prefers a natural installed voice without switching language', () => {
    const voice = (name:string,lang:string,localService=true) => ({name,lang,localService} as SpeechSynthesisVoice)
    const installed = voice('French Premium','fr-FR')
    const all = [voice('Natural','en-US'),voice('Natural','fr-FR',false),voice('Basic','fr-FR'),installed]
    expect(preferredVoice(all,'fr')).toBe(installed)
    expect(preferredVoice(all,'ja')).toBeUndefined()
  })
})
