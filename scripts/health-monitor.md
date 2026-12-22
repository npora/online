# 公开站点巡检

主分支的 Public site health 工作流每小时第 8、23、38、53 分钟共检查七个端点，覆盖官网首页、Request 首页的控制台标记、Request 的 `/api/health` 状态服务就绪标记和 Vue、React 登录页的入口脚本标记，同时从两个演示域名分别读取共享的 `/api/health`，检查 D1 状态。只发送公开 GET，不登录、不写入、不读取密钥。每次请求限时 10 秒，失败后等 2 秒再试一次。持续失败会使工作流失败。此检查不执行前端脚本，也不验证登录和写入功能。

每天 UTC 01:17 独立检查 Analytics 只读令牌的登记到期日，距到期 14 天以内或已过期时工作流失败。默认日期为 2027-03-16，按 UTC 日历计算。轮换后在 Actions 仓库变量 `CF_ANALYTICS_EXPIRES_ON` 填写新的 YYYY-MM-DD 日期。该日期由维护者登记，令牌实际可用性由[分析监控](monitor-cloudflare.md)验证。

在 GitHub Actions 手动运行主分支工作流会检查公开端点及两类凭据的登记到期日。请关注失败通知，投递取决于个人 GitHub 通知设置。用 Node.js 24 在仓库根目录复查：

```sh
node --test scripts/health-sites.test.mjs
node scripts/health-sites.mjs
node scripts/health-sites.mjs --expiry
node scripts/health-sites.mjs --expiry --deploy
```

生产部署令牌也独立检查到期日，默认 2027-03-16，轮换后更新仓库变量 `CF_DEPLOY_EXPIRES_ON`。
