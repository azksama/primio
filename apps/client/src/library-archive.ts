import { changeLocal } from './local-scope'
import type { UserState, Collection, Progress } from './types'
type Payload =
  | { kind: 'collection'; value: Collection }
  | { kind: 'title'; value: UserState['library'][number]; groups: string[] }
  | { kind: 'history'; value: Progress }
export type Deleted = Payload & { uid: string; at: number }
export const day = 86400000
export const liveBin = (items: Deleted[] | undefined, now = Date.now()) =>
  Array.isArray(items) ? items.filter((v) => v?.value && v.at > now - day * 30) : []
export function archive(scope: string, payload: Payload) {
  return changeLocal<Deleted[]>('libraryBin', scope, (rows) =>
    [{ ...payload, uid: crypto.randomUUID(), at: Date.now() }, ...liveBin(rows)].slice(0, 200),
  )
}
