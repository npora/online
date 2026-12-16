// Local only. Never resolve Cloudflare bindings or use the production Worker URL.
import { createServer } from 'node:http'
import { readFile, realpath, stat, readdir } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { service } from '../api/cloudflare/tests/helpers/service.mjs'
import { hashPassword } from '../api/cloudflare/src/security/crypto.mjs'
import api from '../api/cloudflare/src/index.mjs'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
}

async function latest(site) {
  const base = resolve(import.meta.dirname, '../.build')
  const builds = []
  for (const entry of await readdir(base, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith(site + '.')) continue
    const dir = resolve(base, entry.name)
    const index = await stat(resolve(dir, 'dist/index.html'), { throwIfNoEntry: false })
    if (index?.isFile()) builds.push({ dir, time: index.mtimeMs })
  }
  if (!builds.length) throw new Error('Build a candidate first: bash scripts/build-site.sh ' + site)
  return builds.sort((a, b) => b.time - a.time)[0].dir
}

export async function preview(site, candidate, port = 0, seed) {
  if (!['vue', 'react'].includes(site)) throw new Error('Expected vue or react')
  const root = await realpath(resolve(candidate || (await latest(site)), 'dist'))
  if (!(await stat(resolve(root, 'index.html'))).isFile())
    throw new Error('Missing dist/index.html')
  const { default: frontend } = await import('../' + site + '/worker.mjs')
  const cleanup = []
  const fixture = await service({ after: (fn) => cleanup.push(fn) })
  // Match the public demo hint, but only in this temporary database.
  fixture.env.AUTH_DEMO_PROTECTED_USERNAME = 'admin'
  fixture.sqlite
    .prepare('UPDATE sys_user SET password_hash=? WHERE id=1')
    .run(await hashPassword('123456', fixture.env.AUTH_PEPPER, undefined, { minimumLength: 6 }))
  seed?.(fixture.sqlite)
  const bindings = {
    API: { fetch: (request) => api.fetch(request, fixture.env) },
    ASSETS: {
      async fetch(request) {
        const path = new URL(request.url).pathname
        const file = extname(path) || path.startsWith('/assets/') ? path : '/index.html'
        const mime = types[extname(file)]
        if (!mime) return new Response(null, { status: 404 })
        const full = await realpath(resolve(root, '.' + file)).catch(() => '')
        if (!full.startsWith(root + sep) || !(await stat(full)).isFile())
          return new Response(null, { status: 404 })
        return new Response(await readFile(full), { headers: { 'Content-Type': mime } })
      },
    },
  }
  const server = createServer(async (req, res) => {
    try {
      const host = '127.0.0.1:' + server.address().port
      const origin = 'http://' + host
      if (
        req.headers.host !== host ||
        (req.headers.origin && req.headers.origin !== origin) ||
        !req.url.startsWith('/') ||
        new URL(req.url, origin).origin !== origin
      )
        return res.writeHead(403).end()
      const headers = new Headers(req.headers)
      headers.set('cf-connecting-ip', '127.0.0.1')
      const request = new Request(origin + req.url, {
        method: req.method,
        headers,
        ...(!['GET', 'HEAD'].includes(req.method) ? { body: req, duplex: 'half' } : {}),
      })
      const response = await frontend.fetch(request, bindings)
      if (response.headers.has('location')) return res.writeHead(404).end()
      res.writeHead(response.status, {
        ...Object.fromEntries(response.headers),
        'cache-control': 'no-store',
        'content-security-policy': "connect-src 'self'; form-action 'self'; frame-ancestors 'none'",
      })
      res.end(Buffer.from(await response.arrayBuffer()))
    } catch {
      res.writeHead(500).end()
    }
  })
  server.on('close', () => cleanup.forEach((fn) => fn()))
  await new Promise((ok, fail) => server.once('error', fail).listen(port, '127.0.0.1', ok))
  return server
}

if (import.meta.main) {
  const [, , site, candidate] = process.argv
  const server = await preview(site, candidate, site === 'vue' ? 4173 : 4174)
  console.log('Local SQLite preview: http://127.0.0.1:' + server.address().port)
}
