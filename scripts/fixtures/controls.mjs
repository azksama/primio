import assert from 'node:assert/strict'

// Check the rendered targets, including the triggers before a dialog opens.
export async function checkControls(controls, { sameRow = false, min = 44 } = {}) {
  await controls.first().waitFor()
  const boxes = await controls.evaluateAll(elements => elements.map(el => {
    const rect = el.getBoundingClientRect()
    return {
      name: el.getAttribute('aria-label') || el.innerText.trim() || el.title,
      left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
      width: rect.width, height: rect.height, viewport: innerWidth,
      overflow: el.scrollWidth - el.clientWidth,
    }
  }))
  for (const [i, box] of boxes.entries()) {
    const label = JSON.stringify(box)
    assert.ok(box.name && !box.name.includes('[object Object]'), label)
    assert.ok(box.left >= -1 && box.right <= box.viewport + 1 && box.overflow <= 1, label)
    assert.ok(box.height <= 84, 'Check label wrapping: ' + label)
    assert.ok(box.width >= min - 0.5 && box.height >= min - 0.5, label)
    for (const prev of boxes.slice(0, i)) {
      if (sameRow)
        assert.ok(Math.abs((prev.top+prev.bottom-box.top-box.bottom)/2) < 3, label)
      assert.ok(prev.right <= box.left+0.5 || box.right <= prev.left+0.5 ||
        prev.bottom <= box.top+0.5 || box.bottom <= prev.top+0.5, label)
    }
  }
}
