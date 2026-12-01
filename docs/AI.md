# AI 能力（网页版 · 华为云 MaaS）

「摸鱼功德簿」网页版接入华为云 MaaS 大模型（OpenAI 兼容 `chat/completions`），提供「AI 解读」「AI 周报」「问道」「今日寄语」与「AI 性格系统」，并在未配置或调用失败时优雅回退。

## 一、开通与配置

1. 在华为云控制台开通 MaaS（ModelArts Studio）服务，获取推理服务地址与 API Key。
2. 为 `out/web-server` 设置环境变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `MAAS_BASE_URL` | 空 | 推理服务地址。可填基础地址（如 `https://api.modelarts-maas.com/v2`），程序会请求 `${MAAS_BASE_URL}/chat/completions`；也可直接填完整地址（如 `https://api.modelarts-maas.com/v2/chat/completions`），此时不再重复拼接。 |
| `MAAS_API_KEY` | 空 | API Key（**仅服务端使用，不写入代码、文档与日志，由使用者自行写入服务器环境**） |
| `MAAS_MODEL` | `deepseek-v4.1-flash-1017` | 模型名 |
| `MAAS_TIMEOUT_MS` | `25000` | 请求超时（毫秒），超时中止并回退 |
| `MAAS_MOCK` | 空 | 设为 `1` 时返回固定示例文本，便于无 Key 验收 |

> 请求体沿用 OpenAI 兼容格式：`{ model, messages, temperature: 0.6, max_tokens: 500 }`；鉴权 `Authorization: Bearer <key>`。任何失败（未配置 Key、超时、非 2xx、空结果）都返回回退文本或 `E_AI_UNAVAILABLE`（中文「AI 暂时没有回应，稍后再试」），不阻塞页面。

## 二、AI 性格系统（6 维）

六个性格维度（取值 0–1，总和归一化为 1）：

| 维度 | 名称 |
| --- | --- |
| `empathy` | 温柔 |
| `calm` | 佛系 |
| `tsundere` | 傲娇 |
| `cute` | 可爱 |
| `cool` | 清冷 |
| `humor` | 幽默 |

- 默认口吻 `empathy`（温柔）。
- 用户可切换口吻；切换时在该维度 `+0.3` 后归一化。
- **每日演化（每日最多一次，按时间窗口）**：先对全部维度衰减 `×0.98`，再按规则累加，最后归一化到总和 1，单项限制在 `0.05–0.45`：
  - 近 7 天情绪记录 ≥3 条 → `empathy +0.10`、`calm +0.05`
  - 专注总分钟 ≥60 → `cool +0.08`、`calm +0.05`
  - 记录时段 22:00–02:00 占比高（≥30%）→ `tsundere +0.05`
  - 「休息/摸鱼/娱乐」类标签占比高（≥20%）或完成率 <50% → `humor +0.08`、`cute +0.05`
  - 连续打卡 ≥3 天 → `calm +0.05`
- 持久化在账号文档 `meta.ai = { persona, traits, daily: { date, text, createdAt } }`，不改动 shared `Settings` 契约。

## 三、接口（均需登录）

- `GET /api/ai/persona` → `{ persona, traits }`（六维）。
- `POST /api/ai/persona` `{ persona }` → 设置口吻（校验枚举），返回更新后的 `{ persona, traits }`。
- `POST /api/ai/daily` → 每日寄语：
  - 若当日已有 `meta.ai.daily`，直接返回 `source:'cache'`，不再调用模型；
  - 否则先按规则演化 traits，再构造提示词调用模型并写入缓存，成功 `source:'ai'`；
  - 调用失败回退为规则寄语 `source:'fallback'`（同样写入当日缓存）。
  - **每天最多真实调用 1 次**（缓存命中不调用），不接受 `force` 参数。
- `POST /api/ai/verdict`：当日判词。成功 `source:'ai'`，失败回退规则判词 `source:'fallback'`。
- `POST /api/ai/weekly`：本周解读 + 一条建议；失败回退规则文本。
- `POST /api/ai/ask`：body `{ question }`（1–200 字），仅传汇总数字与情绪标签；失败返回 `E_AI_UNAVAILABLE`。

以上判词 / 周报 / 问道 / 寄语的提示词都会加入当前口吻与性格倾向摘要。

## 四、限流与隐私

- 模型类接口（verdict/weekly/ask/daily）每账号每分钟 **6 次**，超限 `429 E_RATE_LIMITED`；请求体上限 **8KB**。`GET/POST /api/ai/persona` 仅校验登录，不占用模型调用额度。
- 提示词要求：中文、温和、不评判、不制造焦虑、字数受限、纯文本（不使用 Markdown 表格）。
- **隐私边界**：每日演化与提示词只使用汇总信号——事件类型计数、完成率、专注分钟、情绪标签名称与频次、记录时段分布、连续天数；**不包含事项标题、日记标题或正文**。日志仅记录 `{event:'ai_call',kind,source,ms}`，不记录 Key、问题原文或回答全文。

## 五、回退策略

- 未配置 `MAAS_API_KEY`/`MAAS_BASE_URL` 且 `MAAS_MOCK!=1`：判词/周报/寄语返回规则文本（`source:'fallback'`），问道返回 `E_AI_UNAVAILABLE`；UI 显示淡提示，页面不崩。
- 调用超时/失败：同上回退。
- 仅网页版显示 AI 入口（`document.documentElement.dataset.platform === 'web'` 且 `settings.aiEnabled !== false`）；桌面端不显示。
