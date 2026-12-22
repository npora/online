# 展示站实现与接口

线上部署、构建和迁移步骤见[展示站说明](../README.md)。这里记录网站、状态绑定和接口契约。

## 目录与同源路由

```text
domain-worker.mjs            站点入口与 API 分发
wrangler.jsonc               静态资源和外部 Durable Object 绑定
website/
  index.html                 官网与控制台结构
  style.css                  桌面和手机布局
  app.js                     场景切换、运行、取消、日志与进度
  scenarios.js               使用真实请求库的 10 个场景
  build.mjs                  静态文件白名单与浏览器打包
  demo-api.js                演示接口和状态类
  state/
    worker.mjs               导出状态类
    wrangler.jsonc           状态 Worker 与 SQLite 类迁移
  _headers                   静态资源 CSP 与缓存策略
  test/                      workerd 接口契约与浏览器回归
```

浏览器使用当前 `location.origin` 下的 `/api/*`，本地、预览域名、自定义域名均无需修改 API 地址。
同源演示不开放任意跨域调用。未知 API 返回 JSON 404，错误方法返回 405 和 `Allow`。
静态 404 不回退到主页。后端路径、Wrangler 配置和依赖目录不属于发布资产。

[Worker 路由](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/) 让 `/api` 和 `/api/*` 先经过站点入口。`/api/` 和 `/api/index.html` 交给静态资源绑定，保留文档入口。裸路径 `/api` 继续返回 JSON 404。

## 接口与演示行为

| 场景 | 方法与路径 | 预期结果 |
| --- | --- | --- |
| 数据获取 | `GET /api/user` | 完整用户 JSON，含数字 id、name、email 与 profile |
| Schema | `GET /api/schema` | 返回字符串 id 和 null email，客户端真实抛出 `SCHEMA_ERROR` |
| QUERY | `QUERY /api/query` | 解析并回显嵌套 JSON 筛选对象；演示数据集固定为一个用户，GET 为 405 |
| SSE | `GET /api/sse` | 每秒一条，共三条，带 id/event/data，然后关闭 |
| NDJSON | `GET /api/ndjson` | 每 250ms 一条，共六条；逐条校验 id/action |
| Retry | `GET /api/retry?run=<uuid>` | 同一 session/run 的前两次为 503，第三次为 200 |
| Timeout / 熔断 | `GET /api/timeout` | 10 秒后响应；客户端 1 秒超时两次，第三次 `CIRCUIT_OPEN` |
| Upload | `POST /api/upload` | 接收 FormData 的 file；控制台将 1 MiB 文件拆成 16 个 64 KiB 分片，逐片核对接收字节数 |
| Download | `GET /api/download` | 16 个 64 KiB 块，每 100ms 一块，共 1 MiB |
| Auth | `GET /api/auth`、`POST /api/refresh` | 过期凭证 401；刷新后重放，两个并发请求共享一次刷新 |
| Traffic | `GET /api/traffic` | 每 IP 滚动一秒最多五次，超限返回 429，冷却五秒并携带 `Retry-After: 5` |
| 429 故障探针 | `GET /api/traffic-probe` | 单独按 session 隔离，首次故意返回 429，五秒后成功；明确标注为恢复演示 |
| 部署探针 | `GET /api/health` | 验证站点 Worker 能实际调用状态 Worker，连接成功时返回 `ready: true` |

`/api/health` 无需会话标识。若缺少 `DEMO_STATE`，它返回 HTTP 503 和 `DEMO_SETUP_REQUIRED`。检查 [Worker 配置](../wrangler.jsonc) 中的外部服务名和类名是否与[状态服务](state/wrangler.jsonc)一致。
`retry`、`auth`、`refresh`、`traffic` 和 `traffic-probe` 要求 `x-demo-session` 为 1–64 个英文字母、数字或连字符，缺少或格式错误时返回 HTTP 400。
控制台每次运行创建随机 session；Retry 同时使用独立 run ID。
Retry 与 Auth 隔离各次演示。每个 session 只保留最近 run 的重试计数；
切换 run 会重置该计数，避免建立不断增长的 run Map。
Traffic 使用 Cloudflare 注入的 `CF-Connecting-IP`，不能通过更换 session 绕过 IP 限流。
本地没有该头时使用统一 local key。
首次部署后访问 `/api/health`，确认状态服务就绪；页面可访问不能单独证明 DO 已连接。
共享出口 IP 的多个访客会共享限流窗口，因此繁忙时可能需要等待再次测试。

DO 的事务防止并发计数丢失；SQLite 保留跨实例重启的计数与凭证状态。
每个对象只保存有界状态，15 分钟无请求后用 alarm 删除保存内容。
不把模块级 Map 当作跨实例一致性保证。Token 为公开演示凭证，仅在当前运行内存使用，
此接口不实现真实身份认证，也不返回真实用户资料。

## 正确理解控制台

- 泛型只提供 TypeScript 类型；Schema 场景使用一个无依赖的 Standard Schema V1 校验器，
  与 Zod、Valibot、ArkType 的兼容接口相同。`toFormErrors(error.issues)` 返回
  `formErrors` 和 `fieldErrors`，保留同一字段的全部消息。
- SSE 的 `onStateChange` 显示连接生命周期，异步迭代器负责增量消费和背压。
  此端点正常结束三条事件，不自动制造重连；连接状态不等同于 UI 打字机队列。
- 上传按 64 KiB 顺序分片，每片使用库的 XHR upload 回调，包含 multipart 请求体开销。
  面板以分片占文件的比例汇总整体进度，字节展示是对应的文件进度估算，最终使用服务端确认总数核对。
  不额外伪造进度计时器；分片发送是官网示例的应用逻辑，并非 uploadPlugin 自动分片。
  服务端按块有界读取并在完成后确认字节数；不宣称普通 HTTP 上传会持续反向推送接收进度。
  文件不落盘、不长期保留；请求体（含 multipart 开销）上限 2 MiB。
- 下载使用 Cloudflare `FixedLengthStream`，使浏览器获得可靠的总字节数。
  仅对任意流设置 `Content-Length` 不能保证 Workers 保留该头，参见
  [FixedLengthStream 文档](https://developers.cloudflare.com/workers/runtime-apis/streams/transformstream/#fixedlengthstream)。
- 服务器 429 对应 `HTTP_ERROR` 与 `status: 429`；本地速率队列拒绝才是 `RATE_LIMIT`。
  `rateLimitPlugin` 可分享服务器冷却期；重试当前失败请求需要 `retryPlugin`，
  它默认遵从 `Retry-After`。控制台依次展示服务器拒绝、五秒等待、排队完成和本地拒绝。
  突发前用六个轻量 GET 预热连接，再并发十二次访问限流接口，减少握手延迟把请求分散到多个窗口。
  服务器按实际到达时间计数；弱网下没有超过阈值属于有效结果，会显示实际拒绝数而不会误报库故障。
  恢复流程使用独立、明确标注的 429 故障探针，保证各种网络下都能观察到等待五秒与重试成功。
  排队阶段也组合重试，以处理网络延迟变化造成的偶发 429。
- 请求记录中的耗时测量到响应头或传输失败；XHR 上传测量到完整响应。
  面板总耗时还包含响应体消费。SSE、NDJSON、Download 的头部耗时通常很短。
- 停止按钮取消活动请求和流消费；页面离开也发出取消。服务端的 10 秒延迟有固定上限，
  运行时未及时传播连接取消时，服务端仍可能等到该上限后结束。
