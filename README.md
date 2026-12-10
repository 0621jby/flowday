# FlowDay

个人执行教练 · Personal Execution Coach

FlowDay V1.6 提供任务和目标管理、多时段排程、专注、复盘、成长报告和 AI 执行教练。正式服务使用 Supabase Auth 与数据库，支持跨设备同步。可在手机或电脑安装 PWA。

[正式站点](https://flowday.jianghushinian.com/) · [项目交接](docs/FLOWDAY_HANDOFF.md) · [技术学习手册](docs/FLOWDAY_CODE_LEARNING_GUIDE.md)

## 启动

建议使用与生产镜像一致的 Node.js 24。安装依赖后启动开发服务。

```bash
npm ci
npm run dev
```

打开 [本地 FlowDay](http://127.0.0.1:3100/)。用 `npm run build` 生成生产构建，再用 `npm start` 运行。

未配置云端时，数据仍保存在当前浏览器，首次生成示例任务和目标；请定期导出。云端配置后，首页要求登录，新账户为空，可从个人设置预览并确认迁移本地数据。

## V1.6 安装与更新

从右上角头像进入「基础设置」，点「安装 FlowDay」卡片中的按钮。Android 和 Windows 可通过 Chrome 安装，Windows 也支持 Edge。iPhone 在 Safari 中点「分享」，选择「添加到主屏幕」。

本地体验安装和断网启动时，先运行 `npm run build`，再运行 `npm start`。公网使用 HTTPS。镜像已包含安装图标和离线页，发布时保留 `/sw.js` 的禁缓存响应头，以及 `/_next/static/` 的版本化资源。本次升级无需新增密钥或数据库迁移。

首次联网打开后，离线也可打开启动页。已打开的云端工作区可将新建任务暂存在设备，其他已提交的修改沿用当前窗口的暂存机制，请保留窗口至同步完成。联网后自动重试，版本冲突可以导出处理。离线启动页仅提供重连入口，个人工作区、认证和 AI 内容均不写入公共缓存。

检测到新版本时可更新或稍后处理。稍后可在「基础设置」安装卡片内继续更新。编辑、同步或专注期间先完成当前操作。

## 接入 Supabase

本地演示无需连接 Supabase。为独立开发环境接入时，以当前的正式迁移和部署配置为准。 [云端部署和维护](docs/19-aliyun-deploy.md)

1. 准备空白 Supabase 开发项目，按文件名顺序应用 [正式迁移](supabase/migrations/)。已上线项目由部署流程根据迁移登记执行待应用文件。
2. 将 [.env.example](.env.example) 复制为 `.env.local`，填写项目 URL、Publishable key 和本站 APP_ORIGIN。无需 service_role 或数据库密码。
3. 配置 Supabase Email/password 及邮箱确认，Site URL 为 `http://127.0.0.1:3100`，允许回调 `http://127.0.0.1:3100/auth/callback`，然后重新启动。
4. 注册、验证邮箱、登录，进入个人设置迁移本地数据或直接创建自己的任务。

云端工作区区分本机暂存、待同步与云端已确认。新建任务可以在本机排队。日历连续修改会先在当前标签页呈现，并合并为一次后台保存。断网恢复后可重试，版本冲突可导出待确认变更。云端采用前台轮询和恢复联网时拉取。

## AI 教练体验与配置

点击工作台的“AI 拆解新目标”“AI 调整今日计划”或“查看执行画像”；任务详情中也可展开 AI 求助。建议先预览，确认后才经现有保存接口执行。Mock 演示不会调用外部模型。

云端使用前按顺序应用全部迁移，并配置服务端 AI_PROPOSAL_SECRET（至少 32 个随机字符）。真实模型由项目所有者通过 AI_ENABLE_PAID_CALLS 启用，并配置 AI_PROVIDER、AI_API_URL、AI_API_KEY 和 AI_MODEL。 [DeepSeek 与兼容供应商配置](docs/18-v1.5-saas.md)

## 工程入口

```text
src/app/                     页面、认证回调、受保护的 API
src/components/              保留现有工作台，增加登录和迁移预览
src/modules/core/            模型、本地仓库、异步保存与冲突保护
src/modules/cloud/           云端读写及业务数据校验
src/lib/supabase/             服务端用户会话与配置
src/proxy.ts                 页面请求前刷新会话
src/modules/planning/        确定性排程引擎与日历操作
src/modules/coach/           AI 服务、Provider、建议验证、签名、额度与规则回退
supabase/migrations/         已执行本地 PostgreSQL 测试的数据库迁移
tests/                       单元、接口与数据库隔离/事务测试
e2e/                         原有界面浏览器回归测试
docs/                        架构基线和实施交付
```

## 验证

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e
```

数据库测试使用 PGlite 与模拟的 Supabase 身份上下文，接口测试使用服务替身。浏览器测试在 3110 端口启动隔离的生产构建，使用 Chrome 和 Mock 模型。最新结果和公网验证范围见 [重构与验收报告](docs/FLOWDAY_REFACTOR_REPORT.md)。

[文档索引](docs/README.md) · [V1.2 AI 教练](docs/16-v1.2-ai-coach.md) · [V1.1 接入与交付](docs/15-v1.1-saas-setup.md) · [原本地 MVP 交接](docs/12-mvp-handoff.md)
