import type { PrimioPlugin } from '@primio/sdk'

export function installPlugin(list: PrimioPlugin[], candidate: PrimioPlugin) {
  return [
    ...list
      .filter((p) => p.id !== candidate.id)
      .map((p) => (candidate.theme && p.theme ? { ...p, enabled: false } : p)),
    { ...candidate, enabled: true },
  ]
}

export function enableInstalledPlugin(list: PrimioPlugin[], candidate: PrimioPlugin) {
  return list.map(p => p.id === candidate.id ? { ...p, enabled:true } : candidate.theme && p.theme ? { ...p, enabled:false } : p)
}
