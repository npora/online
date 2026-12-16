# Npora Online

这里维护 [Npora 官网](https://www.npora.live/)与 [Request 展示站](https://request.npora.live/zh-cn/)的页面源码、两套后台演示、共享 API 及部署脚本。后台模板和请求库分别由各自仓库发布。构建演示时使用对应的 `source.env` 固定源码提交。

| 目录 | 职责与线上入口 | 对应源码 |
| --- | --- | --- |
| [`www/`](www/README.md) | 总官网、项目介绍与演示导航：[www.npora.live](https://www.npora.live/) | [官网部署源码](https://github.com/npora/online/tree/main/www)；[生成器](https://github.com/npora/create-admin) |
| [`vue/`](vue/README.md) | Vue 后台在线演示：[vue.npora.live](https://vue.npora.live/) | [Vue 后台模板](https://github.com/npora/admin-template) |
| [`react/`](react/README.md) | React 后台在线演示：[react.npora.live](https://react.npora.live/) | [React 后台模板](https://github.com/npora/admin-template-react) |
| [`request/`](request/README.md) | 请求库在线介绍与控制台：[request.npora.live](https://request.npora.live/) | [请求库与 API 文档](https://github.com/npora/request) |
| [`api/cloudflare/`](api/cloudflare/README.md) | Vue/React 在线演示共用的 Cloudflare Worker API 与 D1 迁移 | Vue 模板接口契约；仅供 D1，不是 MySQL SQL |
| [Node.js 示例](api-examples/node/README.md) | Node.js + MySQL 后端示例源码 | Vue 模板 API 契约与 MySQL SQL；实现状态见目录 README |
| [Go 示例](api-examples/go/README.md) | Go + MySQL 后端示例源码 | Vue 模板 API 契约与 MySQL SQL；实现状态见目录 README |
| [API 指南](www/public/api-guide/) 与 [数据库指南](www/public/database/) | 官网统一发布 Vue 与 React 的共用指南 | 同步到 `www/` 的 Vue、React 入口链接 |

Go 和 Node 示例正在开发与契约核对中；在各自 README 列出的接口覆盖和本地运行步骤验收完成前，不把它们宣传为完整可用的后台 API。

## Request 2.1.1

[请求库接入示例](https://www.npora.live/request/)使用 `@npora/request` 2.1.1。这个文档补丁明确了 2.x 的维护状态、[从 1.x 升级的步骤](https://request.npora.live/zh-cn/migration/v2/)和 OpenTelemetry 的默认指标约定。Vue 与 React 模板 1.2.2 的锁文件仍使用 2.1.0。

## 后台 1.2.2 升级检查

1. 对照 Vue 与 React 的 `v1.2.2` 标签，分别核对两个 `source.env` 的完整提交号。生成器和模板发版不会自动替换已部署的页面。
2. 构建两套演示，验证缓存淘汰、未保存编辑提示、断网恢复及多标签更新。此轮前端升级不需要重新初始化共享数据库。
3. 发布前保留与线上 `sw.js` 匹配的原始候选或资源快照。临时构建环境也需要恢复该快照。具体步骤见 [Vue 部署](vue/README.md#跨版本懒加载)和 [React 部署](react/README.md#跨版本懒加载)。

## 构建候选版本

使用满足 Vue Cloudflare 构建要求的 Node.js 24.22.0 或更新的 24.x。构建脚本从对应目录的 `source.env` 读取固定的提交号，在忽略跟踪的 `.build/` 内创建独立检出目录。构建和预检在本地执行。

```sh
bash scripts/build-site.sh vue
bash scripts/build-site.sh react
bash scripts/build-site.sh request
```

[API 指南](https://www.npora.live/api-guide/)与[数据库指南](https://www.npora.live/database/)由官网发布。旧 admin、Vue、React 指南入口永久跳转到官网对应页面，旧 admin 的其他页面跳转到 Vue。两个演示站由本仓库的固定版本候选构建并部署，共用 `npora-online-vue-api` 与 `npora-online-vue-data`。后续发布先验证候选产物和回滚版本，再部署到对应域名。

## Vue Worker 的 Cloudflare Builds 配置

`admin-demo` 应从本仓库部署，不再直接连接 `npora/admin-template`。在 Cloudflare 的 Worker Settings → Builds 中配置：

| 字段 | 值 |
| --- | --- |
| Git repository | `npora/online` |
| Production branch | `main` |
| Root directory | `/` |
| Build command | `npm run build:vue` |
| Deploy command | `npm run deploy:vue` |
| Preview command | `npm run preview:vue -- "<候选源码目录>"` 或 `npm run preview:react -- "<候选源码目录>"`，使用隔离测试数据 |

根目录的构建命令记录 Vue 候选路径，部署命令读取这份记录。首次切换构建来源时，先停用重复发布任务。在共享 API Worker 上只保留一处演示清理 Cron。

## 双端验收

[Vue 与 React 页面、组件和功能对照](admin-parity.md)列出隔离浏览器测试、共用 API 验收方式和生产检查范围。

## 本地回归

- [两套后端本地联调](api-examples/README.md)和 [OpenAPI 3.1](api-examples/openapi.json)。仅在一次性空库对本机服务执行写入测试。
- [容量和长时间运行](scripts/stress-admin.md)与[只读监测](scripts/monitor-cloudflare.md)。
- `node scripts/check-release.mjs` 对比公开发布、站点构建和源版本固定值，不发起部署。
