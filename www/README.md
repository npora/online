# Npora 总官网

[www.npora.live](https://www.npora.live/) 使用 Cloudflare Workers Static Assets，静态站点位于 [public](public/)。首页展示 [Npora Request](https://request.npora.live/zh-cn/)、[Vue 3 / Element Plus](https://vue.npora.live/) 与 [React / Ant Design](https://react.npora.live/) 两套后台模板和 [项目生成器](https://github.com/npora/create-admin)。Vue 与 React 演示共用一套 API 和 D1，纯净模板需接入自己的后端。

## 入口与旧链接

`www.npora.live` 直接绑定到 `npora-www` 自定义域名，保留同一 Worker 的 `www.npora.live/*` 路由。不要再添加指向 Pages 的 CNAME。`npora.live/*` 和 `admin.npora.live/*` 使用 [官网 Worker 路由](wrangler.jsonc)。保留域名的代理解析。旧调试台入口与同源 API 由官网转到独立的 [Request Worker](../request/README.md)，无需 Pages 项目。发布前按[四站发布指南](../scripts/deploy-sites.md)检查回滚条件。

## 页面与维护

- 共 22 个规范页面，包括首页及以下分组。404 使用同一套导航并声明 noindex。
- 产品页为 `/request/`、`/vue/`、`/react/`、`/compare/`、`/create-admin/`、`/examples/`、`/components/`。生成器交互保留项目名及框架选择，由开发者安装依赖、配置 API。两套演示预览保留 GIF，支持隐藏动画和系统减少动态效果设置。
- 开发指南为 `/getting-started/`、`/architecture/`、`/api-guide/`、`/database/`、`/deployment/`、`/backend/` 和 `/tutorials/`。Go 与 Node.js 的运行方式和覆盖范围需与 [后端示例](../api-examples/) 的 README 同步。接口与 MySQL 约定对照 [Vue](https://github.com/npora/admin-template) 与 [React](https://github.com/npora/admin-template-react) 模板。
- 资源页为 `/faq/`、`/blog/`、`/changelog/`、`/about/`、`/roadmap/`、`/showcase/`、`/status/`。首页和接入示例使用 `@npora/request` 2.1.2。更新请求库说明时，核对[发布记录](https://github.com/npora/request/releases)、首页、接入示例、更新记录和路线图。模板实际使用的版本单独核对两套锁文件。
- 直接编辑 HTML 的 `<!-- content -->` 与 `<!-- /content -->` 之间的正文。内页的 `<h2 id="…">` 生成页内目录。标题、描述、导航与页脚集中维护在 [layout.mjs](layout.mjs)，生成器参数表以 `public/create-admin/index.html` 为准。修改后运行 `node layout.mjs` 同步共享布局、元数据、目录、首页参数表和站点地图，提交更新的静态文件。无需在生产环境额外构建。
- `public/assets/npora-card.png` 使用官网 1200 × 630 首屏截图。更新时在浏览器中启用减少动态效果，Vue 和 React 产品页仍各自使用对应后台预览。

## SVG 与导航

[actions.svg](public/assets/actions.svg) 按用途提供自绘 SVG。快速开始使用 start，调试台用 console，框架对比用 compare，查看详情用 details。正文通过 action-icon 和对应的符号 ID 引用，颜色跟随链接文字。保留可读的链接文字，装饰图标使用 `aria-hidden="true"`。通过本地 HTTP 预览核对首页、内页和 404 的图标，避免直接打开文件时浏览器限制外部 SVG 引用。

## 兼容与部署

裸域名跳转至 www，旧 admin 入口指向 Vue，两端的数据库与 API 指南指向 www。官网 Worker 将 `/api` 和 `/api/*` 转发至请求库演示服务。旧版 `/#playground` 自动跳转到[独立调试台](https://request.npora.live/zh-cn/playground/)。先验收 Request 的控制台、网站及状态绑定，再切换官网。保留旧版本及绑定作为回滚来源，切换后校验 QUERY、POST、SSE 与深链接。

在 `www/` 下执行以下检查与本地预览。

```sh
node layout.mjs --check
node --test worker.test.mjs site.test.mjs
npx --yes wrangler@4.172.1 dev --ip 127.0.0.1 --port 8790 --infer-origin-from-routes=false
npx --yes wrangler@4.172.1 deploy --dry-run
```

检查桌面和移动导航、复制代码、首页动画开关、API 示例切换、404 与站点地图。正式部署按授权执行。

在 online 仓库根目录运行 `node scripts/check-www.mjs` 验收两种视口、SEO 和状态页异常恢复。/_status 由 Worker 只读检查固定入口，缓存一分钟，不验证账号、登录或数据库。
