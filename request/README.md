# 请求库展示站

本站介绍 [`@npora/request`](https://github.com/npora/request) 并提供可运行的请求控制台，线上入口为 [request.npora.live](https://request.npora.live/)，也可从[官网演示导航](https://www.npora.live/)进入。构建使用 [source.env](source.env) 中指定的请求库提交。请求库源码、API 契约和 npm 发布归 [npora/request](https://github.com/npora/request) 管理；本目录负责请求库在线展示源码、锁文件、同源 API、状态 Worker、站点验收和 Cloudflare 部署。

## 多语言和搜索入口

英文首页、配置、API 参考、功能页和调试台分别使用 `/`、`/docs/`、`/api/`、`/features/` 和 `/playground/`。新增 2.x 升级页 `/migration/v2/` 和本地工具 `/tools/`。专项指南提供 `/migration/axios/` 和 `/streaming/`，覆盖 Axios 迁移、Vue 与 React 的请求取消和流式响应。简体中文地址统一添加 `/zh-cn` 前缀。构建从同一套路由和翻译生成十八份静态 HTML、互相对应的 hreflang、独立 canonical 和 `/sitemap.xml`，分享图为 `/request-card.png`。调试台切换语言保留正在运行的请求，首页切换语言保留录制脚本。调试台可通过 `?scenario=sse` 指定场景，用户点击运行才会发出测试请求。API 文档使用末尾斜杠，控制台请求仍使用原有 `/api/*` 服务地址。

中文入口可直接访问[配置文档](https://request.npora.live/zh-cn/docs/)、[API 参考](https://request.npora.live/zh-cn/api/)、[功能指南](https://request.npora.live/zh-cn/features/)和[在线调试台](https://request.npora.live/zh-cn/playground/)。站点 SVG 调整的构建与检查见[前端维护说明](website/README.md#svg-icons)。请求库版本由候选源码决定，独立于后台模板的版本。

## 版本与基准

最新的 2.x 版本接收安全修复。1.x 已停止维护，请参考[迁移指南](https://request.npora.live/zh-cn/migration/v2/)。2.1.1 补丁更新版本支持说明，并说明 OpenTelemetry 指标插件的默认值。2.1.2 补充 Workers 托管说明，更新 OpenTelemetry 测试依赖，运行时接口不变。首页和调试台显示固定源码的版本。对比表和下载文件保留 2.1.0 的历史实测数据，升级时请勿改写测量版本。

## 构建与预览

用 Node.js 24 在仓库根目录构建。将示例路径换成脚本输出的候选目录。脚本核对固定提交，在候选目录构建静态资源并对站点和状态 Worker 执行 dry-run。

```sh
bash scripts/build-site.sh request
export REQUEST_SOURCE_DIR="$PWD/.build/request.EXAMPLE"
SITE="$REQUEST_SOURCE_DIR/.online/request/website"
npm audit --prefix "$SITE" --audit-level high
npm --prefix "$SITE" test
# 首次运行或升级 Playwright 后安装浏览器
"$SITE/node_modules/.bin/playwright" install chromium firefox webkit
npm --prefix "$SITE" run test:browser
npm --prefix "$SITE" run dev
```

本地预览同时启动站点和独立状态服务。在另一终端从仓库根目录读取同一候选版本并运行兼容检查。以下生产验收命令也沿用该终端中的版本号。

```sh
SITE="$PWD/.build/request.EXAMPLE/.online/request/website"
VERSION=$(node -p 'require(process.argv[1]).version' "$SITE/dist/build.json")
node request/check-compat.mjs "$VERSION" http://127.0.0.1:8787
```

## 部署与旧入口兼容

由 [线上仓库发布流程](../scripts/deploy-sites.md) 上传候选目录中的 `npora-online-request` Worker 和静态资源。域名为 `request.npora.live`，由 `ASSETS` 提供页面，同源 API 通过 `DEMO_STATE` 使用原有 `npora-request-demo-state`。发布 npm 包不会触发网站部署。

```sh
node request/check-compat.mjs "$VERSION" https://request.npora.live https://www.npora.live
```

旧 `www.npora.live/#playground` 由官网页面读取浏览器片段，跳到独立调试台。请求库旧 `/#playground` 和 `/zh-cn/#playground` 也分别跳至对应语言的调试台。旧 `www.npora.live/api` 与 `/api/*` 由官网 Worker 转发到固定的请求库域名，保留 HTTP 方法、请求体、状态、响应头和响应流。兼容脚本在主站验证页面版本与锚点，在每个给定域名验证状态绑定、非 GET 请求体和 SSE。

## 发布验收与回滚

- 将 `REQUEST_SOURCE_DIR` 设为候选检出的绝对路径，在其 `.online/request/website/` 中依次运行 `npm test` 和 `npm run test:browser`。这两个命令都会重新构建同一目录的 `dist`。预览核对页面版本、双语、404 和十个控制台场景，包括状态相关的重试、刷新和限流，以及 SSE、NDJSON、上传和下载。
- 保留 `www.npora.live/#playground` 及旧 `/api` 示例的访问。切换前验证旧入口可达和控制台导航，逐一核对旧 API 路径的方法、请求体、响应状态、响应头和流式数据。兼容方案需覆盖非 GET 请求，页面跳转和 API 行为分别验证。
- 切换前记录当前 Worker 版本并验证候选。旧 Pages 项目已移除。仅回滚到同时带有 `ASSETS` 和 `DEMO_STATE` 的独立版本，避免恢复旧的源站代理。回滚后重新验证构建版本、页面和接口。
