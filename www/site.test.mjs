import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('./public/', import.meta.url))
const read = name => readFileSync(root + name, 'utf8')
const origin = 'https://www.npora.live'
const urls = [...read('sitemap.xml').matchAll(/<loc>(.+?)<\/loc>/g)].map(match => match[1])
const documents = readdirSync(root, { recursive: true }).filter(name => name.endsWith('index.html'))

test('sitemap covers every public page once with a unique title and canonical URL', () => {
  const titles = new Set()
  const descriptions = new Set()
  assert.deepEqual([...urls].sort(), documents.map(name => origin + '/' + name.slice(0, -10)).sort())
  for (const name of documents) {
    const html = read(name)
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1]
    assert(title && !titles.has(title), name)
    titles.add(title)
    assert.equal(html.match(/<h1[ >]/g)?.length, 1, name)
    assert.deepEqual([...html.matchAll(/rel="canonical" href="([^"]+)"/g)].map(m => m[1]), [origin + '/' + name.slice(0, -10)])
    const description = html.match(/name="description" content="([^"]+)"/)?.[1]
    assert(description && !descriptions.has(description), name)
    descriptions.add(description)
    const canonical = origin + '/' + name.slice(0, -10)
    assert.equal(html.match(/property="og:url" content="([^"]+)"/)?.[1], canonical, name)
    assert(!html.includes('noindex'), name)
    const image = html.match(/property="og:image" content="([^"]+)"/)?.[1]
    assert(image && existsSync(root + new URL(image).pathname), name)
  }
  assert.match(read('404.html'), /name="robots" content="noindex"/)
})

test('links, assets, fragment identifiers and the three demo entries resolve', () => {
  for (const name of [...documents, '404.html']) {
    const html = read(name)
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1])
    assert.equal(ids.length, new Set(ids).size, name)
    for (const endpoint of ['vue.npora.live/', 'react.npora.live/', 'request.npora.live/zh-cn/playground/']) {
      assert(html.includes('href="https://' + endpoint + '"'), name)
    }
    for (const [, link] of html.matchAll(/ (?:href|src|srcset)="([^"]+)"/g)) {
      const url = new URL(link, origin + '/' + name)
      if (url.origin !== origin) continue
      const target = url.pathname.slice(1) + (url.pathname.endsWith('/') ? 'index.html' : '')
      assert(existsSync(root + target), name + ' -> ' + link)
      if (url.hash && !target.endsWith('.svg')) assert(read(target).includes('id="' + url.hash.slice(1) + '"'), name + ' -> ' + link)
    }
  }
})

test('link icons use named, accessible symbols across all pages', () => {
  const sprite = read('assets/actions.svg')
  const icons = new Set([...sprite.matchAll(/<symbol id="([^"]+)"/g)].map(match => match[1]))
  const used = new Set()
  for (const name of [...documents, '404.html']) {
    const page = read(name)
    assert.doesNotMatch(page, /arrows\.svg|class="arrow"|[→↗]/)
    assert.match(page, /actions\.svg#start/)
    for (const [, attrs, id] of page.matchAll(/<svg ([^>]+)><use href="\/assets\/actions\.svg#([^"]+)"/g)) {
      assert.match(attrs, /aria-hidden="true"/)
      assert(icons.has(id), name + ' missing symbol ' + id)
      used.add(id)
    }
  }
  assert.deepEqual(used, icons)
})
