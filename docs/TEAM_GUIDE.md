# 队友使用说明

本说明面向拿到源码包的队友，覆盖「跑起来、看懂结构、本地联调、部署到云、排查问题」的全过程。源码包不含 `node_modules`、构建产物、安装包、Terraform 状态与任何密钥。

---

## 一、这是什么

「摸鱼功德簿」是一个把待办、习惯、专注、手记与情绪折算成「正念」「逍遥」两项功德的轻修行工具。

- 主形态：网页版（账号注册、每账号独立账本）
- 附形态：桌面版（Electron，本地离线，2.0 起归档）
- 联机：修行号、好友申请、建房、邀请、房内互动
- AI：华为云 MaaS 大模型的判词、周报、问道，以及 6 维性格系统
- 云服务：华为云 ECS 部署，账号/邀请码走 RDS，会话/限流走 Redis

当前版本：`2.2.4`。

> 2.2.2 修复桌面端事项列表为空；2.2.3 修复手记 `tagIds` 同类问题；2.2.4 修复番茄钟环境音无声/过轻。请使用 **2.2.4** 安装包。

---

## 二、体验方式

> 线上演示环境（ECS/RDS/Redis）已于 2026-12-01 全部销毁，以下地址不再可用；如需在线体验，请按第九节重新部署，或直接本地运行。线上数据已备份到 `backup/cloud-20261201/`。

- 历史网页地址：`http://119.3.176.200:3000`（已下线）
- 历史联机地址：`ws://119.3.176.200:8080`（已下线）
- 历史测试账号：`verify01`、`bugtest1`（密码 `passw0rd123`）
- 历史邀请码：`TEST2CODE`

---

## 三、目录结构

```
hwict/
├─ src/
│  ├─ shared/          共享契约：类型、IPC 通道、Result、校验、规则
│  ├─ main/            主进程（Electron）：domain / services / store / online / ipc
│  ├─ preload/         桌面版 window.moyu 桥接
│  └─ renderer/        Vue 3 页面
│     ├─ src/views/    页面（首页、事项、番茄钟、修心、情绪、卷宗、灵台、修行房、设置等）
│     ├─ src/components/ 组件（含 icons 自研图标、online 联机面板）
│     ├─ src/stores/   Pinia 状态
│     ├─ src/web/      网页版入口、window.moyu HTTP 适配、登录页
│     └─ src/styles/   设计令牌、基础样式、夜间主题
├─ server/
│  ├─ relay/           联机中继（WebSocket + SQLite/JSON）
│  └─ web/             网页服务（账号、HTTP 通道、SSE、AI、RDS/Redis）
├─ scripts/            构建、守卫、修复脚本
├─ docs/               文档与界面截图
├─ build/              程序图标（ico/png）
├─ resources/          桌面托盘图标等
├─ electron-builder.json
├─ package.json
└─ LICENSE              MIT
```

---

## 四、环境要求

- Node.js **22 或以上**（网页服务需要内置 WebSocket；Node 18 不支持）
- npm 10+
- Git
- Windows / macOS / Linux 均可；桌面版仅 Windows 打包

检查：

```bash
node -v   # 应为 v22+
npm -v
```

> 如果本机是 Node 18，网页服务能启动但联机连不上中继（无全局 WebSocket），请升级 Node。

---

## 五、本地运行

### 1. 安装依赖

```bash
npm install
```

### 2. 启动联机中继（可选，联机才需要）

```bash
cd server/relay
npm install
npm start
# 默认 ws://127.0.0.1:8080
npm test        # 协议与存储测试
```

### 3. 构建并启动网页版

```bash
# 回到仓库根
npm run build:web

WEB_INVITE_CODES=TEAMCODE \
WEB_DEFAULT_RELAY_URL=ws://127.0.0.1:8080 \
node out/web-server/index.mjs
```

打开 <http://127.0.0.1:3000>：

1. 点「持邀请码入道」
2. 邀请码填 `TEAMCODE`
3. 设置用户名与密码（8–72 字符）
4. 完成「首次入道」三步，进入首页

Windows PowerShell 写法：

```powershell
$env:WEB_INVITE_CODES="TEAMCODE"
$env:WEB_DEFAULT_RELAY_URL="ws://127.0.0.1:8080"
node out/web-server/index.mjs
```

### 4. 启动桌面版（可选）

```bash
# Windows Git Bash / macOS / Linux
env -u ELECTRON_RUN_AS_NODE npm run dev

# Windows PowerShell
$env:ELECTRON_RUN_AS_NODE=""
npm run dev
```

> CodeArts/部分宿主环境会预设 `ELECTRON_RUN_AS_NODE=1`，导致 Electron 被当成 Node 启动；清除该变量即可。打包后的安装版不受影响。

### 5. 常用脚本

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | Electron 开发模式 |
| `npm run build` | 类型检查 + 桌面构建 |
| `npm run build:web` | 网页构建（`web-dist` + `out/web-server`） |
| `npm run build:web-server` | 仅构建网页服务 |
| `npm test` | 单元测试（27 文件 / 101 用例） |
| `npm run typecheck` | Node + Web 类型检查 |
| `npm run lint` | ESLint |
| `npm run lint:guard` | 裸色值 / 零网络 / 文案三项红线 |
| `npm run dist:win` | Windows 安装包（NSIS + 便携） |

---

## 六、账号与数据

- 邀请码注册；单码最多 5 个账号；用户名唯一，密码 scrypt 加盐哈希。
- 每个账号独立数据目录：`<WEB_DATA_DIR>/users/<uid>/data/moyu.json`。
- 账号库：未配置 RDS 时是 `<WEB_DATA_DIR>/users.json`；配置后写入 RDS。
- 会话：未配置 Redis 时在内存（重启掉登录）；配置后在 Redis（重启保持）。
- 修行号：注册时分配的 6 位码，终身不变；换浏览器身份不变（`web-<uid>`）。

---

## 七、AI 功能（华为云 MaaS）

### 1. 配置

在网页服务环境变量里配置：

```dotenv
MAAS_BASE_URL=https://api.modelarts-maas.com/v2
MAAS_API_KEY=<你的 Key>
MAAS_MODEL=deepseek-v4.1-flash-1017
# 可选
MAAS_TIMEOUT_MS=25000
MAAS_MOCK=0
```

- Key 只在服务端使用，不会下发前端。
- `MAAS_MOCK=1` 可在无 Key 时返回示例文本，用于本地演示。
- 未配置或调用失败时自动回退规则判词，页面不报错。

### 2. 功能

| 功能 | 入口 | 说明 |
| --- | --- | --- |
| AI 判官 | 首页判词卡「AI 解读」 | 按当日双值、完成数、情绪标签生成判词 |
| AI 周报 | 卷宗周报卡「AI 解读」 | 本周汇总 + 下周建议 |
| 问道 | 灵台「问道」 | 围绕汇总数据提问（不传日记正文） |
| 今日寄语 | 首页「今日寄语」 | 每天最多调用一次并缓存 |
| 性格倾向 | 灵台 6 维条 | 温柔/佛系/傲娇/可爱/清冷/幽默，按行为每日演化 |

限流：每账号每分钟 6 次模型调用。

> 桌面版保持离线，AI 入口只在网页版显示。

---

## 八、联机

1. 双方登录网页版，进入「修行房」，点「连接中继」。
2. 把「我的修行号」发给对方；对方输入后点「发送申请」。
3. 收到申请后点「接受」，对方进入「我的道友」。
4. 房主「立一间房」，在道友列表点「邀入房」，对方收到横幅后点「入房」。
5. 房内可聊天、发表情、组队专注、打气、判词墙、房间周报。

房间码也可直接加入。刷新页面会自动恢复联机（已登录且开启过联机时）。

---

## 九、部署到华为云（参考）

### 1. ECS

- Ubuntu 22.04，2C4G 起，安全组放行 22（限源）、3000、8080
- 安装独立 Node 22（不要覆盖系统 Node 18，中继可用 18）：

```bash
cd /opt
curl -fL -o node22.tar.xz https://mirrors.huaweicloud.com/nodejs/v22.20.0/node-v22.20.0-linux-x64.tar.xz
tar xf node22.tar.xz && mv node-v22.20.0-linux-x64 node22
/opt/node22/bin/node -v
```

### 2. 网页服务

```text
/opt/moyu-web/
├─ out/web-server/index.mjs
├─ out/web-server/node_modules/   # 构建时复制的 mysql2/ioredis 依赖
├─ web-dist/
├─ resources/rules/default-rules.json
└─ data/
```

环境变量文件 `/opt/moyu-web/web.env`（权限 600）：

```dotenv
WEB_PORT=3000
WEB_HOST=0.0.0.0
WEB_DATA_DIR=/opt/moyu-web/data
WEB_RULES_PATH=/opt/moyu-web/resources/rules/default-rules.json
WEB_APP_VERSION=2.2.4
WEB_INVITE_CODES=CHANGE_ME
WEB_DEFAULT_RELAY_URL=ws://<公网IP>:8080
NODE_ENV=production

# 可选：华为云 MaaS
MAAS_BASE_URL=https://api.modelarts-maas.com/v2
MAAS_API_KEY=<你的 Key>
MAAS_MODEL=deepseek-v4.1-flash-1017

# 可选：RDS / Redis（不填则回退本地 JSON/内存）
RDS_HOST=10.x.x.x
RDS_PORT=3306
RDS_USER=root
RDS_PASSWORD=<密码>
RDS_DATABASE=moyu
REDIS_HOST=10.x.x.x
REDIS_PORT=6379
REDIS_PASSWORD=<密码>
REDIS_DB=0
```

systemd 单元 `/etc/systemd/system/moyu-web.service`：

```ini
[Unit]
Description=Moyu Merit Book Web
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/moyu-web
ExecStart=/opt/node22/bin/node out/web-server/index.mjs
EnvironmentFile=/opt/moyu-web/web.env
Restart=always
RestartSec=3
User=relay
Group=relay
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/opt/moyu-web/data

[Install]
WantedBy=multi-user.target
```

### 3. 联机中继

`server/relay` 上传后用 systemd 常驻，端口 8080；生产环境必须设置 `TOKEN_SECRET`，反代后设 `TRUST_PROXY=1`。详见 `server/relay/deploy/DEPLOY.md`。

### 4. RDS / Redis（可选）

- RDS for MySQL 8.0：建库 `moyu`，安全组只放行 ECS 内网 3306
- DCS Redis：安全组只放行 ECS 内网 6379
- 首次切换：

```bash
cd /opt/moyu-web/out/web-server
set -a && . /opt/moyu-web/web.env && set +a
WEB_DATA_DIR=/opt/moyu-web/data node scripts/migrate-to-rds.mjs
systemctl restart moyu-web
curl -s http://127.0.0.1:3000/healthz
```

`healthz` 的 `backends` 应显示 `users/invites: rds`、`sessions/rate: redis`。去掉 RDS/Redis 环境变量并重启即回退。

### 5. HTTPS（可选）

用 Caddy 反代 3000 与 8080；大陆 443 需要已完成 ICP 备案的域名。示例见 `server/relay/deploy/Caddyfile`。

---

## 十、测试与质量

```bash
npm run typecheck
npm test
npm run lint
npm run lint:guard
npm run build
npm run build:web
```

当前基线：typecheck 0、27 文件 101 用例、eslint 0、三项守护通过、桌面与网页构建成功。

---

## 十一、常见问题

| 现象 | 原因 / 处理 |
| --- | --- |
| 网页联机连不上 | 服务端 Node 18 没有全局 WebSocket；升级 Node 22 |
| Electron 启动即退出 / 被当 Node | 清除 `ELECTRON_RUN_AS_NODE` 后再启动 |
| `npm` 报找不到 node | 在 Git Bash 下执行，或设置 `npm_config_script_shell` 指向 bash |
| vitest/esbuild 崩溃 | 删除 `node_modules` 重装 |
| 注册返回 409 | 用户名已占用 |
| 注册返回 403 | 邀请码无效或名额用完 |
| AI 返回「请求太频繁」 | 每账号每分钟 6 次，等一分钟 |
| AI 没反应 | 未配置 Key 或网络失败；会回退规则判词 |
| 刷新后要重新登录 | 未配置 Redis（会话在内存）；配置后保持 |
| 重启后账号还在但登录掉了 | 同上，会话未持久化 |
| 浏览器自动化出现 `reading 'id'` | 测试用浏览器扩展污染；无扩展的干净 profile 不复现 |
| 换成 8080 端口被占用 | 改 `PORT` 或先停旧进程 |

---

## 十二、赛题与链接

- GitHub：<https://github.com/Qiqi-218/moyu-merit-book-pc>
- Releases：<https://github.com/Qiqi-218/moyu-merit-book-pc/releases>
- 文档：
  - `README.md` 总览
  - `docs/GETTING_STARTED.md` 上手指南
  - `docs/ARCHITECTURE.md` 架构
  - `docs/DEPLOYMENT.md` 部署运维
  - `docs/AI.md` AI 与性格
  - `docs/RDS-REDIS.md` 云数据库接入
  - `docs/ACCEPTANCE.md` 验收记录
- 界面截图：`docs/screenshots/`

---

## 十三、安全注意

- 不要提交或外发：`MAAS_API_KEY`、RDS/Redis 密码、SSH 私钥、Terraform state、`.env`。
- 线上测试账号仅供内部体验，正式演示建议新建账号。
- 生产环境务必：SSH 仅密钥、RDS/Redis 仅内网、`TOKEN_SECRET` 非默认、HTTPS。
