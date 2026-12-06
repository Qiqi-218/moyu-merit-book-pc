# 摸鱼功德簿 2.1

把待办、习惯、专注与情绪，折算成「正念值」与「逍遥值」两项互不抵消的功德，用判词、称号、卷宗与修行房给出温和反馈。

**网页版（主）**：演示环境已于 2026-12-01 下线（云资源已释放）。本地启动或自行部署见 [docs/GETTING_STARTED.md](docs/GETTING_STARTED.md) 与 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。
**桌面版（归档）**：Windows 安装包见 [Releases](https://github.com/Qiqi-218/moyu-merit-book-pc/releases/latest)，保留全部单机能力，但 2.0 起不再新增功能。

## 一、它是什么

- **双轨计分**：正念与逍遥各自累积、互不抵消；完成课业、打卡、专注、写手记、记情绪都会留下痕迹。
- **温和反馈**：每日判词、称号阶梯、成就解锁、周报与热力图，只描述趋势，不评判好坏。
- **两种形态，一套业务**：网页版按账号隔离账本；桌面版默认离线、数据只存本机。
- **联机修行**：6 位修行号、好友申请、在线邀入房，房间内可聊天、组队专注、打气与判词互动。
- **纸墨修行**：2.1 起全站统一设计系统，宣纸底、墨绿、金色，标题宋体、正文无衬线，图表手写 SVG。

## 二、核心能力

| 模块 | 内容 |
| --- | --- |
| 修身 | 今日修行合并卡、今日课业、判词卡、今日摘要、速记 |
| 修行事项 | 待办 / 习惯 / 原则三类事项，按日生成课业，批量改期与归档 |
| 番茄钟 | 环形计时、正计时 / 倒计时、暂停恢复、记入课业、环境音（本地合成） |
| 修心 | 月历、手记时间线、情绪记录、月度情绪分布 |
| 情绪 | 近 30 天情绪强度面积图、情绪占比环形图、按日回顾 |
| 卷宗 | 今日 / 本周合并卡、每日结算、趋势、归档、搜索 |
| 灵台 | 档案头区、称号、成就、年度热力图 |
| 修行房 | 修行号、道友、申请、建房、邀入房、房内互动 |
| 设置 | 外观、提醒、联机、数据备份与规则 |

## 三、两种形态

### 网页版（推荐）

- 地址：<http://119.3.176.200:3000>
- 账号：邀请码注册，每个账号一份独立账本；密码使用 scrypt 哈希，会话 HttpOnly Cookie。
- 联机：登录后进入「修行房」，自动填入中继地址 `ws://119.3.176.200:8080`。
- 适配：桌面与手机浏览器均可使用；手机端侧栏为抽屉导航，触控目标不小于 44px。

### 桌面版（归档）

- 从 Releases 下载 `Setup.2.2.4.exe`（安装版）或 `Portable.2.2.4.exe`（便携版）。
- 默认离线、零网络请求；数据位于系统用户目录的 `data/moyu.json`，可导出 JSON 备份。
- 2.0 起不再新增功能，协议与网页版保持兼容。

## 界面预览

| 修身 | 修行房 | 灵台 |
| --- | --- | --- |
| ![](docs/screenshots/home.png) | ![](docs/screenshots/room.png) | ![](docs/screenshots/spirit.png) |

| 番茄钟 | 情绪 | 登录 |
| --- | --- | --- |
| ![](docs/screenshots/timer.png) | ![](docs/screenshots/mood.png) | ![](docs/screenshots/login.png) |

## 四、快速开始

### 使用网页版

1. 打开 <http://119.3.176.200:3000>，点「持邀请码入道」。
2. 填写邀请码、用户名、密码，注册后自动登录。
3. 按「首次入道」三步完成建档，进入首页。
4. 需要联机时进入「修行房」→ 连接中继 → 把修行号发给道友。

详细说明见 [`docs/GETTING_STARTED.md`](docs/GETTING_STARTED.md)。

### 本地开发

```bash
npm install
npm run dev             # Electron 开发模式
npm run build:web       # 构建网页版（web-dist + out/web-server）
npm run typecheck
npm run test
npm run lint
npm run lint:guard
```

本地启动网页版：

```bash
node out/web-server/index.mjs
# 默认 http://127.0.0.1:3000
```

需要账号时设置邀请码：

```bash
WEB_INVITE_CODES=MYCODE2026 WEB_DEFAULT_RELAY_URL=ws://127.0.0.1:8080 node out/web-server/index.mjs
```

### 部署

单机 ECS 部署、Node 22、systemd、HTTPS 与备案要求，见 [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)。

## 五、联机 2.0

- **修行号**：注册时分配的 6 位码（去除 0/O/1/I），终身不变，同一账号换浏览器也不变。
- **好友**：输入对方修行号发送申请，对方在「修行房」接受或拒绝；好友关系保存在中继数据库中。
- **房间**：建房后得到房间码，可在好友列表一键邀请在线道友；对方收到邀请后一键入房。
- **房间内**：聊天、表情、房主公告、组队专注、同修打气、判词墙、房间周报。
- **边界**：中继只负责房间汇聚、状态转发与展示；不接收账本明细，不参与计分。

协议细节见 [`server/relay/README.md`](server/relay/README.md)。

## 六、架构

```
shared 契约层（类型 / IPC 通道 / Result / 校验 / 规则）
        ↓
domain 纯函数（业务日 / 进度 / 计分 / 结算 / 判词 / 称号 / 成就 / 聚合）
        ↓
services 业务服务（桌面与网页共用；仅 app/backup 依赖 Electron）
        ↓
桌面：Electron IPC（107 通道 + 事件）      网页：server/web（HTTP + SSE）
        ↓                                        ↓
renderer：同一套 Vue 页面，经 window.moyu 适配（Electron IPC / HTTP）
        ↓
server/relay：WebSocket 中继（修行号 / 好友 / 房间 / 专注 / 打气 / 判词）
```

- `src/main/ipc/channelHandlers.ts` 不含 Electron 依赖，桌面与网页共用同一套通道业务。
- 网页版每个账号一套 `JsonStore` + `ServiceContext`，联机会话按账号隔离（`OnlineSession` + `WeakMap`）。
- 桌面端渲染层保持零网络：`scripts/check-no-network.mjs` 对 `src/renderer`（除 `src/renderer/src/web/`）强制检查。

更多细节见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

## 七、目录结构

```
hwict/
├─ src/
│  ├─ shared/            契约与类型（含 107 个 IPC 通道）
│  ├─ main/              主进程：业务服务、存储、联机、IPC
│  │  ├─ ipc/            通道映射（channelHandlers 可被网页复用）
│  │  ├─ online/         WebSocket 客户端与按账号隔离的联机会话
│  │  ├─ services/       业务服务
│  │  └─ store/          JSON 存储、原子写、备份、迁移
│  ├─ preload/           window.moyu 桥接（桌面）
│  └─ renderer/          Vue 3 页面
│     ├─ src/web/        网页版入口、window.moyu HTTP 适配、登录页
│     ├─ src/styles/     设计令牌、基础样式与夜间主题
│     └─ src/views/      16 个页面
├─ server/
│  ├─ relay/             联机中继（WebSocket + SQLite/JSON）
│  └─ web/               网页版服务（账号 / 107 通道 HTTP / SSE / 静态托管）
├─ scripts/              构建、守卫、修复脚本
├─ docs/                 上手、架构、部署、验收、规则
└─ electron-builder.json 桌面安装包配置
```

## 八、设计系统 · 纸墨修行

2.1 起全站使用统一设计系统，方向为「纸墨修行 · 现代东方」：保留宣纸底 `#f5f1e7`、墨绿与金色，用更完整的色阶、4pt 间距与字号阶梯建立层级，正文对比度不低于 WCAG AA 4.5:1。

- **色彩**：纸底四层表面、墨色四级、绿与金各 4–6 级，补齐 hover/active/disabled/focus；夜间主题独立一套等值令牌。
- **排版**：思源宋用于标题，系统无衬线用于正文，数字等宽强调；12–44px 九级字号与 1.25–1.75 行高。
- **布局**：4pt 间距刻度、12 列栅格，内容宽 1200 / 960 / 720；移动端侧栏抽屉、全站单列、触控 ≥44px。
- **组件**：按钮（3 尺寸 5 变体）、输入（40 高，label/hint/error）、卡片（统一头部、两级阴影）、对话框、Toast、空态。
- **图形**：双值合并卡、番茄钟环形、情绪面积图与环形图、年度热力图全部为手写内联 SVG，无图表库。
- **动效**：150–320ms 过渡、页面 8px 上浮、卡片 hover 抬升；`prefers-reduced-motion` 下自动关闭。
- **页面**：首页仪表盘、事项任务行、番茄钟三列、修心月历与时间线、卷宗合并卡、灵台头区、成就横向阶梯、修行房 8/4 双栏、登录双栏意境页。

令牌定义在 `src/renderer/src/styles/tokens.css`，基础样式与响应式在 `base.css`，夜间主题在 `themes.css`。

## 九、质量与测试

| 项 | 命令 | 当前结果 |
| --- | --- | --- |
| 类型检查 | `npm run typecheck` | 0 error |
| 单元测试 | `npm test` | 25 个文件 / 91 用例通过 |
| 中继测试 | `cd server/relay && npm test` | 11 用例通过 |
| 代码规范 | `npm run lint` | 0 warning |
| 设计红线 | `npm run lint:guard` | 裸色值 / 零网络 / 文案三项通过 |
| 桌面构建 | `npm run build` | 成功 |
| 网页构建 | `npm run build:web` | 成功 |

网页版另有真实浏览器验收：双账号修行号隔离、好友申请、接受、建房、邀入房、双人同房，均已在公网实测通过；2.1 另做桌面与移动全页截图评审、夜间主题对比度抽查。

## 十、数据与安全

- 网页版：账号密码 scrypt 加盐哈希，会话 7 天；每个账号独立目录 `data/users/<uid>`；邀请码注册，单码最多 5 个账号。
- 桌面版：数据只存本机；`contextIsolation`、`sandbox`、`nodeIntegration: false`；CSP 与 `webRequest` 双重拦截外部网络。
- 中继：进站字段白名单、限流、断线宽限、`X-Forwarded-For` 仅在 `TRUST_PROXY=1` 时信任；SSH 禁密码登录。
- 备份：桌面版支持 JSON 导出/导入；网页版暂不提供文件导出，数据在服务端目录内。

## 十一、文档

- [上手与常见问题](docs/GETTING_STARTED.md)
- [架构说明](docs/ARCHITECTURE.md)
- [部署与运维](docs/DEPLOYMENT.md)
- [验收记录](docs/ACCEPTANCE.md)
- [规则文件说明](docs/rules.md)
- [联机中继](server/relay/README.md)
- [网页服务](server/web/README.md)
- [RDS / Redis 接入](docs/RDS-REDIS.md)
- [队友使用说明](docs/TEAM_GUIDE.md)
- [变更日志](CHANGELOG.md)

## 许可

## AI 能力（网页版）

网页版支持华为云 MaaS 大模型提供的「AI 解读」「AI 周报」「问道」，未配置 Key 时优雅回退。详见 [docs/AI.md](docs/AI.md)。

| AI 判官 | AI 周报 | 问道 |
| --- | --- | --- |
| ![](docs/screenshots/ai-verdict.png) | ![](docs/screenshots/ai-weekly.png) | ![](docs/screenshots/ai-ask.png) |

未配置 Key 时回退为规则判词，不阻塞使用：

![](docs/screenshots/ai-fallback.png)

## 数据存储（RDS / Redis，可选）

网页版默认用本地 `users.json`/`invites.json` + 内存会话与限流；可切换为华为云 **RDS for MySQL** 与 **DCS Redis**，未配置即回退、不改变现有行为。详见 [docs/RDS-REDIS.md](docs/RDS-REDIS.md)。

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `RDS_HOST` / `RDS_PORT` | 空 / `3306` | RDS 内网地址与端口 |
| `RDS_USER` / `RDS_PASSWORD` / `RDS_DATABASE` | `root` / 空 / 空 | RDS 账号、密码、库名 |
| `REDIS_HOST` / `REDIS_PORT` | 空 / `6379` | DCS 内网地址与端口 |
| `REDIS_PASSWORD` / `REDIS_DB` | 空 / `0` | Redis 密码与库号 |

迁移：`node server/web/scripts/migrate-to-rds.mjs [--dry-run]`；`/healthz` 的 `backends` 字段可确认当前后端。

## 许可

MIT
