# Npora Go API 示例

Go + MySQL 后端示例，按 Vue/React 共享接口契约逐步实现。接口契约以 `admin-template/docs/api.md`、`authentication.md`、`rbac.md` 和 `dictionaries.md` 为准；业务表由模板 SQL 初始化，令牌会话、登录限流等后端专属表由 `../mysql/` 中线上仓库共享迁移维护。**当前实现尚未覆盖完整契约，不应直接作为完整后台后端使用。**

使用 Vue 和 React 1.3.0 联调时，可先按[本地 MySQL 指南](../README.md)启动隔离服务，再对照 [OpenAPI](../openapi.json) 核查请求和响应。写入测试只用于一次性本地库。

## 运行环境和数据库

- Go 1.26+
- MySQL 8.0.16+
- 在新数据库初始化时，从模板仓库取得官方 SQL，并创建空数据库后执行模板初始化脚本：

  ```sh
  git clone --depth 1 --branch v1.3.0 https://github.com/npora/admin-template.git /tmp/npora-admin-template
  cd /tmp/npora-admin-template
  mysql -u root -p -e "CREATE DATABASE npora_admin CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"
  sh database/mysql/init.sh --user root --password npora_admin
  mysql --default-character-set=utf8mb4 -u root -p npora_admin < database/mysql/05-authenticator.sql
  ```

  `init.sh` 应用基础初始化及常规索引。Go 登录还要检查验证器绑定状态，因此需执行 `05-authenticator.sql`。执行前请阅读[模板 MySQL 指南](https://github.com/npora/admin-template/blob/v1.3.0/database/mysql/README.md)并确认数据库为空。
- 回到 `online-npora/` 仓库根目录执行 `mysql --default-character-set=utf8mb4 -u root -p npora_admin < api-examples/mysql/0001_auth_runtime.sql`，创建会话与限流表。再在模板克隆目录依次执行 `08-audit-logs.sql`、`09-session-management.sql`；Go 角色授权和管理员撤销会话会与审计记录事务提交。`10-audit-lookup-indexes.sql` 是可选查询索引迁移。

模板 SQL 和迁移使用数据库管理员执行；应用本身使用权限较小的专用账号。用强密码创建账号，只授予应用所需的 DML 权限（如果 Go 服务与 MySQL 不在同一台机器，把 `127.0.0.1` host 限定为 Go 服务的固定地址）：

```sh
mysql -u root -p -e "CREATE USER 'npora'@'127.0.0.1' IDENTIFIED BY '替换为openssl生成的强密码'; GRANT SELECT, INSERT, UPDATE, DELETE ON npora_admin.* TO 'npora'@'127.0.0.1';"
```

密码可用 `openssl rand -hex 24` 生成；将同一密码填入 `.env` 的 `MYSQL_DSN`，例如 `npora:生成的密码@tcp(127.0.0.1:3306)/npora_admin?charset=utf8mb4&parseTime=true&loc=UTC`。不要用该应用账号执行建表或迁移。

模板 SQL 不创建用户。仅 `APP_ENV=development` 时，Go API 首次启动会在数据库级命名锁保护下检查 `sys_user`：仅当表中没有任何用户记录时，创建 `admin` 超级管理员（密码仅保存 bcrypt 哈希），并关联种子中的 `admin` 角色；数据库已有账号或软删除记录时绝不覆盖。初始登录为 `admin` / `123456`，只用于本地隔离演示，首次登录后应立即修改密码。`APP_ENV=production` 时绝不执行弱口令 bootstrap；生产账号应由部署者通过独立安全流程创建，且上线前必须替换 Token pepper、配置 HTTPS 和限制管理入口。监听 `0.0.0.0` 仅用于本地局域网开发，不代表可直接公网暴露。

## 快速开始

先复制环境文件，再替换所有占位值。分别生成 Token pepper 和 TOTP 加密密钥（AUTH_TOTP_ENABLED=true 时可创建绑定，请勿复用密钥）：

```sh
openssl rand -hex 32
```

`TOKEN_PEPPER` 必须使用输出的完整 64 位十六进制字符串；服务启动时会拒绝占位符、长度错误或非十六进制值。将两次独立生成的输出分别填入 `.env` 的 `TOKEN_PEPPER`、`TOTP_ENCRYPTION_KEY`，并把 `MYSQL_DSN` 改为上一步创建的应用账号。不要提交 `.env`。

```sh
cp .env.example .env
go mod download
```

配置 `.env` 后启动：

```sh
go run ./cmd/server
```

Vue 或 React 模板 `.env.development` 中将 `VITE_API_URL` 配置为后端地址。与前端在同一台机器开发时可用 `http://localhost:8080`；局域网设备访问时改为服务端局域网 IP，并将该前端来源加入 `APP_ORIGINS`。生产环境推荐使用同源反向代理。

开发代理保留 `/api` 即可。登录后用 `GET /api/auth/session` 确认会话和菜单。所有接口同时支持无前缀路径以兼容旧版 Vue。

健康检查：

```sh
curl http://localhost:8080/health
```

## 当前接口覆盖

- 登录、会话、动态菜单、用户、角色、部门、字典、菜单、操作审计及权限预览共用 Vue 与 React 的接口。角色和菜单停用、祖先缺失、非法组件均不可授予访问。登录和凭据操作分别按直连 IP 及账号与 IP 组合持久计数，15 分钟内允许 30 和 5 次，成功返还本次额度。超限响应 429 与 Retry-After。部署在反向代理后需评估共享来源地址的限流影响。
- 已有 bcrypt 密码可继续使用，创建用户和改密时改用 scrypt。开启验证器请在服务端设置 `AUTH_TOTP_ENABLED=true` 并提供独立的 32 字节十六进制密钥，同时打开前端验证器入口。个人绑定需在 5 分钟内确认动态码。超级管理员为普通用户创建绑定立即生效。已启用的动态码不会因开关关闭而绕过，须保留原加密密钥。
- 绑定、解绑、密码重置会撤销目标会话并在事务中记录成功审计。动态码按 30 秒时间步核验，允许前后一个时间步，已使用或更早的时间步不可重复使用。
- 使用 `go test ./...` 验证基础逻辑。仅在隔离测试环境设置 `NPORA_TEST_MYSQL_ADDR=127.0.0.1:端口` 并运行 `go test -count=1 ./...` 可额外执行 MySQL 集成测试。要求本地临时 MySQL 实例允许 root 无密码登录，模板源码位于同级 admin-template 仓库。测试新建随机数据库，结束后仅清理本次新建的库。
- 测试覆盖菜单路径冲突和重定向循环、授权来源、用户筛选、部门及用户编辑、验证器重放拒绝、失败审计和登录限流。上线前应完成双端完整验收，生产密钥只通过私密环境变量注入。
