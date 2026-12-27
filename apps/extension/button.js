// Appended to the site matcher by build.mjs. Content scripts run in an isolated world.
if (window.top === window) {
  const host = document.createElement('span')
  host.setAttribute('data-primio-collection', '')
  const root = host.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = [
    ':host{all:initial!important;display:inline-flex!important;vertical-align:middle!important;margin:10px 12px 10px 0!important;position:relative!important;z-index:2!important}',
    'a{box-sizing:border-box;display:inline-flex;align-items:center;gap:10px;padding:0 17px;min-height:42px;border-radius:26px;font:650 15px/1.2 system-ui,sans-serif;letter-spacing:-.25px;white-space:nowrap;color:#fafafa;background:#111419;border:1px solid #ffffff27;text-decoration:none;box-shadow:0 3px 12px #080a0b26;transition:background .16s ease}',
    'a:hover{background:#24272d}a:focus-visible{outline:3px solid #ffce58;outline-offset:3px}',
    'a:after{content:"+";font:400 21px/1 system-ui;color:#ffce58}',
    'svg{width:19px;height:19px;flex-shrink:0}',
  ].join('')
  const link = document.createElement('a')
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 36 36')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('fill', '#ffce58')
  path.setAttribute('d', '__PRIMIO_MARK__')
  svg.append(path)
  const label = document.createTextNode(chrome.i18n.getMessage('action') || 'Ajouter à Primio')
  link.append(svg, label)
  root.append(style, link)

  // A generic heading can be the site logo, breadcrumb or a second layout for mobile.
  const preferred = {
    'www.allocine.fr': '.titlebar-page .titlebar-title, .titlebar-title-xl',
    'letterboxd.com': 'h1.primaryname, h1.headline-1, h1.filmtitle',
    'www.themoviedb.org': '.title h2',
    'www.critikat.com': 'h3.film-title',
    'myanimelist.net': 'h1.title-name',
    'www.imdb.com': '[data-testid="hero__pageTitle"]',
    'anilist.co': '.header .content h1, .header-wrap h1',
    'www.rottentomatoes.com': '#media-hero-label',
    'www.filmaffinity.com': '#main-title',
  }[location.hostname]
  function titleHeading() {
    if (preferred) {
      const nodes = [...document.querySelectorAll(preferred)]
      if (nodes.length)
        return nodes.length === 1
          ? nodes[0]
          : nodes.find((n) => n.getClientRects().length) || nodes[0]
    }
    return document.querySelector(
      'main h1:not(.site-logo):not(.breadcrumb *), h1:not(.site-logo):not(.breadcrumb *), .movie-title',
    )
  }
  function details() {
    const page = resolvePage(new URL(location.href))
    if (!page) return
    if (location.hostname === 'www.senscritique.com') {
      // Numeric ids can resolve to books or games even under a /film/ alias.
      const canonical = document.querySelector('link[rel="canonical"]')?.href
      if (canonical) {
        try {
          const ref = new URL(canonical)
          if (
            ref.hostname !== location.hostname ||
            resolvePage(ref)?.type !== page.type ||
            ref.pathname.split('/').filter(Boolean).at(-1) !==
              location.pathname.split('/').filter(Boolean).at(-1)
          )
            return
        } catch {
          return
        }
      }
      if (/ - (?:Jeu vidéo|Livre|BD|Album|Morceau|Musique)\b/i.test(document.title)) return
    }
    const heading = titleHeading()
    if (!heading) return
    const title = (
      heading.querySelector('[itemprop="name"],.name,.hero__primary-text,strong,.title a') ||
      heading
    ).textContent.trim()
    const clean = title.replace(/\s*\(((?:18|19|20)\d{2})(?:\s*[–-].*)?\)\s*$/, '').trim()
    const objectType = document.querySelector('meta[property="og:type"]')?.content
    let type = objectType === 'video.tv_show' ? 'TVSeries' : undefined
    let year = title.match(/\(((?:18|19|20)\d{2})/)?.[1]
    if (!year && ['letterboxd.com', 'www.themoviedb.org'].includes(location.hostname))
      year = document.title.match(/\(((?:18|19|20)\d{2})\)/)?.[1]
    if (!year && location.hostname === 'www.allocine.fr')
      year = document.title.match(/(?:Film|Série TV) ((?:18|19|20)\d{2})/)?.[1]
    for (const script of [...document.querySelectorAll('script[type="application/ld+json"]')].slice(
      0,
      8,
    )) {
      const body = script.textContent
      if (body.length > 300000) continue
      try {
        const data = JSON.parse(body)
        const records = Array.isArray(data)
          ? data
          : Array.isArray(data?.['@graph'])
            ? data['@graph']
            : [data]
        const record = records
          .slice(0, 32)
          .find((row) => ['Movie', 'TVSeries', 'TVMiniSeries'].includes(row?.['@type']))
        if (record) {
          type = record['@type']
          year = String(record.datePublished || record.startDate || '').slice(0, 4) || year
          break
        }
      } catch {
        /* malformed data on a host page is optional */
      }
    }
    const href = linkFor(page, clean, year, type)
    if (!href) return
    return { href, anchor: heading.closest('a,button,h1,h2,h3') || heading, heading }
  }
  let previousPath = location.pathname
  let watching = false,
    currentHeading
  function sync() {
    const data = details()
    previousPath = location.pathname
    watching = Boolean(data || resolvePage(new URL(location.href)))
    currentHeading = data?.heading
    if (!data) {
      host.remove()
      return
    }
    if (link.getAttribute('href') !== data.href) link.setAttribute('href', data.href)
    if (!host.isConnected || data.anchor.nextSibling !== host) data.anchor.after(host)
  }
  link.addEventListener('click', (event) => {
    event.stopPropagation()
    const data = details()
    if (!event.isTrusted || !data || link.getAttribute('href') !== data.href) {
      event.preventDefault()
      sync()
    }
  })
  let timer = 0
  function schedule() {
    if (timer) return
    timer = setTimeout(() => {
      timer = 0
      sync()
    }, 100)
  }
  new MutationObserver((records) => {
    if (previousPath !== location.pathname) {
      schedule()
      return
    }
    if (!watching || timer) return
    if (
      !host.isConnected ||
      !currentHeading?.isConnected ||
      records.some(
        (r) =>
          currentHeading.contains(r.target) ||
          (r.type === 'childList' && r.target === host.parentElement),
      )
    )
      schedule()
  }).observe(document.body, { childList: true, subtree: true, characterData: true })
  if (location.hostname === 'www.critikat.com') addEventListener('resize', schedule)
  addEventListener('popstate', schedule)
  addEventListener('pageshow', schedule)
  sync()
}
