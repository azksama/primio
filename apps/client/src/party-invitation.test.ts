import { expect, it } from 'vitest'
import { parseDeepLink } from './deeplinks'
import { partyCode } from './watch-party'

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
