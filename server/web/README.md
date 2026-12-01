# 网页版服务（server/web）

把桌面端的 107 个通道通过 HTTP 暴露给浏览器，并提供账号、会话、每账号独立账本、SSE 事件与静态托管。

## 一、运行

**必须 Node 22 或以上**：联机客户端使用全局 `WebSocket`，Node 18 不提供。

```bash
# 从仓库根构建
npm run build:web

# 启动
WEB_INVITE_CODES=MYCODE2026 \
WEB_DEFAULT_RELAY_URL=ws://127.0.0.1:8080 \
node out/web-server/index.mjs
```

默认监听 `0.0.0.0:3000`，静态目录为运行时工作目录下的 `web-dist`。

## 二、环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `WEB_PORT` | `3000` | 端口 |
| `WEB_HOST` | `0.0.0.0` | 监听地址 |
| `WEB_DATA_DIR` | `./data/web` | 账号、邀请码、每账号账本 |
| `WEB_INVITE_CODES` | 空 | 逗号分隔邀请码；空则首启生成一个并在日志打印一次 |
| `WEB_APP_VERSION` | 读 `package.json` | 版本号 |
| `WEB_RULES_PATH` | `resources/rules/default-rules.json` | 规则文件 |
| `WEB_DEFAULT_RELAY_URL` | 空 | 账号未设置中继地址时的默认值 |
| `NODE_ENV` | - | `production` 下启用生产校验 |

## 三、接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/healthz` | `{ status, users, uptimeSec }` |
| POST | `/api/auth/register` | `{ inviteCode, username, password }`，成功即下发会话 |
| POST | `/api/auth/login` | `{ username, password }` |
| POST | `/api/auth/logout` | 清除会话 |
| GET | `/api/auth/me` | 当前用户（含 6 位修行号） |
| POST | `/api/invoke` | `{ channel, payload }` → 与桌面同构的 `Result` |
| GET | `/api/events` | SSE，事件名为通道名 |
| GET | `/api/ai/persona` | 返回 `{ persona, traits }`（六维性格） |
| POST | `/api/ai/persona` | `{ persona }` 切换口吻并微调 traits |
| POST | `/api/ai/daily` | 每日寄语，命中当日缓存返回 `source:'cache'`，否则调用模型（每天最多 1 次） |
| POST | `/api/ai/verdict` | 今日判词（失败回退规则文本） |
| POST | `/api/ai/weekly` | 本周解读（失败回退规则文本） |
| POST | `/api/ai/ask` | `{ question }` 问道（失败 `E_AI_UNAVAILABLE`） |

未登录返回 401 `E_UNAUTHORIZED`；未知通道返回 `E_UNKNOWN_CHANNEL`；登录/注册按 IP 每分钟 10 次限流。

## 四、账号与身份

- 邀请码注册：单码最多 5 个账号；用户名 3–24 字符，大小写不敏感唯一；密码 8–72 字符。
- 密码：`scrypt` 加盐哈希；会话 32 字节随机 token，HttpOnly Cookie，7 天。
- 修行号：注册时生成 6 位唯一码（去除 0/O/1/I），与账号绑定。
- 身份对齐：加载账号运行时，强制 `settings.onlineDeviceId = web-<uid>`、`onlineFriendCode = 修行号`，保证换浏览器后中继看到的身份不变。

## 五、数据布局

```text
data/web/
├─ users.json                  # 账号（uid、用户名、salt、hash、修行号）
├─ invites.json                # 邀请码与使用记录
└─ users/<uid>/
   ├─ data/moyu.json           # 该账号的账本
   ├─ data/rules.json          # 规则
   └─ backups/                 # 自动备份
```

每个账号一套 `JsonStore + ServiceContext`；联机会话同样按账号隔离。

## 六、与桌面版的差异

| 能力 | 网页版 |
| --- | --- |
| 打开数据目录 / 规则文件 | 不支持（返回 `E_UNSUPPORTED_WEB`） |
| 文件对话框导出/导入 | 不支持，入口在网页模式隐藏 |
| 窗口控制 / 迷你计时器 | 不支持，入口隐藏 |
| 其余业务（事项、专注、手记、情绪、卷宗、成就、联机） | 支持 |

## 七、部署

systemd、Node 22、环境变量、HTTPS 与验收见 [部署文档](../../docs/DEPLOYMENT.md)。

## AI 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `MAAS_BASE_URL` | 空 | 华为云 MaaS 推理地址。可填基础地址（如 `https://api.modelarts-maas.com/v2`，程序请求 `${MAAS_BASE_URL}/chat/completions`），也可直接填完整 `.../v2/chat/completions`（不再重复拼接） |
| `MAAS_API_KEY` | 空 | MaaS API Key（仅服务端使用，不写入代码/文档/日志） |
| `MAAS_MODEL` | `deepseek-v4.1-flash-1017` | 模型名 |
| `MAAS_TIMEOUT_MS` | `25000` | AI 请求超时毫秒 |
| `MAAS_MOCK` | 空 | 设 `1` 返回固定示例，便于无 Key 验收 |

## RDS / Redis（可选，持久化后端）

默认使用 `users.json` / `invites.json` + 内存会话与限流。配置以下变量即切换到华为云 RDS for MySQL / DCS Redis；不配置或连接失败时自动回退，行为不变。详见 [docs/RDS-REDIS.md](../../docs/RDS-REDIS.md)。

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `RDS_HOST` / `RDS_PORT` | 空 / `3306` | RDS 内网地址与端口（不配置 `RDS_HOST` 即用 JSON） |
| `RDS_USER` / `RDS_PASSWORD` / `RDS_DATABASE` | `root` / 空 / 空 | RDS 账号、密码、库名 |
| `REDIS_HOST` / `REDIS_PORT` | 空 / `6379` | DCS 内网地址与端口（不配置 `REDIS_HOST` 即用内存） |
| `REDIS_PASSWORD` / `REDIS_DB` | 空 / `0` | Redis 密码与库号 |

- `/healthz` 返回 `backends: { users, invites, sessions, rate }` 与 `db: 'ok'|'degraded'`。
- 迁移现有 JSON 数据：`node server/web/scripts/migrate-to-rds.mjs [--dry-run]`。
- 构建将 `mysql2`、`ioredis` 设为 esbuild external，**部署需 `npm install --omit=dev`** 安装生产依赖后运行。
