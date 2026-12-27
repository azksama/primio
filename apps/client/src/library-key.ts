import type { Meta } from './types'

export const collectionKey = (item: Pick<Meta, 'type' | 'id'>) =>
  JSON.stringify([item.type, item.id])

// Same limits as the profile sync contract, including entries restored from disk.
export const libraryLimit = 2000
export const collectionLimit = 50
export const collectionNameLimit = 60
export const validTitle = (m:Meta) => !!m.id && m.id.length <= 256 && !!m.type && m.type.length <= 50
  && collectionKey(m).length <= 320 && m.name.trim().length > 0 && m.name.length <= 500
  && (m.poster?.length ?? 0) <= 4096
