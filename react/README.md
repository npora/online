# React 后台演示

React 后台在线演示入口为 [react.npora.live](https://react.npora.live/)，也可从[官网演示导航](https://www.npora.live/)进入。Go / Node 后端接入指南在 [www.npora.live/api-guide/](https://www.npora.live/api-guide/)。`source.env` 固定演示使用的 [React 模板源码](https://github.com/npora/admin-template-react)完整提交。
模板仓库维护应用、业务接口契约、MySQL 脚本和依赖锁；本目录维护线上演示版本引用、React 前端配置、预览验收和 Cloudflare 部署。线上构建启用演示登录提示；Vue 与 React 演示共用同一个 API Worker 和 D1 数据库。

构建脚本仅在演示候选的 HTML 中加入 `noindex`，登录页及后台深链接均使用该入口。Worker 将原 `/database/` 和 `/api-guide/` 页面及无尾斜杠、`.html`、`/index.html` 入口以 301 直接跳转至官网的[数据库指南](https://www.npora.live/database/)和 [API 指南](https://www.npora.live/api-guide/)，保留查询参数。静态预览不执行 Worker 重定向。

## 构建和预览

从线上站点仓库根目录运行：

```sh
bash scripts/build-site.sh react
node --test react/worker.test.mjs
```

生产静态文件位于候选源码目录的 `dist/`。只预览静态界面时，
在候选源码目录运行 `npm run preview`。登录和管理操作使用线上共享演示 API 与数据库，修改会影响两个演示站的访客可见数据。

## Cloudflare 接入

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

## 共用演示 API

API Worker 与 D1 migrations 在 [`api/cloudflare/`](../api/cloudflare/) 统一维护。
Vue 与 React 前端都通过 Cloudflare service binding 调用 `npora-online-vue-api`，
共用 `npora-online-vue-data` 中的 `admin` 超级管理员账号、会话与演示数据。
只需部署 React 前端 Worker 时，不要创建或迁移第二套 API/D1。

两个站的登录入口都显示公开演示凭据。所有访客使用相同管理员权限；新增、编辑或删除
操作会反映到另一个站的演示数据中。Vue API 的每日清理任务也会作用于共享数据。请勿在
演示实例保存真实业务或个人数据。

[Cloudflare D1 迁移](https://developers.cloudflare.com/d1/reference/migrations/)
