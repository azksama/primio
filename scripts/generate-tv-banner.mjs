// Some TV launchers decode the banner as a bitmap without a Drawable inflater.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { chromium } from '../apps/client/node_modules/@playwright/test/index.mjs'

const root = new URL('../apps/client/src-tauri/', import.meta.url)
const vector = await readFile(new URL('icons/primio_tv_banner.xml', root), 'utf8')
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  for (const [density, width] of [['mdpi', 160], ['hdpi', 240], ['xhdpi', 320], ['xxhdpi', 480], ['xxxhdpi', 640]]) {
    const data = await page.evaluate(({ vector, width }) => {
      const doc = new DOMParser().parseFromString(vector, 'application/xml')
      if (doc.querySelector('parsererror')) throw Error('Invalid TV banner')
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = width * 9 / 16
      const ctx = canvas.getContext('2d')
      ctx.scale(width / 320, width / 320)
      const attr = (node, name) => node.getAttribute('android:' + name)
      for (const path of doc.querySelectorAll('path')) {
        ctx.save()
        const group = path.closest('group')
        if (group) {
          ctx.translate(+attr(group, 'translateX'), +attr(group, 'translateY'))
          ctx.scale(+attr(group, 'scaleX'), +attr(group, 'scaleY'))
        }
        ctx.fillStyle = attr(path, 'fillColor')
        ctx.fill(new Path2D(attr(path, 'pathData')))
        ctx.restore()
      }
      return canvas.toDataURL().split(',')[1]
    }, { vector, width })
    const dir = new URL(`gen/android/app/src/main/res/mipmap-${density}/`, root)
    await mkdir(dir, { recursive: true })
    await writeFile(new URL('primio_tv_banner.png', dir), Buffer.from(data, 'base64'))
  }
} finally {
  await browser.close()
}
