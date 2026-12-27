import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolvePage, sites, linkFor } from './sites.mjs'

const examples = [
  ['www.imdb.com/title/tt1234567/', 'movie', 'tt1234567'],
  ['www.themoviedb.org/tv/124-something?language=fr', 'series'],
  ['www.allocine.fr/film/fichefilm_gen_cfilm=428.html', 'movie'],
  ['www.allocine.fr/series/ficheserie_gen_cserie=1029.html', 'series'],
  ['www.senscritique.com/film/arrival/391263', 'movie'],
  ['letterboxd.com/film/arrival-2016/', 'movie'],
  ['www.rottentomatoes.com/m/arrival', 'movie'],
  ['www.metacritic.com/tv/arcane/', 'series'],
  ['myanimelist.net/anime/5114/Fullmetal_Alchemist_Brotherhood', 'anime', 'mal:5114'],
  ['anilist.co/anime/12345/Example', 'anime'],
  ['kitsu.app/anime/monster', 'anime'],
  ['www.anime-planet.com/anime/monster', 'anime'],
  ['www.nautiljon.com/animes/monster.html', 'anime'],
  ['thetvdb.com/series/monster', 'series'],
  ['trakt.tv/shows/monster', 'series'],
  ['www.betaseries.com/fr/serie/monster', 'series'],
  ['www.tvmaze.com/shows/123/monster', 'series'],
  ['www.justwatch.com/fr/film/mon-film', 'movie'],
  ['www.filmaffinity.com/es/film527856.html', 'movie'],
  ['www.critikat.com/actualite-cine/critique/mon-film/', 'movie'],
]
const hosts = new Set(sites.map((s) => s[0].replace(/^www\.|^m\./, '')))
for (const [example, type, id] of examples) {
  const u = new URL('https://' + example)
  hosts.delete(u.hostname.replace(/^www\.|^m\./, ''))
  assert.deepEqual(resolvePage(u), { type, id }, example)
}
assert.equal(hosts.size, 0)
for (const name of [
  'https://www.imdb.com/title/tt1234567/reviews',
  'https://www.imdb.com.invalid/title/tt1234567/',
  'https://anilist.co/user/account',
  'http://letterboxd.com/film/a/',
  'https://myanimelist.net/anime/42/title/characters',
  'https://www.allocine.fr/film/',
]) {
  assert.equal(resolvePage(new URL(name)), null)
}
assert.equal(linkFor(null, 'Name', '2024'), null)
const dir = resolve(process.argv[2] || fileURLToPath(new URL('./dist', import.meta.url)))
const require = createRequire(new URL('../client/package.json', import.meta.url))
const { chromium, firefox } = require('playwright')
for (const engine of ['chrome', 'firefox']) {
  const location = resolve(dir, engine)
  const manifest = JSON.parse(await readFile(resolve(location, 'manifest.json'), 'utf8'))
  assert.equal(manifest.permissions, undefined)
  assert.equal(manifest.host_permissions, undefined)
  assert.ok(
    manifest.content_scripts[0].matches.every(
      (pattern) => pattern.startsWith('https://') && !pattern.startsWith('https://*'),
    ),
  )
  const native = engine === 'chrome'
  const context = native
    ? await chromium.launchPersistentContext('', {
        channel: 'chromium',
        headless: true,
        args: ['--disable-extensions-except=' + location, '--load-extension=' + location],
      })
    : await (await firefox.launch()).newContext()
  try {
    await context.route('**/*', (route) =>
      route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<html><head><script type="application/ld+json">{"@type":"Movie","datePublished":"2001-02-13"}</script></head><body><main><h1>À venir &amp; cinéma</h1></main></body></html>',
      }),
    )
    const page = await context.newPage()
    page.setDefaultTimeout(3000)
    if (!native) {
      // Firefox's isolated content script gets the i18n binding from the add-on runtime.
      await page.addInitScript(() => {
        globalThis.chrome = { i18n: { getMessage: () => 'Add to Primio' } }
      })
    }
    const check = async (path) => {
      await page.goto('https://' + path)
      if (!native) await page.addScriptTag({ path: resolve(location, 'content.js') })
    }
    const a = page.locator('[data-primio-collection] a')
    for (const [example, type, id] of examples) {
      await check(example)
      await a.waitFor()
      assert.equal(await a.count(), 1)
      const href = new URL(await a.getAttribute('href'))
      assert.equal(href.protocol, 'primio:')
      assert.equal(href.hostname, 'collect')
      assert.equal(href.searchParams.get('type'), type)
      assert.equal(href.searchParams.get('id'), id || null)
      assert.equal(href.searchParams.get('year'), '2001')
      assert.equal(href.searchParams.get('name'), 'À venir & cinéma')
      assert.equal(href.searchParams.has('url'), false)
    }
    const headers = [
      [
        'www.allocine.fr/film/fichefilm_gen_cfilm%3D143692.html',
        '<main><div class="breadcrumb"><h1>Exemple de Camille</h1></div><div class="titlebar-page"><div class="titlebar-title">Exemple</div></div></main>',
      ],
      [
        'letterboxd.com/film/exemple/',
        '<h1 class="site-logo">Letterboxd</h1><h1 class="primaryname"><span class="name">Exemple</span></h1>',
      ],
      [
        'www.themoviedb.org/movie/123-exemple',
        '<div class="title"><h2><a>Exemple</a> (2011)</h2></div>',
      ],
      [
        'www.critikat.com/actualite-cine/critique/exemple/',
        '<div hidden><h3 class="film-title">Mobile</h3></div><h3 class="film-title">Exemple</h3>',
      ],
    ]
    for (const [site, body] of headers) {
      await page.route('https://' + site, (r) =>
        r.fulfill({ contentType: 'text/html; charset=utf-8', body }),
      )
      await check(site)
      await a.waitFor()
      assert.equal(new URL(await a.getAttribute('href')).searchParams.get('name'), 'Exemple', site)
      assert.equal(await a.count(), 1)
    }
    const wrong = 'www.senscritique.com/film/name/1234'
    await page.route('https://' + wrong, (r) =>
      r.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<link rel="canonical" href="https://www.senscritique.com/jeu/name/1234"><h1>Name</h1>',
      }),
    )
    await check(wrong)
    await a.waitFor({ state: 'detached' })
    await check('anilist.co/anime/991/Film')
    await a.waitFor()
    await page.evaluate(() => {
      history.pushState(null, '', '/anime/100/Another')
      document.querySelector('h1').textContent = 'Another'
    })
    await page.waitForFunction(() =>
      document
        .querySelector('[data-primio-collection]')
        ?.shadowRoot?.querySelector('a')
        ?.href?.includes('name=Another'),
    )
    await page.evaluate(() => {
      history.pushState(null, '', '/user/self')
      document.querySelector('h1').textContent = 'Private'
    })
    await a.waitFor({ state: 'detached' })
    console.log(
      engine,
      examples.length,
      'title fixtures + SPA OK',
      native ? 'packaged extension' : 'content script',
    )
  } finally {
    if (native) await context.close()
    else await context.browser().close()
  }
}
