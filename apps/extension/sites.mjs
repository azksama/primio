// Deliberately no access to accounts, review forms, embeds, or arbitrary web pages.
// The manifest and the in-page matcher are built from the same table.
export const sites = [
  ['www.imdb.com', '/title/tt*', /^\/title\/(tt\d{5,12})\/?$/, 'movie'],
  ['m.imdb.com', '/title/tt*', /^\/title\/(tt\d{5,12})\/?$/, 'movie'],
  ['www.themoviedb.org', '/movie/*', /^\/movie\/\d+(?:-[^/]+)?\/?$/, 'movie'],
  ['www.themoviedb.org', '/tv/*', /^\/tv\/\d+(?:-[^/]+)?\/?$/, 'series'],
  ['www.allocine.fr', '/film/*', /^\/film\/fichefilm_gen_cfilm(?:=|%3[Dd])\d+\.html$/, 'movie'],
  [
    'www.allocine.fr',
    '/series/*',
    /^\/series\/ficheserie_gen_cserie(?:=|%3[Dd])\d+\.html$/,
    'series',
  ],
  ['www.senscritique.com', '/film/*', /^\/film\/[^/]+\/\d+\/?$/, 'movie'],
  ['www.senscritique.com', '/serie/*', /^\/serie\/[^/]+\/\d+\/?$/, 'series'],
  ['letterboxd.com', '/film/*', /^\/film\/[^/]+\/?$/, 'movie'],
  ['www.rottentomatoes.com', '/m/*', /^\/m\/[^/]+\/?$/, 'movie'],
  ['www.rottentomatoes.com', '/tv/*', /^\/tv\/[^/]+\/?$/, 'series'],
  ['www.metacritic.com', '/movie/*', /^\/movie\/[^/]+\/?$/, 'movie'],
  ['www.metacritic.com', '/tv/*', /^\/tv\/[^/]+\/?$/, 'series'],
  ['myanimelist.net', '/anime/*', /^\/anime\/(\d+)(?:\/[^/]+)?\/?$/, 'anime'],
  ['anilist.co', '/*', /^\/anime\/\d+(?:\/[^/]+)?\/?$/, 'anime'],
  ['kitsu.app', '/*', /^\/anime\/[^/]+\/?$/, 'anime'],
  ['www.anime-planet.com', '/anime/*', /^\/anime\/[^/]+\/?$/, 'anime'],
  ['www.nautiljon.com', '/animes/*', /^\/animes\/[^/]+\.html$/, 'anime'],
  ['www.thetvdb.com', '/series/*', /^\/series\/[^/]+\/?$/, 'series'],
  ['thetvdb.com', '/series/*', /^\/series\/[^/]+\/?$/, 'series'],
  ['trakt.tv', '/movies/*', /^\/movies\/[^/]+\/?$/, 'movie'],
  ['trakt.tv', '/shows/*', /^\/shows\/[^/]+\/?$/, 'series'],
  ['www.betaseries.com', '/*', /^\/(?:[a-z]{2}\/)?(?:show|serie)\/[^/]+\/?$/, 'series'],
  ['www.betaseries.com', '/*', /^\/(?:[a-z]{2}\/)?(?:movie|film)\/[^/]+\/?$/, 'movie'],
  ['www.tvmaze.com', '/shows/*', /^\/shows\/\d+\/[^/]+\/?$/, 'series'],
  ['www.justwatch.com', '/*', /^\/[a-z]{2}\/(?:film|movie)\/[^/]+\/?$/, 'movie'],
  ['www.justwatch.com', '/*', /^\/[a-z]{2}\/(?:serie|tv-show|series)\/[^/]+\/?$/, 'series'],
  ['www.filmaffinity.com', '/*', /^\/[a-z]{2}\/film\d+\.html$/, 'movie'],
  [
    'www.critikat.com',
    '/actualite-cine/critique/*',
    /^\/actualite-cine\/critique\/[^/]+\/?$/,
    'movie',
  ],
]

export function resolvePage(url, routes = sites) {
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null
  for (const [host, , path, type] of routes) {
    if (host !== url.hostname) continue
    const match = path.exec(url.pathname)
    if (!match) continue
    const id = host.endsWith('.imdb.com')
      ? match[1]
      : host === 'myanimelist.net' && /^[1-9]\d{0,7}$/.test(match[1])
        ? 'mal:' + match[1]
        : undefined
    return { type, id }
  }
  return null
}

export function linkFor(page, title, year, type) {
  const name = String(title ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 150)
  if (!page || !name) return null
  const kind =
    page.type === 'anime'
      ? 'anime'
      : /^TV(?:Series|MiniSeries|Show)$/.test(type)
        ? 'series'
        : page.type
  const params = new URLSearchParams({ name, type: kind })
  if (page.id) params.set('id', page.id)
  if (/^(?:18|19|20)\d{2}$/.test(year)) params.set('year', year)
  return 'primio://collect?' + params
}
