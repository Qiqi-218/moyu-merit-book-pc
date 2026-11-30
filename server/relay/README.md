# 联机中继（server/relay）

一个单机 WebSocket 中继：负责房间汇聚、状态转发、好友关系与社交互动。**不接收账本明细，不参与计分。**

## 一、本地运行

```bash
cd server/relay
npm install
npm start                 # 默认 ws://127.0.0.1:8080
npm test                  # 协议与存储测试
```

健康检查：`GET /healthz` → `{"status":"ok","rooms":0,"connections":0,"uptimeSec":0,"db":"ok"}`

## 二、环境变量

完整模板见 [`.env.example`](.env.example)。

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` / `HOST` | `8080` / `0.0.0.0` | 监听 |
| `WS_PATH` | `/ws` | WebSocket 路径 |
| `DB_PATH` | `./data/relay.db` | SQLite；Node 18 自动回退 JSON |
| `TOKEN_SECRET` | 开发默认值 | 生产必须修改；空值或默认值拒绝启动 |
| `TRUST_PROXY` | `0` | 反代后置 `1`，才信任 `X-Forwarded-For` |
| `MAX_ROOMS` / `MAX_MEMBERS` | `100` / `8` | 房间与成员上限 |
| `MAX_CONN_PER_IP` | `5` | 单 IP 连接上限 |
| `MSG_PER_SEC` | `10` | 单连接消息速率 |
| `CREATE_PER_HOUR` / `REGISTER_PER_HOUR` | `3` / `5` | 建房与设备注册限流 |
| `MAX_MESSAGE_BYTES` | `4096` | 单条消息上限 |
| `IDLE_ROOM_MINUTES` | `30` | 空房回收 |
| `DISCONNECT_GRACE_MS` | `60000` | 断线宽限 |

## 三、身份与好友

- **修行号**：6 位，字符集 `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`（去除 0/O/1/I），统一大写。
- **好友申请**：按修行号发起，目标在线时实时收到事件；离线则上线后拉取列表。
- **好友关系**：写入存储，服务重启不丢。
- **在线状态**：`friend-list` 每项带 `online`。

| 方向 | 消息 | 载荷 |
| --- | --- | --- |
| 客户端 → | `friend-request`（旧名 `friend-add`） | `{ friendCode }` |
| 客户端 → | `friend-request-list` | `{}` |
| 客户端 → | `friend-request-accept` / `friend-request-reject` | `{ fromDeviceId }` |
| 服务端 → | `friend-request` | `{ fromDeviceId, fromName, fromSeal, fromFriendCode, fromTitleM, fromTitleF }` |
| 服务端 → | `friend-request-list` | `{ requests: [...] }` |
| 服务端 → | `friend-list` | `{ friends: [{ deviceId, name, seal, titleM, titleF, friendCode, online, status }] }` |

错误码：`ALREADY_FRIEND`、`FRIEND_NOT_FOUND`、`FRIEND_SELF`、`FRIEND_CODE_INVALID`、`FRIEND_OFFLINE`、`NOT_FRIEND`。

## 四、房间与邀请

- 建房：`room-create` → `roster`（含房间码）。
- 加入：`room-join { roomCode }`。
- 邀请：`friend-invite { toDeviceId }`，仅限好友且在线；对方收到 `friend-invite { fromDeviceId, fromName, fromFriendCode, roomCode }`，接受即调用 `room-join`。
- 房间码加入保留，作为好友邀请之外的备用方式。
- 房主操作：`room-announce`、`room-kick`、`room-transfer-host`、`room-dissolve`。

## 五、房内互动

- 聊天与表情：`chat`，服务端广播 `chat`。
- 组队专注：`focus-start` / `focus-stop`，广播 `focus-state`、`team-progress`。
- 同修打气：`cheer`，广播 `cheer`、`cheer-board`。
- 判词墙：`verdict-like`、`verdict-consensus`，广播 `verdict-board`、`verdict-consensus`。
- 房间周报：`room-report-request` → `room-report`。

所有进站字段经过白名单与长度校验；分享卡只包含昵称、印章、称号与双值，不含明细。

## 六、存储

`lib/store.mjs` 提供两套一致实现：

- `SqliteRelayStore`（Node 22+ 的 `node:sqlite`）
- `JsonRelayStore`（Node 18 或 `RELAY_FORCE_JSON=1`）

表/集合：设备、房间、成员、状态、分享卡、好友关系、好友申请。

## 七、部署

systemd、Caddy、HTTPS、验收与销毁见 [部署文档](../../docs/DEPLOYMENT.md)；生产加固见 `deploy/DEPLOY.md`。

## 八、与 1.x 的差异

- 好友码升级为 6 位修行号；旧客户端发送非 6 位码会被拒绝（`FRIEND_CODE_INVALID`）。
- `friend-add` 保留为发起申请的别名。
- 好友关系与申请改为持久化；此前仅存内存。
