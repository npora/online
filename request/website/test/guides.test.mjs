import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { transform } from 'esbuild'
import { parse } from 'parse5'

const origin = 'https://request.npora.live'
const read = path => readFileSync(new URL('../dist' + path, import.meta.url), 'utf8')
const urls = [...read('/sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1])

test('public pages use distinct titles, reciprocal locales and direct canonical links', () => {
  const titles = new Set()
  for (const route of ['/', '/api/', '/docs/', '/features/', '/playground/', '/migration/axios/', '/streaming/', '/migration/v2/', '/tools/']) {
    for (const prefix of ['', '/zh-cn']) {
      const url = origin + prefix + route
      const page = read(prefix + route + 'index.html')
      assert.equal(urls.filter(loc => loc === url).length, 1, url)
      assert.deepEqual([...page.matchAll(/rel="canonical" href="([^"]+)"/g)].map(match => match[1]), [url])
      assert.ok(page.includes('hreflang="en" href="' + origin + route + '"'), url)
      assert.ok(page.includes('hreflang="zh-CN" href="' + origin + '/zh-cn' + route + '"'), url)
      const title = page.match(/<title[^>]*>([^<]+)<\/title>/)?.[1]
      assert.ok(title && !titles.has(title), url)
      const target = route === '/playground/' ? 'playground' : 'main-content'
      assert.ok(page.indexOf('class="skip" href="#' + target + '"') > 0, url)
      assert.ok(page.indexOf('class="skip"') < page.indexOf('<header>'), url)
      assert.ok(page.includes('id="' + target + '" tabindex="-1"'), url)
      titles.add(title)
    }
  }
})

function snippets(path) {
  const blocks = []
  function visit(node) {
    if (node.tagName === 'pre') blocks.push(node.childNodes.map(child => child.value).join(''))
    node.childNodes?.forEach(visit)
  }
  visit(parse(read(path + 'index.html')))
  return blocks
}

test('both language editions keep the same copyable TypeScript examples', async () => {
  for (const route of ['/migration/axios/', '/streaming/', '/migration/v2/', '/tools/']) {
    const blocks = snippets(route).filter(Boolean)
    assert.ok(blocks.length > 0)
    assert.deepEqual(snippets('/zh-cn' + route).filter(Boolean), blocks)
    for (const code of blocks) {
      await transform(code, { loader: 'ts', format: 'esm' })
    }
  }
})

test('2.0 subpaths stay isolated from the stable quick start', async () => {
  for (const prefix of ['', '/zh-cn']) {
    const page = read(prefix + '/api/index.html')
    const docs = read(prefix + '/docs/index.html')
    const home = read(prefix + '/index.html')
    for (const entry of ['lite', 'openapi', 'pagination']) {
      const path = '@npora/request/' + entry
      assert.ok(!home.includes(path))
      assert.ok(docs.includes('href="' + prefix + '/api/#' + entry + '"'))
      assert.ok(page.includes('id="' + entry + '"'))
      const example = snippets(prefix + '/api/').find(code => code.includes(path))
      assert.ok(example, path)
      await transform(example, { loader: 'ts', format: 'esm' })
    }
  }
})

test('both homepages show all measured medians and link the same downloadable snapshot', () => {
  const file = '/benchmark-2.1.0.json'
  const snapshot = JSON.parse(read(file))
  assert.equal(snapshot.clients.length, 12)
  assert.equal(snapshot.runs.length, 3)
  assert.match(snapshot.candidate.buildSha256, /^[a-f0-9]{64}$/)
  for (const prefix of ['', '/zh-cn']) {
    const page = read(prefix + '/index.html')
    assert.ok(page.includes('href="' + file + '" download'))
    const rows = page.match(/<table class="comparison-table">.*?<tbody>(.*?)<\/tbody>/s)[1].match(/<tr>.*?<\/tr>/gs)
    assert.equal(rows.length, snapshot.clients.length)
    snapshot.clients.forEach((client, index) => {
      const row = rows[index]
      if (client.name !== 'fetch') assert.ok(row.toLowerCase().includes(client.name))
      const expected = ['nodeGet', 'nodePost', 'chromeGet'].map(key => {
        if (!client[key]) return '—'
        const runs = client[key]
        assert.equal(runs.length, 3)
        return String(Math.round([...runs].sort((a, b) => a - b)[1]))
      })
      expected.push(String(client.gzipBytes ?? '—'))
      assert.deepEqual([...row.matchAll(/<td>(.*?)<\/td>/g)].map(match => match[1].replaceAll(',', '')), expected)
    })
  }
})

test('navigation icons match their destinations in both languages', () => {
  const icons = path => {
    const html = read(path)
    assert.doesNotMatch(html, /<!--icon:|[→↗]/)
    const names = []
    function visit(node) {
      const attr = key => node.attrs?.find(entry => entry.name === key)?.value
      if (node.tagName === 'svg' && attr('class') === 'ui-icon') {
        assert.equal(attr('aria-hidden'), 'true')
        assert.equal(attr('stroke'), 'currentColor')
        assert.equal(attr('stroke-width'), '1.8')
        assert.equal(attr('width'), '17')
        assert.equal(attr('height'), '17')
        assert.ok(node.childNodes.some(child => child.tagName === 'path' && child.attrs.some(a => a.name === 'd' && a.value)))
        names.push(attr('data-icon'))
      }
      node.childNodes?.forEach(visit)
    }
    visit(parse(html))
    return names
  }
  for (const url of urls.filter(url => !url.startsWith(origin + '/zh-cn/'))) {
    const path = new URL(url).pathname + 'index.html'
    const names = icons(path)
    assert.deepEqual(names.slice(-3), ['globe', 'package', 'license'], url)
    assert.deepEqual(icons('/zh-cn' + path), names, url)
  }
  assert.deepEqual(icons('/404.html'), ['home'])
  const home = icons('/index.html')
  for (const name of ['record', 'shield', 'bridge', 'wave', 'retry', 'lock', 'grid', 'chart', 'api', 'book']) {
    assert.ok(home.includes(name), name)
  }
})
