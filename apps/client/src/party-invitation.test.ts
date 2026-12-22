import { expect, it } from 'vitest'
import { parseDeepLink } from './deeplinks'
import { partyCode, circleCode, formatCode } from './invitation'

it('normalizes short session and permanent room codes without changing invitations', () => {
  for (const raw of ['AbCd-23EF', 'abcd 23ef', '  abcd23ef  ']) {
    expect(partyCode(raw)).toBe('ABCD23EF')
    expect(circleCode(raw)).toBeUndefined()
    expect(formatCode(raw)).toBe('ABCD-23EF')
  }
  expect(circleCode('2abc-34de')).toBe('2ABC34DE')
  expect(partyCode('2abc-34de')).toBeUndefined()
  for (const raw of ['abcd-23e', 'AbcD-23EF5', '0000-OOOO', '2A1I-34DE', 'ABCD/23EF']) {
    expect(partyCode(raw)).toBeUndefined()
    expect(circleCode(raw)).toBeUndefined()
  }
  const link = 'https://primio.azks.fr/watch#circle-AbCdEf_0-1234567abcdefgh'
  expect(formatCode(link)).toBe(link)
  expect(circleCode(link)).toBe('AbCdEf_0-1234567abcdefgh')
  expect(circleCode(link + '?suffix')).toBeUndefined()
})

it('keeps permanent circle links distinct from live sessions', () => {
  const code = 'AbCdEf_0-1234567abcdefgh'
  const link = 'primio://circle/' + code
  expect(parseDeepLink(link)).toEqual({kind:'circle',code})
  expect(partyCode(link)).toBeUndefined()
  for (const bad of [link + '?extra', link + '#no', link + '/', link.slice(0,-1), link + '1'])
    expect(() => parseDeepLink(bad)).toThrow()
})

it('accepts a Primio invitation without permitting another host, path or query',()=>{
  const code='AbCdEf_0-1234567'
  const deep='primio://party/'+code
  expect(parseDeepLink(deep)).toEqual({kind:'party',code})
  for(const value of [code,deep,'https://primio.azks.fr/watch#'+code])
    expect(partyCode(value)).toBe(code)
  for(const value of [deep+'?x=1',deep+'#extra',deep+'/',deep+'a',deep.slice(0,-1),'https://other.invalid/watch#'+code]){
    expect(partyCode(value)).toBeUndefined()
    expect(()=>parseDeepLink(value)).toThrow()
  }
})
