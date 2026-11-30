# 部署与运维

本文描述当前线上拓扑与可复现的部署步骤。目标：单台 ECS 同时运行网页服务与联机中继，HTTPS 由反向代理终结。

## 一、拓扑

```
浏览器 ──HTTP/HTTPS──▶ Caddy（可选，443）
                          │
                          ├─ /api、/、静态资源 ──▶ moyu-web  :3000
                          └─ /ws               ──▶ moyu-relay :8080
```

| 组件 | 端口 | 说明 |
| --- | --- | --- |
| `moyu-web` | 3000 | 账号、107 通道 HTTP、SSE、静态托管；Node 22 |
| `moyu-relay` | 8080 | 联机中继；WebSocket；Node 18 亦可 |

当前参考配置：华为云 cn-north-4，`s6.large.2`（2C4G），Ubuntu 22.04，40GB SSD，EIP 5Mbps 按流量。

## 二、前置条件

- 云账号已完成实名认证，ECS / EIP / VPC / 安全组配额可用。
- 大陆地域对外提供 443 服务需要**已完成 ICP 备案的域名**；没有域名时可先用 `http://<EIP>:3000` 与 `ws://<EIP>:8080` 验证。
- 本机具备 SSH 私钥；生产环境禁止密码登录。

## 三、服务器初始化

```bash
# 系统更新
apt-get update && apt-get upgrade -y

# 运行网页服务的 Node 22（不覆盖系统 Node 18，供中继继续使用）
cd /opt
curl -fL -o node22.tar.xz https://mirrors.huaweicloud.com/nodejs/v22.20.0/node-v22.20.0-linux-x64.tar.xz
tar xf node22.tar.xz && mv node-v22.20.0-linux-x64 node22
/opt/node22/bin/node -v      # v22.20.0
/opt/node22/bin/node -e 'console.log(typeof WebSocket)'   # function
```

创建运行用户：

```bash
id relay >/dev/null 2>&1 || useradd -r -s /usr/sbin/nologin relay
```

## 四、部署联机中继

目录：`/opt/auto-deploy/moyu-relay/current`

```bash
# 将 server/relay 的 server.mjs、package.json、lib/ 上传到 current
cd /opt/auto-deploy/moyu-relay/current
npm install --omit=dev
```

环境变量（写入 systemd 或 `/etc/auto-deploy/moyu-relay.env`）：

| 变量 | 建议值 | 说明 |
| --- | --- | --- |
| `PORT` | `8080` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `DB_PATH` | `./data/relay.db` | SQLite 路径；Node 18 自动回退 JSON |
| `TOKEN_SECRET` | 32 字节随机值 | 生产必须修改，空值/默认值会拒绝启动 |
| `TRUST_PROXY` | `1` | 仅在 Caddy/Nginx 反代后开启 |

systemd 示例见 `server/relay/deploy/relay.service`。启停与日志：

```bash
systemctl enable --now moyu-relay
systemctl restart moyu-relay
journalctl -u moyu-relay -f
```

## 五、部署网页服务

目录：`/opt/moyu-web`

```text
/opt/moyu-web
├─ out/web-server/index.mjs
├─ web-dist/
├─ resources/rules/default-rules.json
└─ data/                     # 账号与每账号账本
```

上传后在服务器执行：

```bash
cd /opt/moyu-web
/opt/node22/bin/node -v
```

环境变量文件 `/opt/moyu-web/web.env`（权限 600，root 所有）：

```dotenv
WEB_PORT=3000
WEB_HOST=0.0.0.0
WEB_DATA_DIR=/opt/moyu-web/data
WEB_RULES_PATH=/opt/moyu-web/resources/rules/default-rules.json
WEB_APP_VERSION=2.0.0
WEB_INVITE_CODES=CHANGE_ME
WEB_DEFAULT_RELAY_URL=ws://<公网IP>:8080
NODE_ENV=production
```

> `WEB_INVITE_CODES` 可用逗号分隔多个码；留空时服务首次启动会生成一个 8 位码并写入 `data/invites.json`，仅在日志打印一次。
> `WEB_DEFAULT_RELAY_URL` 会在账号未设置中继地址时自动填入，网页用户无需手填。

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

启用：

```bash
chown -R relay:relay /opt/moyu-web/out /opt/moyu-web/web-dist /opt/moyu-web/resources
chown -R relay:relay /opt/moyu-web/data
systemctl daemon-reload
systemctl enable --now moyu-web
systemctl is-active moyu-web
curl -s http://127.0.0.1:3000/healthz
```

## 六、安全组与防火墙

| 端口 | 来源 | 用途 |
| --- | --- | --- |
| 22 | 运维出口 IP（建议 /32） | SSH，仅密钥 |
| 3000 | `0.0.0.0/0` | 网页服务（有 HTTPS 后只允许反代本机） |
| 8080 | `0.0.0.0/0` | 联机中继（有 HTTPS 后只允许反代本机） |
| 443 | `0.0.0.0/0` | Caddy（备案域名） |

SSH 加固：

```bash
printf "PasswordAuthentication no\nPermitRootLogin prohibit-password\n" \
  > /etc/ssh/sshd_config.d/99-relay-hardening.conf
sshd -t && systemctl reload ssh
```

## 七、HTTPS（备案域名）

安装 Caddy 后使用 `server/relay/deploy/Caddyfile`，把域名占位替换为备案域名：

```caddyfile
example.com {
    encode gzip
    header {
        -Server
        X-Content-Type-Options nosniff
        Referrer-Policy no-referrer
    }
    reverse_proxy 127.0.0.1:3000
}

relay.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

```bash
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy
```

随后把网页 `WEB_DEFAULT_RELAY_URL` 改为 `wss://relay.example.com/ws`，浏览器端无需改代码。

## 八、验收

```bash
# 中继：健康、握手、建房、解散
cd /opt/moyu-web   # 或任意含 preflight.mjs 的目录
BASE=ws://127.0.0.1:8080 node scripts/preflight.mjs

# 网页
curl -s http://127.0.0.1:3000/healthz
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/
```

双账号验收：注册 A、B → 各自连接 → A 建房 → B 用 A 的修行号申请 → A 接受 → A 邀请 → B 入房，双方成员数应为 2。

## 九、备份与升级

- 数据：`/opt/moyu-web/data`（账号、每账号账本、邀请码）与中继的 `data/relay.db`。
- 备份：停服后打包，或 SQLite 使用 `.backup`；保留最近 7 天。
- 升级：上传新的 `out/web-server`、`web-dist`、`resources`，`systemctl restart moyu-web`；中继同理。
- 回滚：保留上一版目录与数据副本，恢复后重启对应服务。

## 十、费用与销毁

- ECS 按小时、EIP 按流量计费；验证完成后如不再使用，立即销毁。
- 使用 Terraform 管理时：`python destroy.py --workdir <terraform 目录> --auto-approve`，确认 `terraform state list` 为空。
- 也可只停服务保留机器：`systemctl disable --now moyu-web moyu-relay`。
