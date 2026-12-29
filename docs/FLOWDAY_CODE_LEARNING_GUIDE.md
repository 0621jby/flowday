# FlowDay 技术学习手册

这份手册从一个真实操作入手。打开 FlowDay，创建一项任务，安排两个时间段，开始专注，最后保存复盘。沿着这些操作追代码，就能看清页面、业务规则、API 和数据库各自负责什么。这里的路径都从仓库根目录开始。

## 1. 技术栈与运行环境

| 技术 | 在 FlowDay 中的职责 |
| --- | --- |
| TypeScript、React 19 | 描述数据形状、渲染交互、管理表单和浏览器状态 |
| Next.js 16 App Router | 服务端入口、登录回调、应用 API、生产构建 |
| Zod 4 | 验证工作区、增量请求、建议和供应商响应等运行时数据 |
| Supabase Auth、PostgreSQL | 会话认证、业务数据、事务、权限策略、额度统计 |
| Vitest、PGlite、Playwright | 函数与 API 测试、迁移和权限测试、用户交互回归 |
| Docker、GitHub Actions、systemd、Nginx | 构建镜像、备份与迁移、发布和 HTTPS 入口 |

锁定版本见 `package-lock.json`。本次构建使用 Node.js 24、Next.js 16.4.6。UI 使用项目内 CSS 和 Lucide 图标。部署是同仓的模块化单体，一个 Next.js 应用包含前端和应用 API，数据库由 Supabase 托管。

## 2. 目录地图

```text
src/
  app/                  页面、登录回调、API、全局样式
  components/           工作区、移动与桌面日历、复盘、设置等界面
    workspace/          对话框、任务表单、目标表单、基本偏好表单
  lib/                  HTTP 校验、错误处理、Supabase 客户端
  modules/
    core/               工作区模型、任务执行、统计、工作区状态与持久化入口
    planning/           可用时间、排程、重复固定时段、套用日期
    cloud/              增量协议、客户端请求、待同步的任务队列
    coach/              教练协议、模型适配、上下文、签名与计划校验
  proxy.ts              页面请求的会话刷新
public/pwa/             应用图标、公用离线页、Service Worker 主体
supabase/migrations/    可部署的数据库迁移
tests/                  单元与集成测试
e2e/                    浏览器回归脚本
deploy/aliyun/          部署、备份、恢复演练与发布检查
.github/workflows/      测试、构建和镜像发布
```

先读 `src/modules/core/model.ts` 的 `AppState`，再读 `src/components/workspace.tsx` 的 `useWorkspace` 使用处。排程或 AI 调用均会回到这个工作区模型。现有部署说明见 [阿里云部署与运维](19-aliyun-deploy.md)。`docs/sql/` 保存设计历史，可执行的迁移以 `supabase/migrations/` 为准。

## 3. 启动、认证与一次保存的执行顺序

```sh
npm ci
npm run dev
npm run typecheck
npm test
npm run build
npm run test:e2e
```

开发站为 `http://127.0.0.1:3100/`。云端连接和模型环境变量以 `.env.example` 为模板。需要看本地演示时，Supabase 地址和 Publishable Key 留空，使用 `AI_PROVIDER=mock`、`AI_ENABLE_PAID_CALLS=false`。测试配置在 3110 端口启动已构建的应用，清空云端连接并使用 Mock。云端模式需要项目 URL、Publishable Key、站点来源及已应用的迁移。生产私钥、数据库密码和模型 Key 由服务器配置读取。

```mermaid
flowchart LR
    B["浏览器页面"] --> W["Workspace 与 useWorkspace"]
    W --> L["本地模式 localStorage"]
    W --> Q["云端模式 缓存未确认变更"]
    Q --> A["Next.js Workspace API"]
    A --> X["Supabase Auth 验证账户"]
    A --> P["PostgreSQL 事务 RPC"]
    P --> D["用户数据与版本回执"]
    D --> A
    A --> W
    B --> C["Coach API"]
    C --> M["规则或模型建议"]
    M --> B
    B -->|明确确认| F["Coach 确认并重新校验"]
    F --> W
```

- **入口。** `src/proxy.ts` 刷新页面会话。`app/page.tsx` 读取云端配置并验证身份，云端未登录跳转 `/auth`。登录提交到 `api/auth/[action]`，邮箱验证经 `/auth/callback` 返回站点。每个受保护的 API 再验证用户。
- **读取。** `GET /api/workspace` 调 `flowday_bootstrap` 返回工作区，页面通过 `stateSchema` 验证。少量历史按需从 `/api/workspace/data` 获取，历史列表按日期或时间和 ID 翻页。
- **普通写入。** `useWorkspace.update` 应用业务变更，`workspaceDelta` 计算新增、更新和删除，浏览器先保留待确认的增量。服务器校验账户和消息，`flowday_apply_delta` 核对预期版本并返回已保存版本。`mutationId` 用于识别相同请求重试。
- **连续操作。** `useWorkspace.updateFast` 在当前可见内容上处理任务增删改、勾选和专注操作。通过校验后，[保存队列](../src/modules/cloud/save-queue.ts)将增量写入当前标签页按账户隔离的 `sessionStorage`，更新界面并在后台提交。已发出的请求始终保留原版本、内容和 `mutationId`。等待期间的新操作相对该请求的预期结果合并，收到匹配回执后再发送，执行历史按顺序保留。
- **连续排程。** `updateCalendar` 使用同一队列，连续调整停止约一秒后合并发送。日历按操作次数跟踪编辑版本，云端按提交次数跟踪保存版本。自己的正常回执不会打断移动、拉伸、撤销或使排程预览失效。外部版本变化仍需重新核对。
- **离线新建任务。** `queueTask` 校验后写入账户独立的 `localStorage` 队列，列表立即展示。重连后用任务 ID 作为提交标识，上传中的任务也可编辑、勾选或安排时段。遇到版本冲突时，只有新增任务会基于最新状态自动重试一次，后续编辑留待核对。未确认的离线新建任务仍保留在浏览器。
- **冲突和恢复。** 云端同步在前台每 30 秒以及重新联网、获得焦点时检查。正常更新遇到版本冲突时保留未提交增量，可导出后按页面提示处理。离线创建的任务队列按账户区分。本地历史迁移走单独的显式导入接口。

## 4. 各业务模块怎样串起来

| 模块 | 入口和主要规则 |
| --- | --- |
| 任务与目标 | `Workspace` 和 `workspace/task-form.tsx`、`goal-form.tsx` 负责输入。任务有计划日、截止日、优先级、估时、目标与依赖。删除目标由 `core/goals.ts` 处理，可保留或一起删除子任务。普通完成、重新打开和放弃走执行状态逻辑。 |
| 智能排程 | 桌面与手机读取同一 `blocks`。手动安排走 `planning/calendar.ts`，固定时段走 `fixed-times.ts`，单日填充用 `fillDay`。自适应建议可预览 1、3、7、14 天，并在确认时重算检查。 |
| 拆分与跨日套用 | 一个任务可关联多个时间段。创建独立子任务时由 `planning/adaptive.ts` 处理父子与依赖。套用一天的时间布局由 `planning/apply-day.ts` 匹配同目标或同类型的现有任务。预览可选择复制缺少的任务，复制的同一任务可关联多段，确认时重新校验版本和时段。 |
| 专注与执行 | `core/execution.ts` 管理开始、暂停、继续、停止、完成、延期和恢复。会话和事件记录可随工作区保存，刷新用时间戳恢复显示。任务列表当前状态与历史事件分别保存。 |
| AI 与方向建议 | `coach/coach.ts` 给规则提示。AI 可做目标拆解、求助、计划与画像建议。可明确识别的任务操作走规则建议并要求确认。模型服务不可用时会显示相应错误。 |
| 复盘与成长 | `review-journal.tsx` 按日保存心情、文字和可选涂鸦。洞察分别展示完成趋势及 1、7、30、90 天成长范围。云端依权益限制高级范围，按需请求复盘与统计。 |
| 云端同步 | `use-workspace.ts` 管理已确认版本、缓存和重试。`cloud/validation.ts` 保持工作区数据语义一致，`cloud/delta.ts` 计算和校验增量。 |
| 账户与权限 | `saas-controls.tsx` 管理引导、导出、清理和权益。云端清理需要确认短语及预期版本。永久删除另需重新验证密码与已配置的服务器管理密钥。 |
| 数据导出与恢复 | 个人数据在 `api/workspace/data/route.ts` 经授权读取，页面用 `downloadBackup` 导出。冲突导出保存待同步增量，便于核对未提交操作。服务器备份包含数据库和迁移账本，`deploy/aliyun/postgres.sh` 管理备份，`test-restore.sh` 在隔离库演练恢复。 |
| 手机与桌面 | 两端共享日历任务池的筛选、排程和持久化规则。桌面保留周网格和拖拽，手机有七天选择和单日时间轴。保留各自的触摸、指针和滚动处理。 |
| PWA | `app/manifest.ts` 提供安装元数据，`app/sw.js/route.ts` 在每次构建时生成缓存标识并加载 worker。`PwaProvider` 管理安装提示、联网状态和更新确认，worker 缓存公开静态资源并在离线时提供公开启动页。 |

## 5. 数据库关系与访问控制

| 表或对象 | 作用 |
| --- | --- |
| `auth.users`、`profiles`、`workspaces`、`user_preferences` | 账户身份、用户资料、工作区版本、时间与偏好 |
| `goals`、`tasks` | 客户端业务 ID 在各自用户空间使用，任务可关联同账户目标 |
| `daily_plans`、`schedule_blocks`、`schedule_history` | 某日的排程、一任务多段时段、历史版本记录 |
| `workspace_execution`、`execution_history`、`execution_events`、`focus_sessions` | 执行配置及记录、历史事件、计时会话 |
| `daily_reviews`、`local_imports`、`workspace_mutations` | 按日复盘、导入记录和幂等回执 |
| `plan_policies`、`account_plans`、`account_totals`、`ai_requests` | 方案权益、账户等级、聚合计数、模型调用和额度 |
| `trial_feedback` | 试用反馈，经限频 RPC 写入，账户导出包含自己的反馈 |

`x-flowday-account` 用于发现页面打开后切换了账户。服务端从 Supabase Auth 获取已验证的用户，并与这个标头核对。表策略和 RPC 再按 `auth.uid()` 限定数据。理解这一点后，再看迁移中的 `security definer`、`set search_path=''`、限定的 `grant execute`。数据库函数有提升权限时，主体校验和 SQL 的账户过滤尤其重要。

普通增量携带版本号和唯一提交标识。事务检查原版本，原子地应用相关表变更，保存新版本和回执。请阅读 [基础迁移](../supabase/migrations/202611190001_workspace.sql)、[增量与历史迁移](../supabase/migrations/202611190004_saas_workspace.sql) 和 [多段排程迁移](../supabase/migrations/202611260002_calendar_segments.sql)。

工作区版本能保护多个相关对象的一次提交，也意味着两台设备各改不同任务时仍可能发生版本冲突。自动化测试用模拟账户验证隔离与事务回滚。跨设备响应时间和查询性能需要在有代表性的环境观测，再决定是否缩小并发保护范围或增加索引。

## 6. 核心算法

### 单日排程与冲突

`schedule` 收到候选任务、空档、容量和当前分钟。它把时间规范到五分钟边界，合并相邻或重叠空档，再按优先级、创建时间和 ID 稳定排序。预算同时受容量比例和可用空档限制。每次挑一个能放下任务的空档，安排失败返回原因。单日填充在调用前扣掉固定时段和已有预约。

```ts
const fixed = fixedTimesForDay(state, date).find(
  (b) => start < b.end && b.start < end,
);
```

这是 `calendar.ts` 冲突判断的一部分。区间按左闭右开理解，09:00–10:00 与 10:00–10:30 可接续。手动操作还检查日期、过去的时间、可用窗口、日容量、任务状态和锁定条件。编辑时排除被替换的那一段，再检查剩余记录。

### 多日、自适应与任务拆分

`adaptivePlan` 根据时段、已有安排、优先级、截止、依赖、容量和选定策略，返回候选状态及跳过原因。当前执行任务、受保护的预约和固定日程不能被自动移动。`createSplit` 创建会独立执行的子任务，而给已有任务增加日历段使用同一个任务 ID。前者可影响依赖和完成记录，后者只分配时间；两个动作需要分别理解。

### 计时与统计

```ts
return Math.floor(
  session.accumulated +
    (session.running ? Math.max(0, (now - session.startedAt) / 1000) : 0),
);
```

上面来自 `focusSeconds`。暂停前累计有效秒数，继续时以新的开始时间补算。执行记录里的经过时间还包含暂停期间的时长，统计应选择符合用途的口径。`loadForDay` 一次汇总每项任务的总预约和当日剩余预约，再结合今日待执行任务与当前专注时间，跨日预约不会在今天重复加到剩余量里。

### 个性化估时

`estimateFor` 需要打开本地个性化选项并有任务类型。采样近 90 天内至少 5 项同类的完整计时，排除当前任务，按任务 ID 去重。样本预估落在当前估时一半到两倍之间。输出专注分钟中位数，经五分钟取整，并提供样本数和偏差比率。页面只有在用户点击「采用建议」后更新表单数值。

## 7. AI 教练怎样调用模型

1. 输入经 `coachInputSchema` 校验模式、选项、长度、对象范围和时区。`coachSession` 取得真实账户及权益。`buildCoachContext` 筛选有限的业务上下文；成长统计和复盘文本分别受分享设置和当次选择约束。
2. `interpretTaskIntent` 检查明确的创建、更新或删除意图。任务名或时间有歧义时提示澄清。`compileTaskAction` 预演规则并检查冲突。此路径不产生模型调用。
3. 其余请求执行 `createProvider`。Mock 输出可复现的演示数据；真实模式支持 DeepSeek 和 OpenAI-compatible，按配置选择 `json_object`、`strict` 或 `plain`。
4. 调用前用账户、工作区版本、参数、上下文、模型和提示版本组成请求摘要，`reserve` 查询近期重复请求或预留名额。生产使用数据库，演示使用进程内缓存和额度。
5. `completion-provider.ts` 在总超时内请求建议。模型输出经 `adviceSchema` 校验，格式不合规时按设置最多再试一次。网络、限流、权限或内容拦截返回明确信息。用量记录供应商请求次数、Token 和可计算的估计费用。
6. `compileProposal` 应用现有业务规则产生变更预览，再签名。用户确认时验证签名、账户、有效期及快照版本，重新计算变更。最终仍经工作区增量接口提交。

接其他兼容模型时先确认供应商支持的输出模式和令牌字段，再配置 `AI_PROVIDER`、`AI_API_URL`、`AI_MODEL`、`AI_API_KEY`、`AI_OUTPUT_FORMAT` 与 `AI_TOKEN_FIELD`。真实调用由 `AI_ENABLE_PAID_CALLS` 控制。生产需要独立的 `AI_PROPOSAL_SECRET`。`GET /api/coach` 只验证配置可加载。故障排查优先用 Mock 或测试中替换 `fetch`，再按授权做真实调用。

## 8. 怎样判断是否该复用代码

- **复用规则。** 日历空档的校验和任务的状态判定在业务模块内实现一次，多个页面调用同一入口。`CalendarTaskPool` 的展示复用保留桌面与手机自己的交互。
- **按职责分模块。** `coach/schema.ts` 存浏览器和服务端共用的协议，`proposal.ts` 负责编译计划，`signing.ts` 处理服务端签名。一个表单的本地状态放回表单组件。
- **保留规则边界。** 单日填空与多日重排有不同约束。UI 日期、业务日期和 SQL 时间也各有校验职责。决定是否合并前，先验证输入范围和错误语义。
- **抽一层需要理由。** 三个表单各自具备业务字段和验证，分别放进明确组件。一个只透传参数且只服务单个调用点的通用表单工厂会增加阅读成本。

## 9. 逐段学习与工作面试题

### 例一：今天的任务列表

```ts
const scheduledIds = new Set(
  blocks.filter((block) => block.date === date).map((block) => block.taskId),
);
const parentIds = new Set(tasks.map((task) => task.execution?.parentId));
```

在 `selectTodayTasks` 中先索引，再筛选，再排序。`Set` 会把重复预约 ID 合并，成员检查避免每项任务重新扫描时间块。父任务仍在数据中，列表显示实际可执行子任务。阅读时试着回答：为什么列表排序用新数组？为什么已完成任务不能因其他日期的预约改变统计日期？常见错误是就地排序原状态，或者把一个任务的多段预约映射成多条今日任务。

### 例二：签名预览与版本冲突

```ts
const proposal = verifyProposal(session.actor, body.token);
const preview = compileProposal(session.state, proposal);
return json({
  changes: workspaceDelta(session.state, preview.state),
  impact: preview.impact,
  revision: proposal.revision,
});
```

这段来自 `api/coach/confirm/route.ts`。签名证明提议来自本服务并绑定当前账户。确认时服务端使用重新加载的工作区校验，返回变更供工作区保存。数据库仍核对版本号。在工作中，这对应「检查与使用之间状态可能变化」。面试时可解释签名、版本检查、幂等标识解决的分别是完整性、并发和重试问题。

### 例三：重试新增任务与保存回执

读 `task-outbox.ts` 的 `sendTaskDraft`。任务 ID 既是业务标识，也是这次新增的提交标识。如果已存在同 ID，说明无需再提交；如果服务器接受但响应中断，带同一标识重试可得到原回执；如果最新版本已有其他设备的修改，则先读取最新数据。练习构造「服务端已写入，但第一次响应超时」，验证没有出现重复任务。

### 例四 桌面周历为何需要两种定位

`planning-calendar.tsx` 用 `selected` 表示当前操作日期，用 `weekAnchor` 表示用户进入或跳转时的视口定位意图。点击同一周里的表头只改变操作日期，避免选择任务时日历跳来跳去。「今天」可重新触发定位。周一的表格额外渲染上一周的周日，周范围及前后翻周仍由周一到周日计算。

```ts
const previousDay = addDays(weekAnchor.date, -1);
const leadDate = previousDay < firstDay ? firstDay : previousDay;
```

布局效果把容器滚到前一天表头的布局坐标，再减去左侧刻度宽度。空间不足时由浏览器在可滚动范围内截断。CSS 对小时栏用横向粘性定位，对其左上角同时启用横向和纵向粘性定位。练习将浏览器调窄，横向滚动到两端，观察日期列移动而小时刻度仍在原位。再通过「今天」返回昨天与今天附近。

### 例五 PWA 更新与个人数据边界

`public/pwa/worker.js` 对 HTML 导航走网络，断网时返回公开离线页。带内容哈希的公开静态资源可长期复用，用户 API 和认证响应由正常网络路径处理。用户在新建任务或编辑日历时看到的暂存来自工作区同步逻辑。

`PwaProvider` 检测等待启用的 worker。用户点更新时先检查表单、编辑状态、待同步变更和专注，再通知 worker 启用。安装权限由浏览器控制。练习用 `pwa.spec.ts` 跟踪更新延迟和复盘草稿保护，再用 `pwa-cloud.spec.ts` 观察断网、重试与冲突。

## 10. 独立增加功能的工作顺序

1. 从操作入口查页面中文标签到对应组件，读传入的状态和保存回调。示例：要增加任务列表的交互，先看 `Workspace` 与 `task-order.ts`。
2. 明确是展示计算、业务规则、持久化协议还是账户权限。如果只是新筛选，优先计算现有数据并使用已有组件。需要新业务规则时先写纯函数并确定输入输出。
3. 走 `useWorkspace.update` 或相应的已存在用例。确需新增数据库字段时单独设计可兼容迁移，列出旧版本读写、RLS、回滚和恢复测试。
4. 增加最能守住行为的测试。规则用 Vitest，账户隔离和迁移用数据库夹具，关键交互用 Playwright。至少覆盖正常、非法输入、冲突和空状态。
5. 运行同一份生产构建，再用本地浏览器走一遍用户路径。发布前核对部署范围和数据库变更，发布后用健康接口核对提交号。

## 11. 常见问题排查

| 现象 | 从哪里开始 |
| --- | --- |
| 组件空白、日期不对 | 查看浏览器控制台、输入状态、当前时区。先确认页面收到的 `AppState`。 |
| 保存慢、同步未确认 | 看 `/api/workspace` 的请求与状态码，区分本地排队和云端回执。保留待同步数据，能导出时先导出。 |
| 401 或登录回到错误地址 | 检查 `APP_ORIGIN`、Supabase 的站点 URL 和重定向白名单，以及账户切换提示。 |
| 403 或 409 | 403 检查站点来源、账户权限或额度；409 检查预期版本，没有确认前先保留未提交的变更。 |
| 同步后台报数据库错误 | 查看 RPC 名、已应用迁移和策略。用测试账户或隔离 PostgreSQL 验证，避免输出具身份的数据和凭证。 |
| 空档无法安排 | 查时段是否已过去、当日有效窗口、固定事件、已预约的块、是否超容量、目标任务是否执行中。 |
| 统计与预期不同 | 先确认日期范围、样本覆盖、任务与预约段的区别，再核对有效专注与经过时间。 |
| AI 配置正常但实际失败 | 读安全提示区分超时、供应商权限、输出模式和限流。用 Mock 与供应商替身重现格式问题。 |
| 部署后版本没变 | 查看 GitHub Actions、镜像是否发布、ECS 是否拉取，再核对 `/api/health` 的 release。查备份、迁移或候选容器检查是否失败。 |

## 12. 自学路线与部署验证边界

| 阶段 | 可自己做的练习 |
| --- | --- |
| 前端和工程化 | 从任务表单跟踪事件、受控输入和保存回调，修改本地演示的测试样例。 |
| 后端和 API | 用测试请求比较非法来源、过期会话、版本冲突和成功回执。 |
| 数据库 | 用隔离数据库建立双账号夹具，验证 RLS、版本事务、导出与恢复。 |
| 算法 | 手算相邻窗口、锁定时间、跨日预约，再跑 `calendar.test.ts` 和 `adaptive-execution.test.ts`。 |
| AI | 用 Mock 走预览和确认，再通过替身测试格式错误、超时、用量和拒绝。按需实现一个与现有接口兼容的 Provider。 |
| 测试和运维 | 运行生产构建和浏览器用例，复盘 Actions 的备份恢复演练，查看服务器对候选镜像的健康检查与回滚。 |

本地任务、排程、执行、复盘和成长功能可在演示模式体验。本地默认模型为 Mock，正式站点的配置探测可识别 DeepSeek。模型实际回答与用量需要单独验证。高级权益和永久账户删除取决于账号或部署配置。生产登录、隔离、备份恢复和实体设备安装分别需要有授权的真实环境验收。当前证据与发布状态见 [项目交接](FLOWDAY_HANDOFF.md) 和 [重构报告](FLOWDAY_REFACTOR_REPORT.md)。
