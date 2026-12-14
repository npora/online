import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { parse, parseFragment, serialize } from 'parse5'
import { messages } from './translations.js'
import { zh } from './docs-zh.js'

const origin = 'https://request.npora.live'
const routes = {
  '/migration/axios/': ['从 Axios 迁移 · Npora Request', '对照 Axios 与 Npora Request 的查询参数、JSON 请求、响应头、拦截器和异常处理，学习 Vue 与 React 组件卸载时如何取消请求。'],
  '/streaming/': ['SSE 与 NDJSON 流式请求 · Npora Request', '通过实时演示学习 SSE 和 NDJSON 增量读取、事件 ID 续传、超时设置与主动取消。'],
  '/': [messages.copy1['zh-CN'], messages.copy0['zh-CN']],
  '/playground/': [messages['lab.page']['zh-CN'], messages['lab.description']['zh-CN']],
  '/docs/': ['请求配置指南 · Npora Request', '了解 @npora/request 的客户端默认值、请求体、取消、响应处理和插件配置。'],
  '/features/': ['功能与插件 · Npora Request', '探索 @npora/request 的流式响应、校验、重试、缓存、认证、传输和可观测性插件。'],
  '/api/': ['API 参考 · Npora Request', '查阅 @npora/request 客户端方法、响应 API、拦截器、适配器和错误处理示例。']
}

const brand = '<a class="brand" href="/" aria-label="Npora Request home" data-i18n-aria-label="copy3"><img src="/favicon.svg" alt="" width="36" height="36">Npora <span>Request</span></a>'
const label = key => '<span data-i18n="' + key + '">' + messages[key].en + '</span>'
const footer = `<footer class="wrap">${brand}<a href="https://www.npora.live/">${label('nav.site')}<!--icon:external--></a>
  <a href="https://www.npmjs.com/package/@npora/request">npm<!--icon:external--></a>
  <a href="https://github.com/npora/request/blob/main/LICENSE">MIT License<!--icon:external--></a></footer>`

function header(route, interactive) {
  const links = [['/', 'nav.home'], ['/features/', 'nav.features'], ['/docs/', 'nav.docs'], ['/api/', 'nav.api']]
  const menu = links.map(([href, key]) =>
    `<a href="${href}"${route === href ? ' aria-current="page"' : ''}>${label(key)}</a>`
  ).join('')
  return `<header><div class="nav wrap">${brand}
    <nav aria-label="Main navigation" data-i18n-aria-label="copy4">${menu}</nav>
    <div class="tools">
      <label class="language-picker"><span class="sr-only" data-i18n="language">Language</span>
        <select id="${interactive ? 'language' : 'docs-language'}" aria-label="Language" data-i18n-aria-label="language"><option value="en">English</option><option value="zh-CN">简体中文</option></select>
      </label>
      <a class="github" href="https://github.com/npora/request" aria-label="GitHub"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 .5a12 12 0 0 0-3.79 23.39c.6.11.82-.26.82-.58v-2.23c-3.34.73-4.04-1.41-4.04-1.41-.54-1.39-1.33-1.76-1.33-1.76-1.09-.75.08-.73.08-.73 1.2.08 1.84 1.24 1.84 1.24 1.07 1.84 2.81 1.31 3.49 1 .11-.78.42-1.31.76-1.61-2.66-.3-5.47-1.33-5.47-5.94 0-1.31.47-2.38 1.24-3.22-.12-.3-.54-1.52.12-3.18 0 0 1.01-.32 3.3 1.23a11.44 11.44 0 0 1 6 0c2.29-1.55 3.3-1.23 3.3-1.23.66 1.66.24 2.88.12 3.18.77.84 1.24 1.91 1.24 3.22 0 4.62-2.81 5.63-5.49 5.93.43.38.81 1.11.81 2.24v3.27c0 .32.22.7.83.58A12 12 0 0 0 12 .5Z"/></svg><span>GitHub</span></a>
      ${route === '/playground/' ? '<a class="primary" href="/#quickstart">' + label('nav.start') + '</a>' : '<a class="primary" href="/playground/">' + label('copy5') + '</a>'}
    </div>
  </div></header>`
}

const paths = {
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  external: 'M6 18 18 6M7 6h11v11',
  play: 'M6 4v16l13-8Z',
  stop: 'M5 5h14v14H5Z',
  all: 'M3 5v14l9-7ZM13 5v14l9-7Z'
}

export function renderIcons(html) {
  return html.replace(/<!--icon:(\w+)-->/g, (_, name) => {
    if (!Object.hasOwn(paths, name)) throw new Error('Unknown icon ' + name)
    return `<svg class="ui-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
  })
}

function render(source, route, lang) {
  const interactive = route === '/' || route === '/playground/'
  const page = parse(source.replace('<!--header-->', header(route, interactive)).replace('<!--footer-->', footer))
  const chinese = lang === 'zh-CN'
  const path = chinese ? '/zh-cn' + route : route
  const url = origin + path
  const [title, description] = routes[route]
  let head, pageTitle, summary
  function visit(node) {
    const attr = name => node.attrs?.find(item => item.name === name)
    if (node.tagName === 'html') attr('lang').value = lang
    if (node.tagName === 'head') head = node
    if (attr('rel')?.value === 'canonical') attr('href').value = url
    if (node.tagName === 'title') {
      if (chinese) node.childNodes[0].value = title
      pageTitle = node.childNodes[0].value
    }
    if (attr('name')?.value === 'description') {
      if (chinese) attr('content').value = description
      summary = attr('content').value
    }
    if (chinese) {
      if (node.tagName === 'a' && !attr('download') && attr('href')?.value.startsWith('/')) attr('href').value = '/zh-cn' + attr('href').value
      if (node.tagName === 'option' && attr('value').value === lang) node.attrs.push({ name: 'selected', value: '' })
      const label = attr('aria-label')
      if (label) label.value = messages[attr('data-i18n-aria-label')?.value]?.[lang] ?? zh.get(label.value) ?? label.value
      const key = attr('data-i18n')?.value
      const value = key ? messages[key][lang] : attr('data-zh')?.value
      if (value !== undefined) {
        node.childNodes = [{ nodeName: '#text', value, parentNode: node }]
        return
      }
      if (route !== '/' && node.nodeName === '#text' && !['pre', 'code', 'option'].includes(node.parentNode.tagName)) {
        const text = node.value.trim()
        if (zh.has(text)) node.value = node.value.replace(text, zh.get(text))
      }
    }
    node.childNodes?.forEach(visit)
  }
  visit(page)
  const metaKey = route === '/' ? ['copy1', 'copy0'] : ['lab.page', 'lab.description']
  head.childNodes.push(...parseFragment(`
  <link rel="alternate" hreflang="en" href="${origin}${route}">
  <link rel="alternate" hreflang="zh-CN" href="${origin}/zh-cn${route}">
  <link rel="alternate" hreflang="x-default" href="${origin}${route}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Npora Request">
  <meta property="og:url" content="${url}">
  <meta property="og:title" content="${pageTitle}"${interactive ? ' data-i18n-content="' + metaKey[0] + '"' : ''}>
  <meta property="og:description" content="${summary}"${interactive ? ' data-i18n-content="' + metaKey[1] + '"' : ''}>
  <meta property="og:image" content="${origin}/request-card.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="@npora/request · TypeScript HTTP client">
  <meta name="twitter:card" content="summary_large_image">
`).childNodes)
  return { html: renderIcons(serialize(page)), path, url }
}

// One data source for the public download and the statically rendered comparison.
function comparisonRows({ candidate, clients }) {
  const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
  const median = runs => runs ? format.format([...runs].sort((a, b) => a - b)[1]) : '—'
  const names = { axios: 'Axios', ky: 'Ky', got: 'Got', superagent: 'SuperAgent', undici: 'Undici', alova: 'Alova', wretch: 'Wretch' }
  return clients.map(({ name, version, nodeGet, nodePost, chromeGet, gzipBytes }) => {
    const client = name === 'fetch' ? label('comparison.native')
      : name === '@npora/request' ? name + ' · ' + candidate.gitCommit.slice(0, 7)
      : (names[name] ?? name) + ' ' + version
    return `<tr><th scope="row">${client}</th><td>${median(nodeGet)}</td><td>${median(nodePost)}</td><td>${median(chromeGet)}</td><td>${gzipBytes ? format.format(gzipBytes) : '—'}</td></tr>`
  }).join('\n')
}

export async function renderPages(root, output) {
  const snapshot = JSON.parse(await readFile(new URL('benchmark-90f58a4.json', root), 'utf8'))
  const urls = []
  for (const route of Object.keys(routes)) {
    const source = (await readFile(new URL(route.slice(1) + 'index.html', root), 'utf8'))
      .replace('<!--benchmark-rows-->', () => comparisonRows(snapshot))
    for (const language of ['en', 'zh-CN']) {
      const { html, path, url } = render(source, route, language)
      const dir = new URL(path.slice(1), output)
      await mkdir(dir, { recursive: true })
      await writeFile(new URL('index.html', dir), html)
      urls.push('  <url><loc>' + url + '</loc></url>')
    }
  }
  await writeFile(new URL('sitemap.xml', output), [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls, '</urlset>', ''
  ].join('\n'))
}
