# Cloudflare 只读监测

独立工作流 [Optional Cloudflare analytics](../.github/workflows/monitor-cloudflare.yml) 按需启用，不参与构建、部署、回滚或数据库迁移。脚本只向 Cloudflare GraphQL Analytics 发送查询，不调用业务接口。它不读取 Wrangler 登录信息。

分析任务统计 Worker 调用。需要确认浏览器入口或 API 是否正常时，同时查看[七个公开端点的巡检](health-monitor.md)。

## 配置

1. 为目标账户创建只含 Account Analytics Read 权限的令牌，权限范围限定在该账户。把令牌和账户 ID 分别写入 GitHub Actions 仓库 Secrets 的 `CF_ANALYTICS_TOKEN` 和 `CF_ACCOUNT_ID`。不要提交凭据或在日志中打印。
2. 从 main 分支手动运行一次工作流。两项凭据缺任意一项都会输出 Skipped 并正常退出。此时没有查询指标。
3. 如需定期监测，设置 Actions 仓库变量 `ENABLE_CF_MONITOR=true`。计划在每小时第 26 分钟执行，实际时间取决于 GitHub 队列。删除该变量可停用定时查询。工作流失败通知取决于 GitHub 通知偏好，没有配置外部通知渠道。

本地使用 Node.js 24。在仓库根目录运行 `node --test scripts/monitor-cloudflare.test.mjs` 仅使用模拟数据。配置上述两个环境变量后，运行 `node scripts/monitor-cloudflare.mjs` 才会读取账户指标。

## 指标和提醒

| 可选变量 | 默认值 | 触发条件 |
| --- | ---: | --- |
| WORKER_ERROR_PERCENT | 1 | 单个 Worker 过去一小时的 errors / requests 达到 1% |
| D1_ROWS_READ_ALERT | 4000000 | 账户在当日 UTC 累计读取行数达到阈值 |
| D1_ROWS_WRITTEN_ALERT | 80000 | 账户在当日 UTC 累计写入行数达到阈值 |

阈值通过同名环境变量或仓库变量调整。D1 默认值按免费方案每日行数的 80% 选择，付费或多项目共用账户请自行设定。D1 统计覆盖账户内所有数据库，同时显示读写查询次数，不包含存储量。每日计数按执行瞬间所属 UTC 日期查询，跨日时无法补报前一天最后一段时间的峰值。

Worker 清单包括官网、Vue、React、共享 API、Request 展示站和 Request 状态 Worker。调整资源名称时同步脚本中的 workers 清单。静态资源访问量另行核对。错误数按 Cloudflare 调用状态统计，应用主动返回的 HTTP 4xx、5xx 可能不计入。没有采样记录时显示无数据。D1 在 SQL 执行前失败的请求可能不计入。低流量下单次异常也能触发阈值，需结合调用次数判读。

退出码 0 表示未达到告警阈值或已跳过，1 表示至少一项达到阈值，2 表示配置、权限、网络或数据异常。GraphQL 错误详情不会写入日志。如查询失败，核对令牌范围、数据集可用性以及时间窗口。

## 官方参考

- [Workers GraphQL 查询](https://developers.cloudflare.com/analytics/graphql-api/tutorials/querying-workers-metrics/)
- [Workers 错误指标定义](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/)
- [D1 Analytics 与权限](https://developers.cloudflare.com/d1/observability/metrics-analytics/)
- [D1 用量计费](https://developers.cloudflare.com/d1/platform/pricing/)
