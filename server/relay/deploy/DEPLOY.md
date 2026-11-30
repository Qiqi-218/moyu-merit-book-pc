# 摸鱼功德簿 · 中继服务云上正式上线 Runbook

本文件描述把 `server/relay` 部署到华为云 ECS、经 Caddy 对外提供 wss 的完整步骤，以及备份、回滚和计费提醒。所有占位（域名、IP）请按实际替换。

## 一、前置条件

- 华为云账号已完成实名认证。
- 目标区域有足够的 ECS / EIP / VPC / 安全组配额。
- 已准备好**已完成 ICP 备案的域名**（中国大陆 443 对外服务强制要求），并能在域名服务商处添加解析记录。
- 本机已安装 Terraform（若走 auto-deploy）与 SSH 客户端。

## 二、服务器初始化（Ubuntu 22.04 示例）

1. 创建 ECS 并绑定 EIP，安全组先放行 22（建议限源到你自己的出口 IP）。
2. 登录服务器后安装 Node.js 22（任选其一）。

   使用 NodeSource：

   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt-get install -y nodejs
   ```

   或使用 nvm：

   ```bash
   curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
   source ~/.nvm/nvm.sh
   nvm install 22
   ```

3. 创建系统用户与部署目录：

   ```bash
   sudo useradd -r -s /usr/sbin/nologin relay || true
   sudo mkdir -p /opt/moyu-relay
   sudo chown -R relay:relay /opt/moyu-relay
   ```

## 三、部署代码

1. 在本机把 `server/relay` 拷贝到服务器的 `/opt/moyu-relay`（排除 `node_modules` 与本地数据库）：

   ```bash
   rsync -av --exclude node_modules --exclude data ./server/relay/ relay@<ECS公网IP>:/opt/moyu-relay/
   ```

2. 安装生产依赖：

   ```bash
   cd /opt/moyu-relay
   npm install --omit=dev
   ```

3. 生成并配置环境变量：

   ```bash
   cp .env.example .env
   # 生成密钥并填入 TOKEN_SECRET
   openssl rand -hex 32
   # 编辑 .env：设置 TOKEN_SECRET、TRUST_PROXY=1、DB_PATH=/opt/moyu-relay/data/relay.db
   ```

## 四、systemd 常驻

使用仓库内的 `deploy/relay.service`：

```bash
sudo cp /opt/moyu-relay/deploy/relay.service /etc/systemd/system/relay.service
sudo systemctl daemon-reload
sudo systemctl enable --now relay
sudo systemctl status relay
journalctl -u relay -f
```

服务监听 `127.0.0.1:8080` 由 Caddy 反代；`DB_PATH` 指向的 `data/` 目录需 `relay` 用户可写。

> 注意：`deploy/relay.service` 的 `ExecStart=/usr/bin/node` 对应 apt/NodeSource 安装；若用 nvm 安装，需把 `ExecStart` 改成 `nvm which 22` 的实际绝对路径（或改用 NodeSource），否则 systemd 启动会失败。

## 五、Caddy 反向代理与 TLS

1. 安装 Caddy（官方源示例）：

   ```bash
   sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
   curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
   curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
   sudo apt update && sudo apt install -y caddy
   ```

2. 使用仓库内 `deploy/Caddyfile`，把 `your-domain.example.com` 替换为备案域名，写入 `/etc/caddy/Caddyfile`，然后校验并重载：

   ```bash
   sudo caddy validate --config /etc/caddy/Caddyfile
   sudo systemctl reload caddy
   ```

   Caddy 会自动完成 ACME 证书申请与续期；请确保域名解析到本机 EIP、且安全组放行 443。防火墙只放行 22（建议限源）与 443，8080 仅本地监听，不对外放行。

## 六、验收

在服务器本机（或已能访问该域名的任意机器）执行：

```bash
BASE=wss://<你的备案域名> node scripts/preflight.mjs
```

预期输出（roomCode 与域名随环境变化）：

```text
[PREFLIGHT] 健康检查 https://<你的备案域名>/healthz OK
[PREFLIGHT] WebSocket 连接 wss://<你的备案域名>/ws OK
[PREFLIGHT] hello → welcome OK
[PREFLIGHT] room-create → roster OK，roomCode=ABC123
[PREFLIGHT] room-leave(dissolve) → room-dissolved OK
[PREFLIGHT] 连接已关闭
[PREFLIGHT] ALL PASS
```

若最后一行不是 `ALL PASS`，脚本会打印 `[PREFLIGHT] FAILED <原因>` 并以非 0 退出，请据此排查。

> 注意：preflight 每次会注册一个新设备，默认 `REGISTER_PER_HOUR=5` 限制单 IP 每小时注册次数；若反复验收看到注册限流错误，等待一小时或临时调高该值，验收完成后改回。

## 七、运维

- **SQLite 备份**：热备份用 `sqlite3 /opt/moyu-relay/data/relay.db ".backup '/opt/moyu-relay/data/relay-$(date +%F).db'"`；或停服后直接拷贝 `relay.db` 文件。建议定期备份并异地保存。
- **日志轮转**：服务日志输出到 stdout，由 systemd/journald 收集；可配置 `/etc/systemd/journald.conf` 的 `SystemMaxUse` 控制占用，或改用 logrotate 管理重定向日志文件。
- **升级**：替换 `/opt/moyu-relay` 代码（保留 `data/` 与 `.env`）→ `npm install --omit=dev` → `sudo systemctl restart relay` → 再跑一次 preflight 验收。

## 八、回滚

1. 停服：`sudo systemctl stop relay`。
2. 还原上一版代码目录与数据库文件（覆盖 `/opt/moyu-relay`，恢复 `data/relay.db`）。
3. 重启：`sudo systemctl start relay`，再用 preflight 验收。

## 九、计费提醒

验证完成后，若为临时环境，请按需 destroy 云资源（ECS / EIP / 安全组等）以免持续计费。走 auto-deploy 时按其 `.auto-deploy` 目录内的 Terraform 状态执行 destroy。

## 十、无备案时的替代验证

域名尚未完成 ICP 备案时，可用 SSH 本地端口转发在本地验证服务：

```bash
ssh -L 8080:127.0.0.1:8080 relay@<ECS公网IP>
# 另开一个终端：
BASE=ws://127.0.0.1:8080 node scripts/preflight.mjs
```

期望同样得到 `[PREFLIGHT] ALL PASS`。此方式仅用于验证，正式对外仍需备案域名 + Caddy HTTPS。
