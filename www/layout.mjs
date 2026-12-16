// HTML content stays in public/. Regenerate shared chrome and the sitemap after edits.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const origin = 'https://www.npora.live'
const pages = [
  ['', '首页', 'Npora | TypeScript 请求库和 Vue、React 后台模板', '使用 Npora Request 处理 HTTP 请求，用生成器创建 Vue 3 或 React 管理后台。在线体验请求控制台和两种模板，阅读接入与部署指南。'],
  ['request', 'Npora Request', 'Npora Request · TypeScript HTTP 请求库', '从 Fetch 到可取消的请求、插件与流式响应，了解浏览器、Node.js 和 Workers 中的请求用法。'],
  ['vue', 'Vue 模板', 'Vue 3 后台模板 · Element Plus 与 Pinia', '从 Vue 单文件组件出发，搭建带有动态菜单、权限预览、账号管理和操作审计的 TypeScript 后台。'],
  ['react', 'React 模板', 'React 后台模板 · Ant Design 与 TSX', '使用 React 和 Ant Design 构建管理后台，了解 TSX 用户表单、动态路由和权限预览。'],
  ['compare', '框架对比', 'Vue 与 React 后台模板对比', '从组件、页面、状态、开发端口和后端接入方式对照两套后台，根据团队现有项目选择框架。'],
  ['create-admin', '生成器', '后台项目生成器 · @npora/create-admin', '查看纯净后台生成流程、CLI 参数、默认值、指定框架和本地模板的使用示例。'],
  ['getting-started', '快速开始', '快速开始 · 创建第一个 Npora 后台', '在本地创建纯净项目，安装依赖，配置后端地址，并通过一次登录验证会话与动态菜单。'],
  ['architecture', '权限与架构', '后台架构与角色权限', '从登录会话到授权菜单和操作按钮，梳理 Vue 与 React 均使用的 API 协议、组件标识和角色权限。'],
  ['api-guide', 'API 接入', 'Go 与 Node.js 后端 API 接入指南', '核对模板所需登录、会话和系统管理接口。查看 Go 与 Node.js 示例的配置、启动步骤和实现范围。'],
  ['database', '数据库', 'MySQL 数据库初始化与迁移', '在 MySQL 中准备后台的角色、字典和菜单，了解初始化顺序、可选功能与旧数据库时间戳迁移。'],
  ['deployment', '部署指南', '生产部署与上线检查', '构建前端静态资源，配置 /api 同源转发与深链接，验证页面刷新、PWA 更新和版本回滚。'],
  ['faq', '常见问题', '模板与请求库常见问题', '排查安装、开发代理、登录、缺少菜单、界面语言和请求重试等常见问题。'],
  ['blog', '技术文章', '开发手记 · Npora 实践教程', '跟随示例实现可取消的查询，定位登录后菜单缺失，理解后台毫秒时间戳和时区转换。'],
  ['changelog', '更新记录', '版本更新记录', '查看生成器、请求库和在线站点的变化，了解旧命令、文档链接和线上入口的迁移方式。'],
  ['about', '关于 Npora', '关于 Npora · 开源开发工具', '了解 Npora 的请求库、生成器、后台模板与在线演示各自的职责、源码与反馈入口。'],
  ["examples", "项目示例", "从查询到权限控制", "把请求、菜单和权限接到同一个业务页面。以用户目录为例，分别说明前端和服务端各自要完成的工作。"],
  ["backend", "后端示例", "选择本地后端", "Vue 和 React 使用相同的登录、会话和菜单协议。可以对接已有服务，或在空数据库里试跑 MySQL 示例。"],
  ["components", "组件展示", "同一操作，两套组件库", "对照 Element Plus 和 Ant Design 的实现。以下链接会进入公开演示，两站共享数据，请勿填写真实信息。"],
  ["tutorials", "实战教程", "从生成项目到首次登录", "用一个本地后端验证两套模板，按请求出现的顺序逐步定位接入问题。"],
  ["showcase", "使用案例", "Npora 项目中的实际应用", "从公开演示了解请求库、后台模板和在线控制台如何组合。所有案例均来自 Npora 自有项目。"],
  ["roadmap", "路线图", "项目路线图", "按可验证的结果跟踪开发方向。计划中的能力可能调整，安装时请核对已发布版本。"],
  ["status", "服务状态", "站点连通性", "从官网边缘节点检查四个入口的 HTTP 响应。检测不提交登录信息，也不代表每个地区的访问质量或数据库可用性。"],
  ['404', '404', '页面未找到', '返回 Npora 官网或浏览快速开始。']
]
const path = key => key ? '/' + key + '/' : '/'
const logo = '<a class="brand" href="/"><img src="/favicon.svg" width="36" height="36" alt="">Npora</a>'
const repo = 'https://github.com/npora'
const demos = '<a href="https://vue.npora.live/"><svg class="action-icon" aria-hidden="true" focusable="false"><use href="/assets/actions.svg#demo"></use></svg>Vue 后台</a><a href="https://react.npora.live/"><svg class="action-icon" aria-hidden="true" focusable="false"><use href="/assets/actions.svg#demo"></use></svg>React 后台</a><a href="https://request.npora.live/zh-cn/playground/"><svg class="action-icon" aria-hidden="true" focusable="false"><use href="/assets/actions.svg#console"></use></svg>请求控制台</a>'
const github = '<a class="github" href="' + repo + '"><svg viewBox="0 0 24 24" aria-hidden="true" width="19" height="19" fill="currentColor"><path d="M12 1.5a10.7 10.7 0 0 0-3.38 20.85c.53.1.73-.23.73-.52v-2c-2.98.65-3.61-1.28-3.61-1.28-.49-1.24-1.19-1.57-1.19-1.57-.97-.67.08-.65.08-.65 1.08.08 1.65 1.1 1.65 1.1.95 1.64 2.5 1.17 3.12.9.1-.69.37-1.16.68-1.43-2.38-.27-4.88-1.19-4.88-5.29 0-1.17.42-2.13 1.1-2.88-.11-.27-.47-1.36.1-2.84 0 0 .9-.28 2.95 1.1a10.2 10.2 0 0 1 5.36 0c2.04-1.38 2.94-1.1 2.94-1.1.59 1.48.22 2.57.11 2.84a4.14 4.14 0 0 1 1.1 2.88c0 4.11-2.51 5.02-4.9 5.29.39.33.73.99.73 2v2.93c0 .29.2.63.74.52A10.7 10.7 0 0 0 12 1.5Z"/></svg>GitHub</a>'
const groups = [['开发工具', 'request', 'vue', 'react', 'compare', 'create-admin', 'components', 'examples'], ['开发指南', 'getting-started', 'architecture', 'api-guide', 'database', 'deployment', 'backend', 'tutorials'], ['资源', 'blog', 'faq', 'changelog', 'showcase', 'roadmap', 'status', 'about']]
const routeLinks = (keys, current) => keys.map(key => '<a href="' + path(key) + '"' + (key === current ? ' aria-current="page"' : '') + '>' + pages.find(p => p[0] === key)[1] + '</a>').join('\n')
const file = name => fileURLToPath(new URL('./public/' + name, import.meta.url))
function save(name, html) {
  if (process.argv.includes('--check')) {
    if (readFileSync(file(name), 'utf8') !== html) throw Error('Run node layout.mjs to update ' + name)
  } else writeFileSync(file(name), html)
}
// The generator page owns the parameter table. Keep the landing page copy in sync.
const options = readFileSync(file('create-admin/index.html'), 'utf8').match(/<table>[\s\S]*?<\/table>/)?.[0]
if (!options) throw Error('Missing generator parameter table')
for (const [key, label, title, description] of pages) {
  const error = key === '404'
  const name = error ? '404.html' : path(key).slice(1) + 'index.html'
  const html = readFileSync(file(name), 'utf8')
  const content = html.match(/<!-- content -->([\s\S]+?)<!-- \/content -->/)?.[1].trim()
  if (!content) throw Error('Missing content block in ' + name)
  const body = key ? content : content.replace(/<table>[\s\S]*?<\/table>/, () => options)
  const url = origin + path(key)
  const share = origin + '/assets/' + (['react', 'vue'].includes(key) ? key + '-demo' : 'npora-card') + '.png'
  const schema = { '@context': 'https://schema.org', '@type': key ? 'WebPage' : 'WebSite', name: key ? title : 'Npora', url, description, inLanguage: 'zh-CN',
    publisher: { '@type': 'Organization', name: 'Npora', url: origin + '/', logo: origin + '/favicon.svg', sameAs: [repo] } }
  const dropdown = (name, items) => '<details><summary>' + name + '</summary><div>' + items + '</div></details>'
  const docs = key && !error
  const heading = docs ? `<div class="intro"><div class="wrap"><div class="crumb"><a href="/">Npora</a> / ${label}</div>
    <h1>${title.split(' · ')[0]}</h1><p>${description}</p></div></div>` : ''
  const sections = [...body.matchAll(/<h2 id="([\w-]+)">([^<]+)<\/h2>/g)]
  const toc = '<aside class="toc"><strong>本页目录</strong>' + sections.map(([,id,text]) => '<a href="#' + id + '">' + text + '</a>').join('\n') + '</aside>'
  save(name, `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}${key ? ' | Npora' : ''}</title>
  <meta name="description" content="${description}">
  <meta name="theme-color" content="#3455ff">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/styles.css">
  ${error ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${url}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Npora">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${share}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="${share}">
  <script type="application/ld+json">${JSON.stringify(schema)}</script>`}
${!key ? '<script src="/playground-link.js" defer></script>' : key === 'api-guide' ? '<script src="/api-guide/app.js" defer></script>' : ''}
  <script src="/site.js" defer></script>
</head>
<body>
  <a class="skip" href="#main">跳到正文</a>
  <header class="bar"><nav class="wrap" aria-label="主导航">
    ${logo}
    <button class="toggle" aria-label="导航菜单" aria-controls="nav" aria-expanded="false" hidden><svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 5h18M3 12h18M3 19h18"/></svg></button>
    <div class="nav" id="nav">
      ${routeLinks(['request'],key)}
      ${dropdown('后台模板',routeLinks(groups[0].slice(2),key))}
      ${dropdown('文档',routeLinks(groups[1].slice(1),key))}
      ${dropdown('演示',demos)}
      ${dropdown('资源',routeLinks(groups[2].slice(1),key))}
    </div>
    <div class="tools">${github}<a class="btn" href="/getting-started/"><svg class="action-icon" aria-hidden="true" focusable="false"><use href="/assets/actions.svg#start"></use></svg>快速开始</a></div>
  </nav></header>
  <main id="main">
${heading}
${docs ? '<div class="wrap guide">' + toc + '<article>' : ''}
<!-- content -->
${body}
<!-- /content -->
${docs ? '</article></div>' : ''}
  </main>
  <footer><div class="wrap">
    <div>${logo}<p>TypeScript 开源开发工具</p>${github}</div>
    ${groups.map(([title, ...keys]) => '<div><strong>' + title + '</strong>' + routeLinks(keys,key) + '</div>').join('\n    ')}
    <div><strong>在线演示</strong>${demos}</div>
  </div></footer>
</body>
</html>
`.replace(/[ \t]+$/gm, ''))
}
save('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  pages.filter(([key]) => key !== '404').map(([key]) => '  <url><loc>' + origin + path(key) + '</loc></url>').join('\n') + '\n</urlset>\n')
