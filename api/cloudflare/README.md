# Cloudflare 演示 API

本目录维护 Npora 在线 Vue/React 演示共用的 Cloudflare Worker API 和 D1 迁移。模板仓库只保留前端 API 契约及 MySQL 初始化/迁移 SQL。源码来源与后续同步约定见 [SOURCE.md](SOURCE.md)。

## 目录

| 目录 | 用途 |
| --- | --- |
| `src/` | HTTP 分发、业务处理、DTO、数据库访问和安全逻辑 |
| `migrations/` | D1/SQLite schema、种子和编号迁移，不适用于 MySQL |
| `tests/` | Worker API 与 SQLite 测试 |
| `integration/` | 完整前端请求联调 |
| `scripts/` | 初始化、打包和 smoke 脚本 |

## 本地检查

需要 Node.js 22.13 或更高版本（Node 24 LTS 推荐）。在此目录执行：

```sh
npm install
npm test
npm run build
```

这些命令只运行本地检查和构建，不会部署远程服务。`.local/`、`.dev.vars`、`.env`、`dist/` 和 `node_modules/` 不提交；演示密码、`AUTH_PEPPER` 及其他密钥不得写入 Git。

同一工作区有已安装依赖的 `admin-template/` 时，可在当前目录运行 `node --test integration/*.test.mjs`。这组测试使用 Vue 模板的真实客户端、内存路由和本地 SQLite，涵盖会话恢复、授权、历史菜单及字典升级。没有可用演示组件的历史记录仍保留在 D1，动态路由、菜单管理和授权选择仅展示客户端支持的页面。新增页面时须同步两个模板和 `src/config/pages.mjs`。

## Vue 与 React 1.3.0 联调

两个演示站的浏览器都请求同源 `/api/auth/login` 和 `/api/auth/session`。前端 Worker 去掉 `/api` 后，分别交给共享 API 的 `POST /auth/login` 和 `GET /auth/session`。检查登录时同时核对会话、菜单和最终页面跳转。PWA 只负责前端更新提示，不缓存登录响应。页面缓存数量和版本检查开关不需要修改 D1。

## 与演示站的关系

- Vue 展示站 `vue.npora.live` 和 React 展示站 `react.npora.live` 共用 `npora-online-vue-api` Worker 与 `npora-online-vue-data` D1。两个前端 Worker 均通过 `API` 服务绑定调用该 Worker。首次准备候选时，从线上仓库根目录运行以下命令，复制 API 源码和迁移并加入每日清理任务。

  ```sh
  VUE_D1_ID="<Vue D1 UUID>" AUTH_PEPPER="<32-byte hex secret>" \
    node vue/prepare-api.mjs
  ```

  不设置 `VUE_DEMO_PASSWORD` 时，种子管理员密码为 `123456`。候选配置中的清理基线应与编号迁移和首次种子保持一致。远程 D1 迁移、种子、Worker Secret 和 API 部署须分别核对目标与授权。
- Vue、React 登录共用 `admin` 超级管理员账号、会话和演示数据；在任一站执行的管理操作都会影响另一站看到的数据。Vue API 的每日清理任务也清理这份共享数据。不要存放真实业务或个人数据。

模板的共同 HTTP 契约以 Vue [`docs/api.md`](https://github.com/npora/admin-template/blob/main/docs/api.md)、[安全说明](https://github.com/npora/admin-template/blob/main/docs/authentication.md)、[RBAC 说明](https://github.com/npora/admin-template/blob/main/docs/rbac.md)和两模板 `database/mysql/` 为准。D1 migration 单独维护，不应用到 MySQL。

受保护的公开演示账号在成功创建会话时只退回本次的账号与 IP 组合计数。失败记录继续保留，同一组合在 15 分钟内累计 5 次失败后受限。每个 IP 仍有 15 分钟 30 次的总额度，Vue 和 React 共享。普通账号、找回密码和验证器操作沿用原有规则。限流后请遵循 `Retry-After`。

已有环境仅更新 Worker 代码时，参阅 [Vue 演示部署说明](../../vue/README.md#仅更新已有共享-api-的代码)。无需重新生成种子。

## 安全与发布

密码哈希、随机会话 Token、限流、TOTP、逐接口权限校验和审计写入都由后端负责。验证器密钥加密 pepper 必须作为 Cloudflare Secret 配置，不能放在前端、源码或示例 `.env` 中。

执行远程 D1 迁移或发布 Worker 前，核对服务名、数据库 UUID、环境、绑定和当前版本，并记录回滚版本。`prepare-api.mjs` 只生成本地候选，不部署。
