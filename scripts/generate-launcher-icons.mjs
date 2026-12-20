// Compile the original vector at each device size. Run from the repository root.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { chromium } from '../apps/client/node_modules/@playwright/test/index.mjs'

const source = readFileSync('apps/client/public/brand/mark.svg', 'utf8')
const path = source.match(/ d="([^"]+)"/)[1]
const color = source.match(/fill="([^"]+)"/)[1]
const root = 'apps/client/src-tauri/'
const windows = root + 'icons/'
const resources = [windows + 'android/', root + 'gen/android/app/src/main/res/']
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const render = async (size, profile = 'desktop') => {
    const data = await page.evaluate(({ size, profile, path, color }) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
      const ctx = canvas.getContext('2d')
      const foreground = profile === 'foreground'
      if (!foreground) {
        ctx.fillStyle = '#0B0E12'
        ctx.beginPath()
        ctx.roundRect(0, 0, size, size, size * (profile === 'round' ? 0.5 : 0.22))
        ctx.fill()
      }
      const scale = size * (foreground ? 1.4 / 108 : profile === 'desktop' ? 0.75 / 36 : 1.4 / 72)
      const left = size / 2 - 14 * scale
      ctx.translate(size <= 48 ? Math.round(left) - 2 * scale : left - 2 * scale, size / 2 - 18 * scale)
      ctx.scale(scale, scale)
      ctx.fillStyle = color
      ctx.fill(new Path2D(path))
      return canvas.toDataURL('image/png').split(',')[1]
    }, { size, profile, path, color })
    return Buffer.from(data, 'base64')
  }
  // tauri-codegen 2.6.3 also decodes entry zero for the running window.
  const sizes = [64, 16, 20, 24, 28, 30, 32, 36, 40, 44, 48, 56, 72, 80, 96, 128, 256]
  const header = Buffer.alloc(6 + sizes.length * 16)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  const frames = []
  let offset = header.length
  for (const [i, size] of sizes.entries()) {
    const png = await render(size)
    const p = 6 + i * 16
    header[p] = header[p + 1] = size % 256
    header.writeUInt16LE(1, p + 4)
    header.writeUInt16LE(32, p + 6)
    header.writeUInt32LE(png.length, p + 8)
    header.writeUInt32LE(offset, p + 12)
    frames.push(png)
    offset += png.length
    if ([32, 64, 128, 256].includes(size))
      writeFileSync(windows + (size === 256 ? '128x128@2x' : size + 'x' + size) + '.png', png)
  }
  writeFileSync(windows + 'icon.ico', Buffer.concat([header, ...frames]))
  writeFileSync(windows + 'icon.png', await render(512))
  const vector = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
    <!-- The farthest point of the mark is inside the 33dp safe radius. -->
    <group android:translateX="31.6" android:translateY="28.8"
        android:scaleX="1.4" android:scaleY="1.4">
        <path android:fillColor="${color}" android:pathData="${path}"/>
    </group>
</vector>
`
  for (const res of resources) {
    mkdirSync(res + 'drawable', { recursive: true })
    writeFileSync(res + 'drawable/primio_launcher_foreground.xml', vector)
    for (const name of ['ic_launcher', 'ic_launcher_round']) {
      const file = res + 'mipmap-anydpi-v26/' + name + '.xml'
      writeFileSync(file, readFileSync(file, 'utf8').replace('@mipmap/ic_launcher_foreground', '@drawable/primio_launcher_foreground'))
    }
  }
  for (const [density, factor] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
    for (const [suffix, profile] of [['', 'legacy'], ['_round', 'round'], ['_foreground', 'foreground']]) {
      const png = await render(factor * (suffix === '_foreground' ? 108 : 48), profile)
      for (const res of resources) writeFileSync(res + 'mipmap-' + density + '/ic_launcher' + suffix + '.png', png)
    }
  }
} finally { await browser.close() }
