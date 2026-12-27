import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { prepareDiscoveryFixtures } from './discovery.mjs'

// Serve cwd's compiled client. This also lets us run the same probe against
// a separate checkout without a dev server, account or remote provider.
export async function withLocalClient(run) {
  const root = resolve('apps/client')
  const require = createRequire(resolve(root, 'package.json'))
  const { chromium } = require('@playwright/test')
  const { preview } = await import(pathToFileURL(require.resolve('vite')))
  const server = await preview({
    root,
    configFile: false,
    ...(process.env.PRIMIO_BENCHMARK_DIST ? { build: { outDir: resolve(process.env.PRIMIO_BENCHMARK_DIST) } } : {}),
    preview: { host: '127.0.0.1', port: 0 },
  })
  let browser
  try {
    browser = await chromium.launch()
    const url = server.resolvedUrls.local[0]
    const newPage = async (options, fixtures) => {
      const page = await browser.newPage(options)
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.route('**/*', (route) =>
        route.request().url().startsWith(url) ? route.continue() : route.abort(),
      )
      await prepareDiscoveryFixtures(page, fixtures)
      return { page, errors }
    }
    await run({ url, newPage, version: browser.version() })
  } finally {
    await browser?.close()
    await server.close()
  }
}
