// Test the generated site with its deployed header policy, without probing live hosts.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { createRequire } from 'node:module'
const { chromium } = createRequire(new URL('../request/website/package.json', import.meta.url))(
  '@playwright/test',
)
const root = resolve(import.meta.dirname, '../www/public')
const production = 'https://www.npora.live'
const read = (file) => readFile(resolve(root, file), 'utf8')
const paths = [...(await read('sitemap.xml')).matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, loc]) => {
  const url = new URL(loc)
  assert.equal(url.origin, production)
  return url.pathname
})
assert.ok(paths.length >= 22 && new Set(paths).size === paths.length)
assert.ok((await read('robots.txt')).includes('Sitemap: ' + production + '/sitemap.xml'))
const headers = Object.fromEntries(
  [...(await read('_headers')).matchAll(/^ +([\w-]+): (.+)$/gm)].map(([, key, value]) => [
    key,
    value,
  ]),
)
const types = {
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.js': 'text/javascript',
  '.css': 'text/css',
}
let failedProbe = false
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  if (path === '/_status') {
    res.writeHead(failedProbe ? 503 : 200, { 'Content-Type': 'application/json' })
    return res.end(
      JSON.stringify({
        time: Date.now(),
        services: { www: 200, request: 302, vue: null, react: 503 },
      }),
    )
  }
  const file = resolve(root, '.' + path + (path.endsWith('/') ? 'index.html' : ''))
  const type = types[extname(file)]
  const data = file.startsWith(root + sep) && type && (await readFile(file).catch(() => null))
  if (!data)
    return res
      .writeHead(404, { 'Content-Type': types['.html'], ...headers })
      .end(await read('404.html'))
  res.writeHead(200, { 'Content-Type': type, ...headers }).end(data)
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const origin = 'http://127.0.0.1:' + server.address().port
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    const errors = [],
      ids = new Map(),
      anchors = new Set(),
      titles = new Set(),
      descriptions = new Set()
    page.setDefaultTimeout(5000)
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    )
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) =>
        console.error('CSP ' + e.blockedURI),
      )
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (value) => {
            window.copied = value
          },
        },
      })
    })
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (msg) => {
      if (msg.text().startsWith('CSP ')) errors.push(msg.text())
    })
    page.on('response', (r) => {
      const path = new URL(r.url()).pathname
      if (r.status() >= 400 && !['/_status', '/missing/'].includes(path)) errors.push(path)
    })
    for (const path of paths) {
      assert.equal((await page.goto(origin + path)).status(), 200, path)
      await page.evaluate(() => document.fonts.ready)
      const data = await page.evaluate(() => {
        const attr = (selector, name = 'content') =>
          document.querySelector(selector)?.getAttribute(name)
        return {
          overflow: document.documentElement.scrollWidth - innerWidth,
          title: document.title,
          description: attr('meta[name=description]'),
          robots: attr('meta[name=robots]'),
          canonical: attr('link[rel=canonical]', 'href'),
          og: attr('meta[property="og:url"]'),
          schema: [...document.querySelectorAll('script[type="application/ld+json"]')].map((el) =>
            JSON.parse(el.textContent),
          ),
          ids: [...document.querySelectorAll('[id]')].map((el) => el.id),
          links: [...document.links].map((el) => el.href),
          missing: [...document.querySelectorAll('svg.action-icon')].filter(
            (el) => el.getBoundingClientRect().width && !el.getBBox().width,
          ).length,
        }
      })
      const label = width + ' ' + path
      assert.ok(data.overflow <= 1, label + ' overflow ' + data.overflow)
      assert.equal(data.canonical, production + path, label)
      assert.equal(data.og, data.canonical, label)
      assert.ok(data.schema.length && !data.robots?.includes('noindex'), label)
      assert.ok(
        data.title &&
          !titles.has(data.title) &&
          data.description &&
          !descriptions.has(data.description),
        label,
      )
      assert.equal(data.missing, 0, label)
      titles.add(data.title)
      descriptions.add(data.description)
      ids.set(path, new Set(data.ids))
      for (const link of data.links) {
        const url = new URL(link)
        if ([production, origin].includes(url.origin)) anchors.add(url.pathname + url.hash)
        else assert.ok(['https:', 'mailto:'].includes(url.protocol), link)
      }
      const toggle = page.locator('.toggle'),
        nav = page.locator('#nav')
      if (width < 1000) await toggle.click()
      for (const summary of await nav.locator('summary').all()) {
        await summary.click()
        assert.equal(await nav.locator('details[open]').count(), 1, label)
        await page.keyboard.press('Escape')
        assert.equal(await nav.locator('details[open]').count(), 0, label)
      }
      if (width < 1000) {
        await page.keyboard.press('Escape')
        assert.ok(await nav.isHidden(), label)
      }
      const code = page.locator('pre > code').first()
      if (await code.count()) {
        await page.getByRole('button', { name: '复制代码' }).first().click()
        assert.equal(await page.evaluate(() => window.copied), await code.textContent(), label)
      }
      if (path === '/') {
        const box = page.locator('#hide-previews')
        await box.check()
        assert.equal(await page.locator('.still:visible').count(), 2)
        await box.uncheck()
        assert.equal(await page.locator('.shot picture:visible').count(), 2)
      }
      if (path === '/status/') {
        const rows = page.locator('[data-service]')
        await page.getByText('HTTP 200', { exact: true }).waitFor()
        assert.deepEqual(await rows.allTextContents(), [
          'HTTP 200',
          'HTTP 302',
          '未收到响应',
          'HTTP 503',
        ])
        failedProbe = true
        await page.locator('#check-status').click()
        await page.getByText('检测未完成，请稍后重试。').waitFor()
        assert.deepEqual(await rows.allTextContents(), Array(4).fill('待检测'))
        failedProbe = false
        await page.locator('#check-status').click()
        await page.getByText('HTTP 200', { exact: true }).waitFor()
      }
      assert.deepEqual(errors, [], label)
    }
    for (const link of anchors) {
      const url = new URL(link, origin)
      assert.ok(ids.has(url.pathname), link)
      if (url.hash)
        assert.ok(ids.get(url.pathname).has(decodeURIComponent(url.hash.slice(1))), link)
    }
    assert.equal((await page.goto(origin + '/missing/')).status(), 404)
    assert.match(await page.locator('meta[name="robots"]').getAttribute('content'), /noindex/)
    assert.deepEqual(errors, [])
    console.log(
      width,
      paths.length,
      'pages,',
      anchors.size,
      'unique internal links, navigation, SEO, clipboard, status recovery and 404 OK',
    )
    await page.close()
  }
} finally {
  await browser?.close()
  server.close()
}
