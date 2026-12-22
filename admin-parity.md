# Vue 与 React 演示验收

Vue 使用 Element Plus，React 使用 Ant Design。两站独立保存浏览器偏好和会话凭据，使用相同的 API Worker 和 D1。页面以路由和权限匹配，组件以操作结果对照。

## 版本和组件范围

模板与生成器的发布基线为 1.3.0。两套模板锁定 Request 2.1.2，Request 独立展示站使用 2.1.2。核对演示站时以各自的 `source.env` 为准。

两端都提供字典管理页面。业务页面使用各自框架的 `useDict` 和 `DictTag`。验收时检查同一字典的并发加载、编辑后的刷新、未知值回退和切换账号后的缓存隔离。

## 可重跑的检查

在相邻的两个模板仓库分别构建前端，使用同源 /api，关闭演示环境的动态码选项。线上仓库使用 Node 24 和 request/website 锁定的 Playwright 依赖，机器需安装 Chrome。

```sh
node scripts/check-admin.mjs
# 本机构建启用 PWA 后，验证资源缺失、断网和双标签更新
node scripts/check-admin-update.mjs
node scripts/check-admin.mjs --live --demo
node scripts/check-admin.mjs --live --demo --site react
```

在两个模板目录分别运行 `VITE_DEMO_ENABLED=false npm run build` 和 `VITE_DEMO_ENABLED=true npx vite build --outDir dist-demo`，再从本仓库运行 `node scripts/check-admin.mjs --clean` 和 `node scripts/check-admin.mjs --demo`。前者确认纯净版隐藏演示账号与提示，后者核对登录页中英文提示和后台共享数据说明。两种模式都检查移动端侧栏的 Esc 关闭。可用 `VUE_DIST`、`REACT_DIST` 指定其他构建目录。

`.github/workflows/admin.yml` 使用各站 `source.env` 固定版本构建，在隔离环境中检查双端、官网及共享 [OpenAPI 3.1 契约](api-examples/openapi.json)。定时和手动运行还会执行 `node scripts/check-release.mjs`，需将上述两个目录变量设为固定候选的 dist。只读检查覆盖五个 HTTPS 入口、两份 npm latest、四个 GitHub Release、各站源码引用、Request 发布信息、两个后台的入口脚本以及官网更新记录。入口脚本差异可能来自构建环境，失败时先比对构建日志，不触发自动部署。

`node scripts/check-openapi.mjs` 校验共享契约、Go 路由声明和 Node README 的方法路径清单。对一次性本地测试服务可追加 `--local 端口号` 验证匿名请求会被拒绝。这些检查无法证明授权后 DTO、权限和业务行为完全相同。

默认模式通过内存 SQLite 驱动真实 Worker 请求处理器，使用独立浏览器上下文，拦截其他来源。线上模式只用公开演示账号登录和查看数据，不提交管理表单。若返回 429，以日志中的 Retry-After 为准。测试会话之间不共享浏览器存储。

## 页面与组件对照

| 功能 | Vue 基准 | React 对照 | 检查点 |
| --- | --- | --- | --- |
| 登录 | Login、LocaleSwitch | Login、LanguageSwitch | 演示提示、回跳、记住登录、成功通知、429 倒计时、动态码 |
| 找回密码 | ForgotPassword | PasswordRecovery | 表单校验、管理员联系方式、成功后返回登录 |
| 工作台 | Dashboard | Dashboard、getDashboardEntries | 昵称、四个快捷入口、隐藏无权入口 |
| 个人中心 | Profile、ChangePasswordForm、SessionSettings | Profile、PasswordForm、SessionList | 本地资料、偏好、密码、会话和验证器 |
| 用户 | UserFormDialog、UserPermissionPreviewDialog、UserSessionsDialog | UserForm、UserPermissionPreview、SessionList | 查询分页、角色、部门、权限树、会话、账号保护 |
| 部门 | DepartmentFormDialog | ManagementPage、TreeSelect | 上级部门、添加下级、禁用和删除约束 |
| 角色 | RoleFormDialog、RoleGrantDialog | ManagementPage、RoleGrant | 表单、父子授权、禁用项和受保护角色 |
| 菜单 | MenuFormDialog、MenuIconPicker | ManagementPage、Select、TreeSelect | 类型联动、父级、组件白名单、查询参数、图标和路由开关 |
| 字典 | DictionaryForm、DictionaryItems、DictTag | ManagementPage、DictionaryItems、DictTag | 编码只读、字典项、样式预览和排序 |
| 审计 | DateRangePicker、AuditLogDetailsDialog | DatePicker.RangePicker、Descriptions | 时区、时间边界、查询刷新、详情与状态码 |
| 错误状态 | FallbackPage、ErrorResult、403、404 | RouteError、Result | 区分无权限和不存在，返回工作台 |

| 公共区域 | React 实现 | 检查点 |
| --- | --- | --- |
| AppLogo、AppSidebar、AppMenu、AppMenuItem | Brand、Layout、Dropdown | 项目首字母、折叠菜单、侧栏、顶部、混合和移动遮罩 |
| AppHeader、AppBreadcrumb、AppUser | Layout、Breadcrumb、Avatar | 头像昵称、后台标题、语言、主题、全屏、权限刷新和单次退出确认 |
| AppMenuSearch | Modal、Input、listbox | 默认结果、名称或路径、方向键、回车、Esc |
| AppTabs、AppMain | Dropdown、Activity、PageContent | 固定页签、右键刷新与关闭、保留查询和缓存 |
| AppLockScreen | ScreenLock | 设置锁屏、刷新后保持、解锁、重新登录 |
| AppSettings、AppPreferenceFields | AppSettings、SettingsFields | 语言、时区、主题、组件尺寸、菜单、标签、动效、水印和恢复默认 |
| DataTable、TableToolbar | Table、分页、页面操作栏 | 加载、空态、刷新、分页、横向滚动。Vue 业务页未启用可选列配置和密度菜单 |
| AuthenticatorSettings | Authenticator | 本人绑定、取消、管理员创建、目标账号提示、成功反馈 |

## 验收边界

线上脚本覆盖登录、忘记密码入口、搜索跳转、设置、工作台、个人中心、六个系统管理页、上述八页的 1440 和 390 像素宽布局及 404。默认模式额外核对移动登录页语言切换、带查询和锚点的回跳、深浅主题、锁屏刷新和解锁、刷新权限、标签右键和退出。表格中其余检查点需要配合源码检查、单元测试或隔离交互测试。不要在公共站点更改演示密码、绑定验证器、撤销其他访客会话或执行破坏性操作。React 本地资料使用用户 ID 与用户名共同区分，不会自动读取仅按 ID 保存的旧资料。
