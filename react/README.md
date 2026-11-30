# React 后台演示

React 后台在线演示入口为 [react.npora.live](https://react.npora.live/)，也可从[官网演示导航](https://www.npora.live/)进入。Go / Node 后端接入指南在 [react.npora.live/api-guide/](https://react.npora.live/api-guide/)。`source.env` 固定演示使用的 [React 模板源码](https://github.com/npora/admin-template-react)完整提交。
模板仓库维护应用、业务接口契约、MySQL 脚本和依赖锁；本目录维护线上演示版本引用、独立演示配置、预览验收和 Cloudflare 部署。

## 构建和预览

从线上站点仓库根目录运行：

```sh
bash scripts/build-site.sh react
node --test react/worker.test.mjs
```

生产静态文件位于候选源码目录的 `dist/`，其中共用 API 指南输出到 `dist/api-guide/`。只预览静态界面时，
在候选源码目录运行 `npm run preview`。登录和管理操作须通过绑定隔离后端的预览环境验收。

## Cloudflare 接入

`wrangler.jsonc` 声明 Worker、`react.npora.live` 自定义域名、`ASSETS` 静态绑定和 SPA 回退。
在仓库根目录把构建脚本报告的候选目录传给部署脚本：

```sh
bash react/deploy.sh "<候选源码目录>"
```

默认执行 dry-run，使用固定版本 Wrangler。实际部署须获授权，再追加 `--deploy`。
`API` 服务绑定指向独立的 `npora-online-react-api`，首次部署前须在同一账户准备该
后端 Worker，并确认其绑定的是 React 的隔离演示数据库。
[Cloudflare 静态资产路由](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/)
· [Wrangler 自定义域名配置](https://developers.cloudflare.com/workers/wrangler/configuration/#custom-domains)

Worker 去掉同源请求的 `/api` 前缀，保留请求方法、查询和请求体。
跨源请求的 Origin 与预检字段交给后端校验。API 响应不缓存。
配置已启用 Workers 日志和跟踪。上线前验证登录、下发菜单、权限拒绝、刷新深层路由、
独立演示数据和 PWA 更新提示。记录验收通过的提交和部署版本，回滚时按该记录恢复。

## 独立演示 API

API 实现和 D1 迁移由线上仓库统一维护在 [`api/cloudflare/`](../api/cloudflare/)，
不再从 Vue 模板仓库复制。该目录的实现覆盖两套前端共用的接口契约；React
API 候选在此基础上使用独立服务名和 React 专用 D1。
候选目录中的字典种子会转换为等价 `VALUES`，以适配 D1 对 `UNION ALL` 项数的限制。

准备 React API 候选不需要先构建 Vue，也不需要 Vue 模板 checkout：

```sh
node react/prepare-api.mjs
npx --yes wrangler@4.154.0 deploy --config "<API 候选目录>/wrangler.jsonc" --dry-run --no-autoconfig
npx --yes wrangler@4.154.0 d1 migrations apply npora-online-react-data \
  --config "<API 候选目录>/wrangler.jsonc" --local
```

- 省略 `REACT_D1_ID` 时，候选配置使用仅供本地模拟的占位 ID。线上配置需要独立
  `npora-online-react-data` 数据库的实际 UUID。React API Worker 通过服务绑定访问，
  本身没有自定义域名、公开 workers.dev 地址或版本预览地址。
- 首次初始化演示数据时，在受保护的环境中向生成脚本同时提供 `AUTH_PEPPER`
  和 `REACT_DEMO_PASSWORD`。前者是 React 专用的 32 字节随机十六进制 Secret，
  后者须与 React 演示登录页公告的公开密码一致。脚本将密码哈希写入权限为
  `0600` 的 `demo-seed.sql`。Worker 运行时通过平台 Secret 读取同一 pepper。
- 编号迁移应用后，再用 `wrangler d1 execute npora-online-react-data --config
  "<API 候选目录>/wrangler.jsonc" --local --file "<API 候选目录>/demo-seed.sql"`
  初始化本地演示用户。指定了 Wrangler 本地持久化目录时，迁移和初始化须使用同一目录。
- React 演示账号 `admin` 为超级管理员。所有访问者共用该账号和数据，可以执行会改变
  演示状态的管理操作；凭据保护仍由 API 执行。不要在该实例存放真实业务或个人数据。
- 新建数据库时，种子会创建超级管理员。现有数据库须先核对 D1 绑定并备份，再执行
  候选目录中的 `promote-demo-admin.sql`；`rollback-demo-admin.sql` 可恢复到只读角色。
  执行前确认 `admin` 账号恰好存在一条且 React 专用 D1 绑定正确；执行后查询
  `is_super_admin` 和 `admin` 角色关联。脚本不会重建数据库或重置密码。
- API Worker 与前端 Worker 分别部署。先在隔离数据上验证登录、菜单和读写操作，再部署
  API 与前端，并确认公开演示能共享读写状态。

[Cloudflare D1 迁移](https://developers.cloudflare.com/d1/reference/migrations/)
