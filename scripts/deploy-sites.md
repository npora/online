# 四站发布与恢复

工作流为 `.github/workflows/deploy.yml`。仅允许当前 `main`，拒绝旧提交的重新运行。生产环境使用 GitHub Environment `production`，应限制到受保护的 main，并保持单一发布入口。

1. 在生产环境设置 `CLOUDFLARE_API_TOKEN`，限定目标账户，授予 Workers Scripts Edit。仓库 Secret `CF_ACCOUNT_ID` 指向同一账户。监控令牌单独维护。构建、测试和恢复缓存步骤均不注入部署凭据。
2. 初次使用先手动运行 Publish four websites。push 自动发布仅在仓库变量 `ENABLE_CF_DEPLOY=true` 时生效。关闭该变量可暂停自动发布，已运行的任务仍会继续。
3. 如果没有匹配线上 sw.js 的缓存，默认用本次构建的资源启动。若线上模板版本不同，设置 `CF_PREVIOUS_SHA` 为上次发布所用 online 完整提交，仅从 main 历史读取旧版的两个 source.env。确认成功后清除此变量。首次必须匹配入口和全部旧哈希文件的内容，否则停止，禁止跳过保留。缓存仅保存最近一次成功发布的纯净构建资源，发布目录额外保留上一版哈希 JS 和 CSS。
4. 生产构建对 Request 站点依赖运行 `npm audit --audit-level high`，审计失败会阻止发布。在隔离候选目录运行 Request Worker 本地预览测试及浏览器验收。读取四个 Worker 当前部署，拒绝分流中或无历史版本的目标。上传全部候选版本后再依次切换 Request、Vue、React 和官网。Request 的脚本、静态资源和 DEMO_STATE 绑定随同一版本发布。保持现有触发器、路由、共享 API、D1、状态 Worker 和定时任务不变。
5. 逐项核实部署 ID，核实 Request 构建信息、后台 sw.js、四站页面、Request 的状态绑定、QUERY、上传、SSE、旧官网 API 和两条共享 API 健康检查。失败时逆序恢复本次已确认的变更，恢复后查询控制面验证版本。操作过程中不要另行发布。GitHub 并发组只能串行化本工作流，Cloudflare 读取版本和切换流量之间仍存在短暂竞争窗口。

## Request 回滚边界

2026 年 12 月 22 日已完成独立 Worker 迁移。旧 Pages 项目已删除。回滚前核对目标版本同时具备 `ASSETS` 和 `DEMO_STATE`，且状态服务绑定有效。旧代理版本不再可用。切换后按[兼容检查](../request/README.md)复验双语页面、同源请求、旧官网 API 和流式响应。

## 异常恢复

若出现外部版本、API 未能确认结果、运行器被终止或回滚失败，关闭自动发布并人工核对。根据运行记录中的 run ID 和 attempt，在 Cloudflare 找到标记 `online-<run ID>-<attempt>` 的部署及其直接前任。仅在当前生产仍属于该次任务时，按官网、React、Vue、Request Worker 的逆序恢复。Worker 重新将 100% 流量指向旧版本。再次核对生产版本并运行 `node scripts/health-sites.mjs`。预览和未接流量的候选不需要回滚。手动取消或运行器中断无法保证自动恢复。

本地离线验证使用 `node --test scripts/deploy-sites.test.mjs scripts/prepare-admin-assets.test.mjs` 及 `bash -n scripts/deploy-build.sh`。模拟测试不访问生产。正式验证以 Actions 运行和公开站点验收为准。

参考 [Workers 版本与部署](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/)。
