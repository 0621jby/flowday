# FlowDay 项目交接

更新于 2026-12-10。工作目录为 `D:\Program\gpt\清单`，当前分支为 `codex/task-first-calendar`，远端为私有仓库 `0621jby/flowday`。

## 当前状态

- 正式站点在阿里云 ECS，用户登录与工作区数据由 Supabase 提供。日历更新前的发布基线为 `b34453a`，当时 AI 配置探测报告 DeepSeek 就绪。当前部署版本以健康接口的 `release` 为准。 [正式入口](https://flowday.jianghushinian.com/) · [健康接口](https://flowday.jianghushinian.com/api/health)
- 旧 IP 的 HTTPS 入口跳转正式域名。根域和 www 的 HTTP 入口实测返回 410，太阳系站点已退役。生产路由和续签见 [部署说明](19-aliyun-deploy.md)。
- 本轮完成桌面周历修复。打开或点「今天」会显示昨天和今天，横向滚动时左侧小时刻度固定，周一会补显示上周日。日期列继续可以横向浏览。移动端继续使用共享任务池和单日时间轴。
- 本轮整理了预约读取、拖拽清理和无用代码。业务规则、同步协议、数据库和部署配置沿用现有版本。发布前通过 131 项 Vitest、33 项浏览器测试和生产构建。

## 工作入口

| 需要做什么 | 从哪里开始 |
| --- | --- |
| 理解整个项目 | [技术学习手册](FLOWDAY_CODE_LEARNING_GUIDE.md) |
| 查看本轮改动、测试和剩余技术债 | [重构与验收报告](FLOWDAY_REFACTOR_REPORT.md) |
| 修改日历 | [桌面日历](../src/components/planning-calendar.tsx)、[移动日历](../src/components/mobile-calendar.tsx)、[样式](../src/components/calendar.css)、[排程规则](../src/modules/planning/calendar.ts) |
| 维护保存、同步和冲突 | [工作区状态](../src/modules/core/use-workspace.ts)、[增量协议](../src/modules/cloud/delta.ts)、[工作区 API](../src/app/api/workspace/route.ts) |
| 本地运行 | 项目根目录执行 `npm ci` 和 `npm run dev`，打开 [本地站点](http://127.0.0.1:3100/) |
| 验证与发布 | 执行 `npm test`、`npm run build` 和 `npm run test:e2e`。需上线时对照 [部署说明](19-aliyun-deploy.md)，通过 GitHub Actions 构建镜像，等待 ECS 拉取后核对 release |

工作区另有个人脚本和静态页面的未跟踪文件，发布时只暂存本次改动。公开 HTTPS 检查可直接执行。真实 AI 生成、真实账户操作及备份恢复需要对应的授权和环境。把项目在新聊天中打开后，让 Codex 先读本文件与 `AGENTS.md`，再运行 `git status --short --branch`。
