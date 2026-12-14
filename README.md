# Npora Online

本仓库管理 Npora 总官网、Vue 后台演示、React 后台演示和请求库控制台的线上部署。各站页面和应用源码归对应项目仓库维护，演示构建引用已核对的源码版本；本仓库负责线上入口、演示配置、预览和部署。

| 目录 | 职责与线上入口 | 对应源码 |
| --- | --- | --- |
| [`www/`](www/README.md) | 总官网、项目介绍与演示导航：[www.npora.live](https://www.npora.live/) | [官网部署源码](https://github.com/npora/online/tree/main/www)；[生成器](https://github.com/npora/create-admin) |
| [`vue/`](vue/README.md) | Vue 后台在线演示：[vue.npora.live](https://vue.npora.live/) | [Vue 后台模板](https://github.com/npora/admin-template) |
| [`react/`](react/README.md) | React 后台在线演示：[react.npora.live](https://react.npora.live/) | [React 后台模板](https://github.com/npora/admin-template-react) |
| [`request/`](request/README.md) | 请求库在线介绍与控制台：[request.npora.live](https://request.npora.live/) | [请求库与 API 文档](https://github.com/npora/request) |
| [`api/cloudflare/`](api/cloudflare/README.md) | Vue/React 在线演示共用的 Cloudflare Worker API 与 D1 迁移 | Vue 模板接口契约；仅供 D1，不是 MySQL SQL |
| `api-examples/node/` | Node.js + MySQL 后端示例源码 | Vue 模板 API 契约与 MySQL SQL；实现状态见目录 README |
| `api-examples/go/` | Go + MySQL 后端示例源码 | Vue 模板 API 契约与 MySQL SQL；实现状态见目录 README |
| [API 指南](www/public/api-guide/) 与 [数据库指南](www/public/database/) | 官网统一发布 Vue 与 React 的共用指南 | 同步到 `www/` 的 Vue、React 入口链接 |

Go 和 Node 示例正在开发与契约核对中；在各自 README 列出的接口覆盖和本地运行步骤验收完成前，不把它们宣传为完整可用的后台 API。

## 构建迁移候选版本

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
| Preview command | `npm run preview:vue` |

根目录的 `package.json` 只提供 Cloudflare Builds 入口。构建脚本会按 `vue/source.env` 获取固定的 Vue 模板提交、构建静态资源并运行清理回归；部署脚本随后将该候选版本发到 `admin-demo`。预览 URL 已关闭，生产站点保持公网可访问，不配置 IP 白名单或 Cloudflare Access。构建脚本按 `vue/source.env` 生成候选版本并发布到绑定 `vue.npora.live` 的 `admin-demo` Worker；同源 API 转发到 Vue 与 React 共用的 `npora-online-vue-api`，两套前端共用 `npora-online-vue-data` D1；清理 Cron 仅由该 API Worker 持有。旧 `npora-admin-api-test` 与独立清理 Worker 在新站验证成功后退役，旧 D1 暂作回滚保留。

## 双端验收

[Vue 与 React 页面、组件和功能对照](admin-parity.md)列出隔离浏览器测试、共用 API 验收方式和生产检查范围。
