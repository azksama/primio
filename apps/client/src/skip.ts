import { episodeOrigin } from './anime-seasons'
import { json } from './addons'
import { createIntroSkipper } from '@primio/intro-skipper'
export { validSegments } from '@primio/intro-skipper'
const skipper = createIntroSkipper(json)
export const skipSegments = (...[meta, id, settings]: Parameters<typeof skipper.resolve>) => skipper.resolve(episodeOrigin(meta, id), id, settings)
