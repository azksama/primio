import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync, crc32 } from 'node:zlib'
import { sites } from './sites.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const base = resolve(process.argv[2] || resolve(root, 'dist'))
const version = process.argv[3] || '1.9.0.1'
if (!/^\d{1,5}(\.\d{1,5}){2,3}$/.test(version)) throw Error('Invalid version')
function archive(entries) {
  let offset = 0
  const files = [],
    index = []
  const le = (n, size = 4) => {
    const b = Buffer.alloc(size)
    b.writeUIntLE(n, 0, size)
    return b
  }
  for (const [key, value] of entries) {
    const name = Buffer.from(key),
      body = Buffer.from(value),
      packed = deflateRawSync(body, { level: 9 })
    const meta = Buffer.concat([
      le(20, 2),
      le(0, 2),
      le(8, 2),
      le(0, 2),
      le(33, 2),
      le(crc32(body)),
      le(packed.length),
      le(body.length),
      le(name.length, 2),
      le(0, 2),
    ])
    const file = Buffer.concat([le(0x04034b50), meta, name, packed])
    files.push(file)
    index.push(Buffer.concat([le(0x02014b50), le(20, 2), meta, Buffer.alloc(10), le(offset), name]))
    offset += file.length
  }
  const directory = Buffer.concat(index)
  return Buffer.concat([
    ...files,
    directory,
    le(0x06054b50),
    le(0),
    le(files.length, 2),
    le(files.length, 2),
    le(directory.length),
    le(offset),
    le(0, 2),
  ])
}
const asset = async (file) => readFile(resolve(root, file), 'utf8')
const matcher = (await asset('sites.mjs')).replace(/^export /gm, '')
const mark = (await asset('../client/public/brand/mark.svg')).match(/ d="([^"]+)"/)[1]
const code =
  "(()=>{'use strict';\n" +
  matcher +
  '\n' +
  (await asset('button.js')).replace('__PRIMIO_MARK__', mark) +
  '\n})()'
const locales = {
  fr: [
    'Ajouter à Primio',
    'Ajoutez un film, une série ou un anime à une collection depuis sa fiche. Confirmez le titre et le profil dans Primio.',
  ],
  en: [
    'Add to Primio',
    'Save a movie, series or anime from its page. Confirm the title and profile in Primio.',
  ],
  de: [
    'Zu Primio hinzufügen',
    'Filme, Serien und Anime direkt von der Titelseite hinzufügen. Titel und Profil in Primio bestätigen.',
  ],
  es: [
    'Añadir a Primio',
    'Guarda películas, series y anime desde su ficha. Confirma el título y el perfil en Primio.',
  ],
  pt_BR: [
    'Adicionar ao Primio',
    'Salve um filme, série ou anime pela página do título. Confirme o título e o perfil no Primio.',
  ],
  ja: [
    'Primio に追加',
    '映画、ドラマ、アニメのページから保存し、Primio で作品とプロフィールを確認します。',
  ],
  zh_CN: [
    '添加到 Primio',
    '在电影、剧集和动漫的详情页中添加作品，然后在 Primio 中确认片名及个人资料。',
  ],
  zh_TW: ['新增至 Primio', '從電影、影集或動畫的頁面新增作品，並在 Primio 中確認片名及使用者。'],
}
for (const browser of ['chrome', 'firefox']) {
  const dest = resolve(base, browser)
  const icons = { 32: '32x32.png', 64: '64x64.png', 128: '128x128.png' }
  const manifest = {
    manifest_version: 3,
    name: 'Primio · Collections',
    version,
    description: '__MSG_description__',
    default_locale: 'en',
    icons,
    content_scripts: [
      {
        matches: [...new Set(sites.map(([host, path]) => 'https://' + host + path))],
        js: ['content.js'],
        run_at: 'document_idle',
        all_frames: false,
      },
    ],
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko_android: { strict_min_version: '142.0' },
            gecko: {
              id: 'collections@primio.azks.fr',
              strict_min_version: '140.0',
              data_collection_permissions: { required: ['websiteContent'] },
            },
          },
        }
      : {}),
  }
  const items = [
    ['manifest.json', JSON.stringify(manifest, null, 2)],
    ['content.js', code],
  ]
  for (const icon of Object.values(icons))
    items.push([icon, await readFile(resolve(root, '../client/src-tauri/icons', icon))])
  for (const [lang, [message, desc]] of Object.entries(locales)) {
    items.push([
      '_locales/' + lang + '/messages.json',
      JSON.stringify({ action: { message }, description: { message: desc } }),
    ])
  }
  for (const [name, data] of items) {
    const file = resolve(dest, name)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, data)
  }
  const output = resolve(base, 'Primio-Collections-' + version + '-' + browser + '.zip')
  await writeFile(output, archive(items))
  console.log(output)
}
