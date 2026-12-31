import { api } from './platform'
import type { Room } from './watch-party'

const latency=new Map<string,{ms:number;at:number}>()
export async function partyRequest(token:string,action:string,fields:object){
  const before=performance.now()
  const code=(fields as {code?:string}).code
  const previous=code&&latency.get(code)
  const rtt=previous&&before-previous.at<15000?previous.ms:undefined
  const room=await api<Room>('/account/party','POST',{action,protocol:3,...fields,rtt},token)
  const at=performance.now()
  if(room.code){
    if(latency.size>=24)latency.clear()
    latency.set(room.code,{ms:Math.min(10000,Math.max(1,Math.round(at-before))),at})
  }else if(code&&action==='leave')latency.delete(code)
  return room
}
