# 请求库展示站

本站介绍 [`@npora/request`](https://github.com/npora/request) 并提供可运行的请求控制台，线上入口为 [request.npora.live](https://request.npora.live/)，也可从[官网演示导航](https://www.npora.live/)进入。构建使用 [source.env](source.env) 中指定的请求库提交。请求库源码、API 契约和 npm 发布归 [npora/request](https://github.com/npora/request) 管理；本目录负责请求库在线展示源码、锁文件、Functions、状态 Worker、站点验收和 Cloudflare 部署。

## 多语言和搜索入口

英文首页、配置、API 参考、功能页和调试台分别使用 `/`、`/docs/`、`/api/`、`/features/` 和 `/playground/`。新增 2.x 升级页 `/migration/v2/` 和本地工具 `/tools/`。专项指南提供 `/migration/axios/` 和 `/streaming/`，覆盖 Axios 迁移、Vue 与 React 的请求取消和流式响应。简体中文地址统一添加 `/zh-cn` 前缀。构建从同一套路由和翻译生成十八份静态 HTML、互相对应的 hreflang、独立 canonical 和 `/sitemap.xml`，分享图为 `/request-card.png`。调试台切换语言保留正在运行的请求，首页切换语言保留录制脚本。调试台可通过 `?scenario=sse` 指定场景，用户点击运行才会发出测试请求。API 文档使用末尾斜杠，控制台请求仍使用原有 `/api/*` 服务地址。

中文入口可直接访问[配置文档](https://request.npora.live/zh-cn/docs/)、[API 参考](https://request.npora.live/zh-cn/api/)、[功能指南](https://request.npora.live/zh-cn/features/)和[在线调试台](https://request.npora.live/zh-cn/playground/)。站点 SVG 调整的构建与检查见[前端维护说明](website/README.md#svg-icons)。请求库版本由候选源码决定，独立于后台模板的版本。

## 版本与基准

最新的 2.x 版本接收安全修复。1.x 已停止维护，请参考[迁移指南](https://request.npora.live/zh-cn/migration/v2/)。2.1.1 补丁更新版本支持说明，并说明 OpenTelemetry 指标插件的默认值。首页和调试台显示固定源码的版本。对比表和下载文件保留 2.1.0 的历史实测数据，升级时请勿改写测量版本。

## 构建与预览

在 `online-npora` 根目录运行以下命令。第二步使用构建脚本输出的候选检出路径。构建与部署仍使用 `request/pages.sh` 入口，站点通过 `REQUEST_SOURCE_DIR` 打包该检出的库源码。

```sh
bash scripts/build-site.sh request
bash request/pages.sh check .build/request.EXAMPLE
bash request/pages.sh preview .build/request.EXAMPLE
VERSION=$(node -p "require('./.build/request.EXAMPLE/.online/request/website/dist/build.json').version")
node request/check-compat.mjs "$VERSION" http://127.0.0.1:8787
```

本地预览启动 Pages Functions 和本地状态 Worker。版本参数取候选检出的 `.online/request/website/dist/build.json`。预检包含 Functions 构建及状态 Worker dry-run。静态产物保留 `_headers`、`_routes.json`、`404.html` 和 `build.json`，Pages 从候选检出的 `.online/request/website/` 读取 `functions/` 和 `wrangler.jsonc`。

## 部署与旧入口兼容

获准部署后，使用已核对的 Pages 项目和分支，先发预览分支，再按授权发布生产分支。Pages 项目保留 Git 关联，已关闭源仓库生产与预览分支的自动部署，清空旧的构建命令与根目录。站点由本仓库的 `request/pages.sh` 使用固定提交构建并上传。发布 npm 包不会更新站点。生产继续核对 `DEMO_STATE` 连接 `npora-request-demo-state` Worker 的 `DemoState` 类及现有 SQLite 类迁移状态，预览使用独立状态。 [Cloudflare Git 集成说明](https://developers.cloudflare.com/pages/configuration/git-integration/#disable-automatic-deployments) · [本地接口说明](website/cloudflare.md)

```sh
bash request/pages.sh deploy .build/request.EXAMPLE npora request-migration
VERSION=$(node -p "require('./.build/request.EXAMPLE/.online/request/website/dist/build.json').version")
node request/check-compat.mjs "$VERSION" https://request.npora.live https://www.npora.live
```

`request.npora.live` 使用本目录的 Worker，自定义域名转发到固定的 Pages 源站 `npora.pages.dev`，保留 Functions 和状态绑定，`www.npora.live` 由总官网接管。旧 `www.npora.live/#playground` 由官网页面读取浏览器片段，跳到独立调试台。请求库旧 `/#playground` 和 `/zh-cn/#playground` 也分别跳至对应语言的调试台。旧 `www.npora.live/api` 与 `/api/*` 由官网 Worker 转发到固定的请求库域名，保留 HTTP 方法、请求体、状态、响应头和响应流。兼容脚本在主站验证页面版本与锚点，在每个给定域名验证状态绑定、非 GET 请求体和 SSE。

## 迁移验收

- 将 `REQUEST_SOURCE_DIR` 设为候选检出的绝对路径，在其 `.online/request/website/` 中依次运行 `npm test` 和 `npm run test:browser`。这两个命令都会重新构建同一目录的 `dist`。预览核对页面版本、双语、404 和十个控制台场景，包括状态相关的重试、刷新和限流，以及 SSE、NDJSON、上传和下载。
- 保留 `www.npora.live/#playground` 及旧 `/api` 示例的访问。切换前验证旧入口可达和控制台导航，逐一核对旧 API 路径的方法、请求体、响应状态、响应头和流式数据。兼容方案需覆盖非 GET 请求，页面跳转和 API 行为分别验证。
- 切换前记录 Pages 与状态 Worker 的可回滚版本。预览通过后才切换域名和发布入口，最终核对实际域名、`build.json` 版本和 API 行为，再更新官网及请求库文档。
