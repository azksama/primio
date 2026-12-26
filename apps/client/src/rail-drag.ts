const rails = '.episode-list, .poster-rail, .continue-grid, .related-titles, .episode-ranges, .cast-list, .season-list, .hero-pagination'

// Let touch use the WebView's momentum and scroll chaining. Capture the
// mouse only after intent is clear, so a press still activates its card.
export function installRailDrag() {
  let drag: { rail: HTMLElement; id: number; x: number; y: number; start: number; moved: boolean } | undefined
  let suppress: HTMLElement | undefined
  function finish() {
    if (!drag) return
    const { rail, moved, id } = drag
    drag = undefined
    if (rail.hasPointerCapture(id)) rail.releasePointerCapture(id)
    delete rail.dataset.dragging
    if (moved) suppress = rail
  }
  window.addEventListener('pointerdown', e => {
    finish()
    suppress = undefined
    if (e.pointerType !== 'mouse' || e.button !== 0 || !(e.target instanceof Element)) return
    const rail = e.target.closest<HTMLElement>(rails)
    if (!rail || rail.scrollWidth <= rail.clientWidth + 1 || e.target.closest('input,select,textarea,[role=slider]')) return
    drag = { rail, id: e.pointerId, x: e.clientX, y: e.clientY, start: rail.scrollLeft, moved: false }
  }, true)
  window.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return
    const dx = e.clientX - drag.x
    if (!drag.moved) {
      if (Math.abs(dx) < 6) return
      if (Math.abs(e.clientY - drag.y) > Math.abs(dx) || !drag.rail.isConnected) return finish()
      drag.rail.setPointerCapture(e.pointerId)
      drag.moved = true
      drag.rail.dataset.dragging = 'true'
    }
    drag.rail.scrollLeft = drag.start - dx
    e.preventDefault()
  }, true)
  for (const event of ['pointerup','pointercancel','lostpointercapture'] as const) {
    window.addEventListener(event, e => { if (drag?.id === e.pointerId) finish() }, true)
  }
  window.addEventListener('blur', finish)
  window.addEventListener('dragstart', e => { if (drag) e.preventDefault() }, true)
  window.addEventListener('click', e => {
    if (suppress && e.detail && e.target instanceof Node && suppress.contains(e.target)) {
      e.preventDefault()
      e.stopImmediatePropagation()
      suppress = undefined
    }
  }, true)
}
