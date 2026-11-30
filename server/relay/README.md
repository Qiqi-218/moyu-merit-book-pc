# 摸鱼功德簿 · 联机中继服务（moyu-relay）

好友联机用的轻量消息中继：单机 Node.js + WebSocket + SQLite，**不计算、不校验任何功德数值**，只做房间汇聚、状态转发与最小分享态存储。与桌面端「默认离线」定位配套，关闭联机时桌面端零网络。

> 当前进度：服务端已可独立运行并通过端到端冒烟；桌面端联机 UI（设置第八组 + 修行房页）为下一阶段接入，接入后才能真正双端联机。

## 一、本地运行

```bash
cd server/relay
npm install
npm start            # 默认端口 8080，数据库 ./data/relay.db
curl http://127.0.0.1:8080/healthz
```

运行测试与端到端冒烟：

```bash
npm test             # 协议与存储单测（node --test）
npm start &          # 另开终端启动服务后：
npm run smoke        # 两客户端 注册→建房→加入→状态互见→看榜→分享→解散 全链路
```

## 二、环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | 8080 | 监听端口（对外由 Caddy/Nginx 反代 443） |
| `HOST` | 0.0.0.0 | 监听地址 |
| `DB_PATH` | ./data/relay.db | SQLite 单文件路径 |
| `TOKEN_SECRET` | dev-secret-change-me | **生产必须修改**，用于签发设备访问凭据 |
| `MAX_ROOMS` / `MAX_MEMBERS` | 100 / 8 | 全服房间数 / 单房人数上限 |
| `MAX_CONN_PER_IP` | 5 | 单 IP 连接上限 |
| `MSG_PER_SEC` | 10 | 单连接消息频率上限 |
| `STATE_MIN_INTERVAL_MS` | 2000 | 状态上报最小间隔 |
| `IDLE_ROOM_MINUTES` | 30 | 房间空闲自动解散时间 |
| `DISCONNECT_GRACE_MS` | 60000 | 断线成员保留期 |
| `TLS_CERT` / `TLS_KEY` | 空 | 直接由 Node 提供 https/wss 时填写证书路径；建议改用 Caddy 自动 HTTPS |

## 三、协议（节选）

统一信封：`{ v, type, ts, seq, payload }`，单条 ≤4KB，`type` 白名单：

`hello / welcome / room-create / room-join / room-leave / room-dissolved / roster / peer-state / board / share-offer / share-card / error / ping / pong`

- `peer-state` 仅接受：`deviceId / name / seal / titleM / titleF / status / deltaM / deltaF`；携带手记、行止、备注等账本字段会被服务端拒收。
- 榜单单据仅来自客户端上报的今日双值增量，服务端原样排序转发，不做计分。

## 四、部署到华为云 ECS（auto-deploy Skill）

前置：华为云账号已实名、目标区域有 ECS/EIP/VPC/安全组配额、已配置 `HW_ACCESS_KEY`/`HW_SECRET_KEY`、本机有 Python 3.10+/Terraform 1.8+/Git/SSH。

在本仓库根目录对智能体输入（按需改应用名/区域/规格）：

```text
使用 auto-deploy skill，把当前项目部署到华为云 ECS。
应用名 moyu-relay，区域 cn-north-4，小规格（2C4G）。
本项目服务端位于 server/relay 目录，启动命令在 server/relay 内执行 npm install 后 node server.mjs，监听端口 8080，健康检查路径 /healthz。
需要环境变量 TOKEN_SECRET（请安全注入，不要写进报告）与 DB_PATH=/opt/moyu-relay/data/relay.db。
部署完成后执行健康检查并输出报告。
```

说明：

- 安全组默认只放行 22（建议限源 /32）与 443；中继服务本身监听 8080，仅本机可达。
- 对外 wss 由 Caddy/Nginx 反代 443 并终止 TLS（见 `deploy/Caddyfile`）；中国大陆 443 对外服务需已完成 ICP 备案的域名。
- 若直接用 Node 提供 TLS，可设置 `TLS_CERT`/`TLS_KEY` 指向证书并把 `PORT` 设为 443（需相应权限）。

清理（避免持续计费）：

```text
使用 auto-deploy skill 清理本次部署创建的华为云资源，按 .auto-deploy 目录中的 Terraform 状态 destroy，确认 ECS/EIP/安全组均已删除。
```

## 五、systemd 常驻（已在 ECS 上）

```bash
sudo useradd -r -s /usr/sbin/nologin relay || true
sudo mkdir -p /opt/moyu-relay && sudo cp -r . /opt/moyu-relay
cd /opt/moyu-relay && npm install --omit=dev
echo 'TOKEN_SECRET=请替换为足够随机的长字符串' | sudo tee /opt/moyu-relay/.env
sudo cp deploy/relay.service /etc/systemd/system/relay.service
sudo systemctl daemon-reload && sudo systemctl enable --now relay
curl http://127.0.0.1:8080/healthz
```

## 六、安全与隐私约束

- wss（TLS）以外不对外暴露；明文 ws 仅限本机调试。
- 本地口令绝不参与联机鉴权；服务端不存手记/行止/事项/快照/判词历史等账本数据。
- 日志只记录事件类型、结果与设备摘要（哈希前 8 位），不记录消息明文。
- 房间解散即清空该房间全部数据；设备连续 90 天不活跃可清理。
