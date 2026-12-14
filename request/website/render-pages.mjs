import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { parse, parseFragment, serialize } from 'parse5'
import { messages } from './translations.js'
import { zh } from './docs-zh.js'

const origin = 'https://request.npora.live'
const routes = {
  '/': [messages.copy1['zh-CN'], messages.copy0['zh-CN']],
  '/docs/': ['请求配置指南 · Npora Request', '了解 @npora/request 的客户端默认值、请求体、取消、响应处理和插件配置。'],
  '/features/': ['功能与插件 · Npora Request', '探索 @npora/request 的流式响应、校验、重试、缓存、认证、传输和可观测性插件。'],
  '/api/': ['API 参考 · Npora Request', '查阅 @npora/request 客户端方法、响应 API、拦截器、适配器和错误处理示例。']
}

function render(source, route, lang) {
  const page = parse(source)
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
      if (node.tagName === 'a' && attr('href')?.value.startsWith('/')) attr('href').value = '/zh-cn' + attr('href').value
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
  head.childNodes.push(...parseFragment(`
  <link rel="alternate" hreflang="en" href="${origin}${route}">
  <link rel="alternate" hreflang="zh-CN" href="${origin}/zh-cn${route}">
  <link rel="alternate" hreflang="x-default" href="${origin}${route}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Npora Request">
  <meta property="og:url" content="${url}">
  <meta property="og:title" content="${pageTitle}"${route === '/' ? ' data-i18n-content="copy1"' : ''}>
  <meta property="og:description" content="${summary}"${route === '/' ? ' data-i18n-content="copy0"' : ''}>
  <meta property="og:image" content="${origin}/request-card.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="@npora/request · TypeScript HTTP client">
  <meta name="twitter:card" content="summary_large_image">
`).childNodes)
  return { html: serialize(page), path, url }
}

export async function renderPages(root, output) {
  const urls = []
  for (const route of Object.keys(routes)) {
    const source = await readFile(new URL(route.slice(1) + 'index.html', root), 'utf8')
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
