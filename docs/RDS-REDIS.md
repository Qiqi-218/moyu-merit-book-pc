# 华为云 RDS for MySQL 与 DCS Redis 接入

「摸鱼功德簿」网页版（`server/web`）支持把账号、邀请码、会话与限流从本地 JSON/内存迁移到华为云 **RDS for MySQL** 与 **DCS for Redis**。默认不配置任何连接串时，行为与原来完全一致（JSON + 内存）；一旦配置即自动切换，配置错误会打印中文日志并**回退**，服务不会启动失败。

## 一、开通步骤（控制台）

### 1. RDS for MySQL

1. 登录华为云控制台 →「云数据库 RDS」→ 购买实例。
2. 引擎选 **MySQL 8.0**，规格可选**基础版 / 通用型入门规格**（如 2 vCPU / 4GB，满足账号量级即可）。
3. **网络**：与部署 ECS **同一 VPC、同一子网**，购买时绑定内网地址。
4. 创建后设置 root 或业务账号密码，创建数据库（如 `moyu`）。
5. **安全组**：入方向仅放行 **部署 ECS 的内网 IP** 到 `3306`，不要对公网开放。

### 2. DCS for Redis

1. 控制台 →「分布式缓存服务 DCS」→ 购买 **Redis 5.0/6.0** 实例，规格选**基础版**即可（会话与限流为轻量 key）。
2. **网络**：与 ECS **同一 VPC / 子网**，使用内网访问地址。
3. 设置访问密码（可选，建议设置）。
4. **安全组**：入方向仅放行 ECS 内网 IP 到 `6379`。

> 两台实例均建议放在**私网**、仅允许同 VPC 的 ECS 访问；不要绑定公网 IP，不要把密码写入代码或日志。

## 二、环境变量模板

部署环境将变量写入 `/opt/moyu-web/web.env`（权限 `600`，仅运行用户可读）：

```bash
# --- RDS for MySQL（不配置则使用本地 users.json / invites.json）---
RDS_HOST=192.168.0.10
RDS_PORT=3306
RDS_USER=moyu
RDS_PASSWORD=请填写你的RDS密码
RDS_DATABASE=moyu

# --- DCS for Redis（不配置则使用内存 Map）---
REDIS_HOST=192.168.0.11
REDIS_PORT=6379
REDIS_PASSWORD=请填写你的Redis密码
REDIS_DB=0

# --- 既有的网页版变量 ---
WEB_PORT=3000
WEB_HOST=0.0.0.0
WEB_INVITE_CODES=MYCODE2026
WEB_DATA_DIR=./data/web
```

启动时可用 `set -a; . /opt/moyu-web/web.env; set +a` 注入环境。**任一项（RDS 或 Redis）不配置，则对应后端回退本地实现。**

## 三、表结构

服务启动在 RDS 连接成功后会自动 `CREATE TABLE IF NOT EXISTS`：

```sql
CREATE TABLE IF NOT EXISTS moyu_users (
  uid         varchar(64)  NOT NULL PRIMARY KEY,
  username    varchar(64)  NOT NULL UNIQUE,
  salt        varchar(64)  NOT NULL,
  hash        varchar(128) NOT NULL,
  friend_code varchar(16)  NOT NULL UNIQUE,
  created_at  varchar(40)  NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS moyu_invites (
  code       varchar(32) NOT NULL PRIMARY KEY,
  created_at varchar(40) NOT NULL,
  used_by    json        NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

Redis 键位：

| 用途 | Key | 说明 |
| --- | --- | --- |
| 会话 | `moyu:sess:<token>` | 值=uid，TTL 7 天 |
| 限流 | `moyu:rl:<scope>:<id>:<windowStart>` | `INCR` + 首次 `EXPIRE`，固定窗口 |

## 四、迁移命令

把现有 `WEB_DATA_DIR` 下的 `users.json`、`invites.json` 迁移到 RDS：

```bash
# 先看将写入的条数（不连库、不写）
RDS_HOST=... RDS_USER=... RDS_PASSWORD=... RDS_DATABASE=moyu WEB_DATA_DIR=./data/web \
  node server/web/scripts/migrate-to-rds.mjs --dry-run

# 正式迁移
RDS_HOST=... RDS_USER=... RDS_PASSWORD=... RDS_DATABASE=moyu WEB_DATA_DIR=./data/web \
  node server/web/scripts/migrate-to-rds.mjs
```

规则：用户按 `uid` upsert，**已存在仅更新 `friend_code`，不覆盖密码**；邀请码按 `code` upsert（`used_by`、`created_at` 覆盖）。脚本输出中文统计，不打印密码。

## 五、回滚

**去掉 RDS_* / REDIS_* 环境变量并重启**即可回退：账号/邀请码回到 `WEB_DATA_DIR` 的 `users.json`/`invites.json`，会话与限流回到内存。切换期间内存会话不跨重启，用户需重新登录（会话过期属正常）。数据不会丢失，RDS 中的历史仅保留不被读取。

## 六、验证清单

1. 启动日志出现 `backend_rds_ok` / `backend_redis_ok`（失败则 `*_fallback` 中文告警）。
2. `GET /healthz` 返回，例如：

   ```json
   {"status":"ok","users":3,"backends":{"users":"rds","invites":"rds","sessions":"redis","rate":"redis"},"db":"ok"}
   ```

   全部回退时为 `json/json/memory/memory`，`db` 在**配置了但连接失败**时为 `degraded`。
3. **邀请码注册**：用 `WEB_INVITE_CODES` 中邀请码注册成功，`used_by` 增加。
4. **登录 / 会话**：登录后 Cookie 会话有效；重启后（Redis）会话仍有效，去掉 Redis 后需重新登录。
5. **限流**：连续登录/注册超过每分钟 10 次返回 `429`；AI 接口每分钟 6 次；Redis 分支使用键 `moyu:rl:*`。

## 七、依赖与部署

- 服务端**仅在启用 RDS/Redis 时**才需要 `mysql2`、`ioredis`。未配置 `RDS_HOST` / `REDIS_HOST` 时，`server/web/persistence.ts` 通过**动态 `import()` 按需加载**，不会加载这两个模块，**缺少它们也能正常启动**（运行在 JSON/内存）。
- 动态加载或连接失败会打印中文日志（`backend_rds_fallback` / `backend_redis_fallback`）并回退，不会阻断启动。
- 构建：`npm run build:web`。`scripts/build-web-server.mjs` 因 mysql2 在 esbuild 内联时会触发 `Dynamic require of "buffer" is not supported`，**将二者设为 external**（`platform:'node'`），运行时从 `node_modules` 解析。构建时若根 `node_modules` 存在这两个包，脚本会**尽力把二者及其运行时依赖复制到 `out/web-server/node_modules`**（可选，便于直接分发 out 目录）；不存在则跳过，不影响无配置启动。

启用 RDS/Redis 后，部署目录需安装这两个包（二选一）：

1. **安装生产依赖**（需 `package.json`）：

   ```bash
   cd /opt/moyu-web
   npm install --omit=dev      # 或 npm ci --omit=dev
   node out/web-server/index.mjs
   ```

2. **随构建复制**：`npm run build:web` 会把 `mysql2`、`ioredis` 及其依赖复制到 `out/web-server/node_modules`，将该 `out` 目录整体分发即可（请确认复制完整；正式环境仍推荐方式 1）。

> 未配置 RDS/Redis 时**无需安装**这两个包，服务照常运行，也不会建立任何外部连接。

- 优雅退出（SIGTERM/SIGINT）会关闭连接池与 Redis 连接。
