# React 后台演示

React 后台在线演示入口为 [react.npora.live](https://react.npora.live/)，也可从[官网演示导航](https://www.npora.live/)进入。Go / Node 后端接入指南在 [www.npora.live/api-guide/](https://www.npora.live/api-guide/)。`source.env` 固定演示使用的 [React 模板源码](https://github.com/npora/admin-template-react)完整提交。
模板仓库维护应用、业务接口契约、MySQL 脚本和依赖锁；本目录维护线上演示版本引用、React 前端配置、预览验收和 Cloudflare 部署。线上构建启用演示登录提示。登录页及后台顶部提醒访客两站公开数据每日北京时间 00:00 重置，请勿填写真实信息。纯净模板默认隐藏提示。Vue 与 React 演示共用同一个 API Worker 和 D1 数据库。

构建脚本仅在演示候选的 HTML 中加入 `noindex`，登录页及后台深链接均使用该入口。Worker 将原 `/database/` 和 `/api-guide/` 页面及无尾斜杠、`.html`、`/index.html` 入口以 301 直接跳转至官网的[数据库指南](https://www.npora.live/database/)和 [API 指南](https://www.npora.live/api-guide/)，保留查询参数。本地隔离预览会拦截外部跳转并返回 404。

## 固定版本与演示配置

[源码固定文件](source.env)记录完整模板提交。构建脚本检出后验证提交，再通过 `npm ci` 按候选的 `package-lock.json` 安装请求库和其他依赖。核对线上版本时以候选提交和发布记录为准。模板版本和请求库版本可以在候选源码目录运行以下命令查看。

```sh
node -p 'require("./package.json").version'
node -p 'require("./package-lock.json").packages["node_modules/@npora/request"].version'
```

[构建脚本](../scripts/build-site.sh) 对 React 与 Vue 均启用 `VITE_DEMO_ENABLED=true`，指定 `VITE_API_PREFIX=/api` 和 `VITE_AUTHENTICATOR_ENABLED=false`。公开演示凭据和验证器入口的显示由前端控制，实际登录、会话和权限由共享 API 校验。模板默认隐藏演示提示。

## 构建和预览

从线上站点仓库根目录运行：

```sh
bash scripts/build-site.sh react
node --test react/worker.test.mjs
```

## 本地隔离预览

在此仓库根目录使用 Node.js 24 运行 `npm run preview:react -- "<候选源码目录>"`。省略目录时从 `.build/react.*` 选择最近生成入口的候选。访问 `http://127.0.0.1:4174`，使用页面上的公开演示账号。预览通过本地前端 Worker 调用实际 API 处理器，使用独立内存 SQLite，重启即清空，两站预览互不影响，不绑定生产 D1。使用 `node --test scripts/preview-admin.test.mjs` 验证登录及会话隔离。生产站仍共用 API 和 D1。

## Cloudflare 接入

生产环境使用[四站发布流程](../scripts/deploy-sites.md)。单独发布 React 时，先确认自动发布没有运行，并保留上一个已验证的 Worker 版本。

`wrangler.jsonc` 声明 Worker、`react.npora.live` 自定义域名、`ASSETS` 静态绑定和 SPA 回退。
在仓库根目录把构建脚本报告的候选目录传给部署脚本：

```sh
bash react/deploy.sh "<候选源码目录>"
```

默认执行 dry-run，使用固定版本 Wrangler。实际部署须获授权，再追加 `--deploy`。
`API` 服务绑定指向 Vue 与 React 共用的 `npora-online-vue-api`。该 API 使用
`npora-online-vue-data`；两站登录同一 `admin` 超级管理员账号并读写同一份演示数据。
[Cloudflare 静态资产路由](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/)
· [Wrangler 自定义域名配置](https://developers.cloudflare.com/workers/wrangler/configuration/#custom-domains)

Worker 去掉同源请求的 `/api` 前缀，保留请求方法、查询和请求体。
跨源请求的 Origin 与预检字段交给后端校验。API 响应不缓存。
配置已启用 Workers 日志和跟踪。上线前验证登录、下发菜单、权限拒绝、刷新深层路由、
共享演示数据和 PWA 更新提示。记录验收通过的提交和部署版本，回滚时按该记录恢复。

### 页面缓存与更新验收

- 保持 `VITE_PWA_ENABLED=true`。用两个浏览器标签页打开旧版，一个确认刷新，另一个应保留输入并独立提示。切换路由时不应预下载全部业务页面。
- `VITE_PAGE_CACHE_LIMIT=10` 默认保留最近使用的十个非活动页面实例，只有启用 `keepAlive` 的页面参与。可用独立测试构建把上限设为 `1`，依次打开三个可缓存页面，确认第一个标签仍可见，重新访问时组件已重建。
- 在个人中心修改昵称，尝试刷新权限并取消，检查输入仍在且没有发出会话刷新请求。测试使用隔离数据，详见[双端验收清单](../admin-parity.md)。

### 字典与会话

React 1.3.0 开始提供 `useDict` 和 Ant Design `DictTag`。在隔离预览中，使用业务选项接口 `GET /api/system/dictionaries/sys_notice_type` 核对启用项。修改字典条目后检查已挂载的字典组件是否获取新标签，退出后确认旧会话数据不再展示。类型和条目维护需要对应的管理权限。

### 跨版本懒加载

部署脚本先复制当前候选到临时目录，再补入上次发布的带哈希文件名的 JS 和 CSS。旧标签页可继续加载上一版脚本和样式。HTML、Service Worker、源码映射和压缩副本均只用当前候选。若两个版本同路径的内容不同，脚本停止。更早的页面需在保存工作后刷新。

只有 Wrangler 发布成功才替换本机的 `.build/react-published-assets.json`，文件仅保存本次候选的原始分块及校验信息。dry-run 优先使用本地快照。实际发布会通过 HTTPS 读取线上 `sw.js` 并核对 SHA-256。首次升级或回滚后，如快照不匹配，脚本会在 `.build/react.*/dist/` 查找与线上一致的原始构建。演示候选须启用 PWA。

换机器或使用临时 CI 时，先从可信构建环境恢复上述快照或原始候选。缺少匹配构建时，dry-run 会警告，实际发布会停止。仅在首次上线或确定需要立即下架旧资源时，可显式设置 `NPORA_SKIP_PREVIOUS_ASSETS=1` 跳过本次保留。不要并行发布同一站点。运行 `node --test scripts/prepare-admin-assets.test.mjs` 可在临时目录验证跨版保留和冲突保护。

## 共用演示 API

API Worker 与 D1 migrations 在 [`api/cloudflare/`](../api/cloudflare/) 统一维护。
Vue 与 React 前端都通过 Cloudflare service binding 调用 `npora-online-vue-api`，
共用 `npora-online-vue-data` 中的 `admin` 超级管理员账号、会话与演示数据。
只需部署 React 前端 Worker 时，不要创建或迁移第二套 API/D1。

两个站的登录入口都显示公开演示凭据。任一站成功提交的数据改动会影响另一站。每日重置由共享 API 统一执行，React 前端无需另设清理任务。测试写入、撤销会话和权限变更时请使用本地隔离预览。

[Cloudflare D1 迁移](https://developers.cloudflare.com/d1/reference/migrations/)
