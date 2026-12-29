# FlowDay 项目交接

更新于 2026-12-29。工作目录为 `D:\Program\gpt\清单`，当前分支为 `codex/task-first-calendar`，远端为私有仓库 `0621jby/flowday`。

## 12 月 29 日节奏互动和任务照片

- 目标进度条直接显示实际比例。回到目标页时复用当前账号、同一版本的计数，同时重新核对云端进度。点击“今天的节奏”可筛选 15 分钟内的待办并开始专注。小花与盆栽支持多种回应，动效跟随系统偏好。
- 每日复盘可切换全天、上午、下午和晚上。足迹卡仍生成全天数据。分时统计沿用现有的一日成长报告，不新增请求。
- [任务照片](../src/components/workspace/task-photos.tsx)仅保存在当前浏览器的 [IndexedDB](../src/modules/core/task-photos.ts)，按账号和任务编号隔离。每个任务一张，原图压缩到长边不超过 1920 像素，另存 96 像素缩略图。任务和日历共用照片，图片不进入工作区同步、AI 或备份。基础设置可分别控制入口和日历缩略图，并管理已删除任务留下的照片。清除网站数据会丢失本机照片。
- 本地类型检查和生产构建通过，185 项单元与接口测试、83 项浏览器测试全部通过。[互动和照片测试](../e2e/companions-photos.spec.ts)覆盖移动、拉伸、拖出后点按、图片损坏、存储不可用、跨标签页和单独移除照片。[模拟账号测试](../e2e/pwa-cloud.spec.ts)验证同编号任务的照片隔离、照片偏好和目标进度。使用本地 Chrome 模拟触屏，未连接真实账号。

## 12 月 29 日连续操作与后台保存

- 勾选、取消、任务增删改、专注和日历安排在本地暂存后立即显示。对勾和统计随点击更新，任务位置等最后一次点击过去 600 毫秒再调整，避免连续操作点到别的行。
- [工作区](../src/modules/core/use-workspace.ts)按账户将未确认的增量保存在当前标签页。[保存队列](../src/modules/cloud/save-queue.ts)保持已提交的请求不变，把等待期间的操作合成下一笔。自己的保存回执不打断拖动、撤销和排程预览。服务端版本检查、回执和数据库结构沿用现有实现。
- [队列测试](../tests/save-queue.test.ts)与[模拟云端回归](../e2e/pwa-cloud.spec.ts)覆盖连续点击、触屏拖动、丢失回执、离线重连、版本冲突和登录失效。手机操作使用本地 Chrome 模拟，未测正式数据库延迟。

## 12 月 28 日手机日历拖动

- 从待安排列表直接拖到空档可安排任务。空档不够或需要重排旧时段时，先确认时间。原有点选和选中后的拖动手柄继续可用。
- 拖动时间块调整开始时间，拖右下角手柄改变结束时间。拖回右侧只取消当前时段，保留任务和其他时段。手势处理见[手机日历拖动](../src/components/use-mobile-calendar-drag.ts)，保存和撤销仍使用[日历规则](../src/modules/planning/calendar.ts)。
- 本地通过类型检查、生产构建、179 项单元与接口测试和 61 项浏览器测试。[触屏日历回归](../e2e/calendar-touch.spec.ts)覆盖多段任务、锁定、冲突、撤销和刷新后的任务保留。

## 12 月 27 日更新（已发布 `a63ccef`）

- [手机底栏](../src/components/workspace.tsx)将五个常用页面放入悬浮导航，小花独立靠右。隐藏小花或访问 `/try` 时，导航自动铺满。首页、目标和复盘沿用森林主题，适配浅色和深林两套配色。
- [手机日历](../src/components/mobile-calendar.tsx)点未来的可用空档可直接新建，按 5 分钟取整，默认 30 分钟，空档较短时自动缩短。选中待安排任务后，点选或拖动仍安排原任务。周栏再点已选日期可按天添加任务。
- 任务和时段在一次更新中保存，撤销安排保留任务。回归入口见[触屏日历](../e2e/calendar-touch.spec.ts)、[底栏与小花](../e2e/workspace-header.spec.ts)和[模拟云端保存](../e2e/pwa-cloud.spec.ts)。本地通过类型检查、179 项单元与接口测试、生产构建和 60 项浏览器测试。手机检查使用 Chrome 触屏模拟。

## 12 月 20 日更新

- 桌面从侧栏、手机从底栏小花打开 AI 教练。手机账户菜单可以收起小花，仍可从菜单打开教练。`/try` 保持本地体验。
- [问教练](../src/components/coach/chat.tsx) 支持连续对话。页面内可查看本次对话，追问时只发送最近三轮作为上下文。「新对话」清空本次对话，刷新后不恢复聊天记录。问答只读。转到「整理清单」后仍需用户主动生成预览、勾选并确认。模型用量和缓存沿用既有接口。
- [移动日历](../src/components/mobile-calendar.tsx) 点年月展开月历，支持「日程」和「时间轴」。目标卡分别显示每日打卡与里程碑。复盘首次打开后保留草稿。
- 首页、专注时钟和悬浮计时条共用[盆栽成长进度](../src/modules/core/rhythm-plant.ts)。今天完成首项或累计专注 25 分钟长新叶，全部完成或累计 90 分钟开花。任务保存成功后显示短暂反馈，提前结束专注保留任务。反馈在本地生成，不调用模型。
- 目标拆解、整理清单会在预览中为新任务勾选可用时段，允许调整或取消。确认后才保存，已有待办不自动重排。首页用「今日排程」代替重复的教练卡。AI 教练保留今日请求数，隐藏模型名和逐条费用。
- 已通过类型检查、179 项单元与接口测试、生产构建、57 项浏览器测试。重点用例见 [专注与反馈](../e2e/workspace-upgrade.spec.ts)、[教练](../e2e/coach-workbench.spec.ts) 和 [日程与打卡](../e2e/day-agenda.spec.ts)。AI 验证使用本地模拟服务，未调用付费模型。发布版本以正式站 `/api/health` 的 `release` 为准。

## 12 月 10 日交接记录

- 正式站点在阿里云 ECS，用户登录与工作区数据由 Supabase 提供。日历更新前的发布基线为 `b34453a`，当时 AI 配置探测报告 DeepSeek 就绪。当前部署版本以健康接口的 `release` 为准。 [正式入口](https://flowday.jianghushinian.com/) · [健康接口](https://flowday.jianghushinian.com/api/health)
- 旧 IP 的 HTTPS 入口跳转正式域名。根域和 www 的 HTTP 入口实测返回 410，太阳系站点已退役。生产路由和续签见 [部署说明](19-aliyun-deploy.md)。
- 本轮完成桌面周历修复。打开或点「今天」会显示昨天和今天，横向滚动时左侧小时刻度固定，周一会补显示上周日。日期列继续可以横向浏览。移动端继续使用共享任务池和单日时间轴。
- 本轮整理了预约读取、拖拽清理和无用代码。业务规则、同步协议、数据库和部署配置沿用现有版本。发布前通过 131 项 Vitest、33 项浏览器测试和生产构建。

## 工作入口

| 需要做什么 | 从哪里开始 |
| --- | --- |
| 理解整个项目 | [技术学习手册](FLOWDAY_CODE_LEARNING_GUIDE.md) |
| 查看此前重构和验收记录 | [重构与验收报告](FLOWDAY_REFACTOR_REPORT.md) |
| 调整教练与模型输入 | [教练界面](../src/components/ai-coach.tsx)、[会话状态](../src/components/coach/use-coach.ts)、[模型请求](../src/modules/coach/provider.ts)、[预览校验](../src/modules/coach/proposal.ts) |
| 修改日历 | [桌面日历](../src/components/planning-calendar.tsx)、[移动日历](../src/components/mobile-calendar.tsx)、[样式](../src/components/calendar.css)、[排程规则](../src/modules/planning/calendar.ts) |
| 维护保存、同步和冲突 | [工作区状态](../src/modules/core/use-workspace.ts)、[保存队列](../src/modules/cloud/save-queue.ts)、[增量协议](../src/modules/cloud/delta.ts)、[工作区 API](../src/app/api/workspace/route.ts) |
| 本地运行 | 项目根目录执行 `npm ci` 和 `npm run dev`，打开 [本地站点](http://127.0.0.1:3100/) |
| 验证与发布 | 执行 `npm test`、`npm run build` 和 `npm run test:e2e`。需上线时对照 [部署说明](19-aliyun-deploy.md)，通过 GitHub Actions 构建镜像，等待 ECS 拉取后核对 release |

工作区另有个人脚本和静态页面的未跟踪文件，发布时只暂存本次改动。公开 HTTPS 检查可直接执行。真实 AI 生成、真实账户操作及备份恢复需要对应的授权和环境。把项目在新聊天中打开后，让 Codex 先读本文件与 `AGENTS.md`，再运行 `git status --short --branch`。
