import { allowMotion } from './motion'
import { isAndroid } from './platform'

function pulse(duration: number) {
  try {
    if (!isAndroid() || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function')
      return
    if (!allowMotion()) return
    navigator.vibrate(duration)
  } catch {
    /* Haptics are best-effort and must never interrupt navigation or playback. */
  }
}

export const hapticLight = () => pulse(10)
export const hapticMedium = () => pulse(18)
export const hapticSelect = () => pulse(8)
