# 架构说明

2.0 起，同一套业务代码同时服务桌面端与网页版；联机由独立中继承担。本文说明分层、数据流与关键设计。

## 一、分层

```
shared 契约层
  类型、IPC 通道名、Result、参数校验、规则常量
        ↓
domain 纯函数层
  业务日、进度、计分、结算、判词、称号、成就、聚合
        ↓
store 数据层
  JSON 仓库、串行写队列、原子写、备份、迁移、索引
        ↓
services 业务层
  事项、课业、打卡、番茄钟、手记、情绪、卷宗、成就、设置、联机
        ↓
接入层
  桌面：Electron IPC + preload
  网页：server/web（HTTP + SSE）
        ↓
renderer
  同一套 Vue 3 页面，只通过 window.moyu 访问业务
```

`services` 中只有 `appService` 与 `backupService` 依赖 Electron（文件对话框、系统外壳），其余为纯 Node 代码。`src/main/ipc/channelHandlers.ts` 因此可以同时被桌面和网页引用。

## 二、桌面端

- 主进程是唯一可信数据源；渲染进程 `contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`。
- `preload` 只暴露 `window.moyu`，不暴露 `ipcRenderer`。
- 107 个 invoke 通道，入参统一经过 `guard.ts` 校验（类型、长度、枚举、数值范围、原型污染键）。
- 运行时通过 CSP 与 `webRequest` 双重拦截外部网络，渲染层保持零网络。
- 数据：`<userData>/data/moyu.json`，原子写 + 串行队列 + 自动备份。

## 三、网页版

### 请求链路

```
浏览器 Vue 页面
   │  window.moyu（src/renderer/src/web/moyuApi.ts）
   │  POST /api/invoke { channel, payload }
   ▼
server/web（Node 22）
   │  会话校验 → guardPayload → channelHandlers
   ▼
ServiceContext（每账号一套）
   │  JsonStore / BackupManager / services
   ▼
data/users/<uid>/data/moyu.json
```

- 账号：邀请码注册、scrypt 加盐哈希、HttpOnly Cookie，会话 7 天。
- 隔离：`RuntimeManager` 以 uid 为键缓存 `JsonStore + ServiceContext`，不同账号互不可见。
- 身份：登录后强制 `settings.onlineDeviceId = web-<uid>`、`onlineFriendCode = 账号修行号`，换浏览器身份不变。
- 事件：`ctx.emit` → `EventHub` → 该账号的 SSE 连接；浏览器按事件名分发给 `window.moyu.on.*`。
- 静态资源：`web-dist` 由同一服务托管，SPA 回退到 `index.html`（构建产物为 `index.web.html` 时自动兼容）。

### 通道复用

`channelHandlers.ts` 把 107 个通道映射为纯业务调用，平台相关操作（打开目录、导出文件、窗口控制、迷你计时器）通过 `ChannelPlatformOps` 注入：

- 桌面：`appService` / `backupService` / `windowBridge`。
- 网页：不支持的操作返回 `E_UNSUPPORTED_WEB`，前端在网页模式隐藏对应入口。

## 四、联机中继

- 独立进程，WebSocket + SQLite（Node 18 自动回退 JSON）。
- 身份：设备 `deviceId` + 6 位修行号；好友关系与好友申请持久化。
- 房间：房间码、成员、房主、公告、组队专注、打气、判词墙、房间周报。
- 安全：进站字段白名单、限流、消息大小上限、断线宽限；`X-Forwarded-For` 仅在 `TRUST_PROXY=1` 时信任。
- 中继不接收账本明细，不参与计分；只转发展示所需的最小字段。

### 会话隔离

联机会话不是模块单例，而是：

```ts
class OnlineSession {
  cache: OnlineCache
  client: OnlineClient | null
  // 该账号的房间、好友、申请、聊天、专注、判词等
}

const sessions = new WeakMap<ServiceContext, OnlineSession>()
```

每个账号一个 `ServiceContext`，因此网页版多账号互不串号；桌面端只有一个上下文，行为与 1.x 一致。

## 五、质量红线

| 守卫 | 范围 | 规则 |
| --- | --- | --- |
| `check-tokens.mjs` | 页面与组件 | 禁止裸色值，必须使用设计令牌 |
| `check-no-network.mjs` | `src/`（除 `src/renderer/src/web/`、`server/web/`） | 禁止 fetch/XHR/外部地址 |
| `check-copy.mjs` | 界面与错误文案 | 禁止压迫性措辞 |

网页版入口与服务端是明确的联网边界，守卫按最小范围豁免；桌面渲染层的零网络要求不变。

## 六、目录职责

| 目录 | 职责 |
| --- | --- |
| `src/shared` | 类型、通道名、校验、规则 |
| `src/main/domain` | 纯业务函数 |
| `src/main/store` | 存储、备份、迁移 |
| `src/main/services` | 业务服务 |
| `src/main/online` | 联机客户端与账号级会话 |
| `src/main/ipc` | 通道映射与 Electron 包装 |
| `src/preload` | 桌面桥接 |
| `src/renderer` | 页面、状态、网页适配 |
| `server/web` | 网页服务 |
| `server/relay` | 联机中继 |
