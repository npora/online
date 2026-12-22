# 本地 MySQL 联调

Vue 和 React 1.3.0 共用一套 [接口定义](openapi.json)。[Node.js](node/README.md) 和 [Go](go/README.md) 示例各自使用独立的 MySQL 卷。仓库的 [MySQL 集成工作流](../.github/workflows/mysql.yml) 在 MySQL 8.4 上分别运行两套前端和一次性写入测试。线上演示使用独立的 [D1 实现](../api/cloudflare/README.md)。

安装 Docker Compose v2 和 OpenSSL，在本目录运行 `sh local.sh node` 或 `sh local.sh go`。默认读取同级工作区的 Vue 模板 SQL，独立克隆时请把 TEMPLATE_SQL 设为已检查的模板 database/mysql 绝对路径。仅限开发机。服务绑定 127.0.0.1:8080，数据库不发布端口。两端分别使用独立卷和随机生成的本地密钥，请保留 .local-*.env，不要分享或提交。

```sh
sh local.sh node
curl --fail http://127.0.0.1:8080/health
API_PORT=8081 sh local.sh go
curl --fail http://127.0.0.1:8081/health
```

首次启动在空卷里按编号导入模板和运行时迁移。用 `sh local.sh node down` 或 `sh local.sh go down` 停止服务，保留卷。已有卷需单独核对迁移，重启不会重复初始化。请勿将演示账号用于真实部署。

前端开发环境的 VITE_API_URL 指向对应的回环地址。若已构建两套纯净模板并安装 request/website 的开发依赖，在 online 仓库根目录执行 `LOCAL_API_PORT=8080 node scripts/check-admin.mjs --clean --mysql`。仅对全新隔离示例库运行，测试会使用公开演示账号，检查登录、会话、菜单、桌面和手机页面及退出。另一个实现将端口换为 8081。
