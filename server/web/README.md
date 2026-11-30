# 摸鱼功德簿 · 浏览器版服务端 API

把桌面端现有业务逻辑通过 HTTP 暴露出来，供后续网页前端调用。服务端只使用 Node.js 内置模块，复用 `src/main/services`、`src/main/store` 中的业务代码，不复制业务逻辑、不引入第三方依赖。

## 运行步骤

在仓库根目录 `E:/hwict1/hwict` 下执行：

```bash
# 1. 安装依赖（首次）
npm install

# 2. 构建服务端（输出 out/web-server/index.mjs，并复制默认规则文件）
npm run build:web-server

# 3. 启动服务（默认端口 3000，数据目录 ./data/web）
node out/web-server/index.mjs

# 4. 指定端口 / 数据目录 / 邀请码启动
WEB_PORT=3100 WEB_DATA_DIR=./data/web-test WEB_INVITE_CODES=MYCODE2024 node out/web-server/index.mjs
```

启动成功后终端会输出单行 JSON：

```json
{"event":"web_listen","host":"0.0.0.0","port":3000,"dataDir":"E:/hwict1/hwict/data/web"}
```

若未通过环境变量配置邀请码，首次启动会自动生成一个 8 位邀请码，并只打印一次：

```json
{"event":"invite_code_generated","invite_code_generated":"ABCD2345"}
```

停止服务：`Ctrl+C`，或在收到 `SIGTERM` / `SIGINT` 时优雅退出。

> 本阶段不包含网页前端。静态托管目录为 `<repo>/web-dist`，目录不存在时访问非 `/api` 路径会返回 503 与提示「网页资源未构建，请先执行 npm run build:web」。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `WEB_PORT` | `3000` | 监听端口 |
| `WEB_HOST` | `0.0.0.0` | 监听地址 |
| `WEB_DATA_DIR` | `./data/web` | 数据根目录（相对路径按当前工作目录解析） |
| `WEB_INVITE_CODES` | 空 | 邀请码，多个用英文逗号分隔；为空时首次启动自动生成 |
| `WEB_APP_VERSION` | 根 `package.json` 的 `version` | 写入各用户数据文档的版本号 |
| `WEB_RULES_PATH` | `resources/rules/default-rules.json` | 默认规则文件路径（相对路径按当前工作目录解析） |
| `WEB_DEFAULT_RELAY_URL` | 空 | 新用户默认联机中继地址（如 `ws://127.0.0.1:8080/ws`）；为空则不填充 |

## 接口清单

所有业务响应均为与桌面端同构的 `Result`：成功 `{ ok: true, data }`，失败 `{ ok: false, error: { code, message } }`。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/auth/register` | 注册，body `{ inviteCode, username, password }`，成功返回 `{ ok:true, data:{ user:{uid,username} } }` |
| `POST` | `/api/auth/login` | 登录，body `{ username, password }`，成功后写入 Cookie `moyu_sid` |
| `POST` | `/api/auth/logout` | 退出登录，清除会话与 Cookie |
| `GET` | `/api/auth/me` | 当前登录用户，未登录返回 401 |
| `POST` | `/api/invoke` | 调用桌面端通道，body `{ channel, payload }`，需登录 |
| `GET` | `/api/events` | SSE 事件流，需登录；每 15 秒发送 `: ping` 心跳 |
| `GET` | `/healthz` | 健康检查 `{ status, users, uptimeSec }` |

`/api/invoke` 的 `channel` 取值为 `src/shared/ipc.ts` 中 `IPC` 的原始值（如 `moyu:app:bootstrap`、`moyu:events:list`），`payload` 与桌面端入参一致，服务端复用 `guardPayload` 做参数校验。未知通道返回 `E_UNKNOWN_CHANNEL`，未登录返回 401 `E_UNAUTHORIZED`。

### 调用示例（curl）

```bash
# 注册
curl -s -X POST http://127.0.0.1:3100/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"inviteCode":"TESTCODE","username":"tester01","password":"passw0rd123"}'

# 登录并保存 cookie
curl -s -c cookie.txt -X POST http://127.0.0.1:3100/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"tester01","password":"passw0rd123"}'

# 当前用户
curl -s -b cookie.txt http://127.0.0.1:3100/api/auth/me

# 调用通道
curl -s -b cookie.txt -X POST http://127.0.0.1:3100/api/invoke \
  -H 'Content-Type: application/json' \
  -d '{"channel":"moyu:app:bootstrap","payload":null}'

# 登出
curl -s -b cookie.txt -X POST http://127.0.0.1:3100/api/auth/logout
```

## 账号、邀请码与会话

- 用户名：3–24 字符，仅允许字母、数字、下划线或中文（`[A-Za-z0-9_\u4e00-\u9fa5]`），大小写不敏感且全局唯一。
- 密码：8–72 字符。存储使用 `scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 })`，salt 为 16 字节 hex，校验使用 `timingSafeEqual`。
- 邀请码：优先使用 `WEB_INVITE_CODES`；未配置时首次启动生成一个 8 位邀请码写入 `invites.json` 并打印一次。每个邀请码最多供 5 个账号使用，注册时把 uid 记入 `usedBy`。
- 会话：服务端内存 `Map<token, {uid, expiresAt}>`，token 为 32 字节 hex，有效期 7 天。Cookie 名 `moyu_sid`，属性 `HttpOnly; SameSite=Lax; Path=/`，HTTP 下不附加 `Secure`。
- 登录 / 注册按 IP 限流：每 IP 每分钟 10 次，超限返回 429 `E_RATE_LIMITED`。

## 数据目录布局

```
<WEB_DATA_DIR>/
├── users.json                     # 账号库：[{ uid, username, salt, hash, createdAt }]
├── invites.json                   # 邀请码库：[{ code, createdAt, usedBy: [uid...] }]
└── users/
    └── <uid>/
        ├── data/
        │   ├── moyu.json          # 该用户的数据文档
        │   └── rules.json         # 规则文件
        └── backups/               # 备份快照
```

`users.json` / `invites.json` 采用「临时文件 + rename」原子写入。每个用户拥有独立的 `JsonStore`、`BackupManager` 与 `ServiceContext`，首次访问时加载并迁移数据，初始化按 uid 缓存 Promise 以保证并发安全。

## 与桌面版的差异

- Web 登录即视为已解锁，不受本地口令锁拦截。
- 文件对话框相关通道不可用：`exportJson`、`createBackup`、`restoreBackup`、`importJson`。
- 窗口控制与系统集成通道不可用：`openDataDir`、`openRulesFile`、`quitApp`、`window*`、`openMini`。上述不可用通道统一返回 `E_UNSUPPORTED_WEB`「网页版暂不支持该操作」；窗口状态返回安全默认值。
- 桌面端迷你计时器、托盘、通知、全局快捷键等能力在 Web 端不存在。
- 其余业务通道（资料、设置、标签、事项、实例、打卡、计时、日记、结算、卷宗、成就、洞见、在线等）与桌面端行为一致，服务端与桌面端共用同一套映射（`src/main/ipc/channelHandlers.ts`）。

## 安全头

API 响应统一附加 `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`；请求体上限 1MB，超限返回 413。
