# AI 能力（网页版 · 华为云 MaaS）

「摸鱼功德簿」网页版接入华为云 MaaS 大模型（OpenAI 兼容 `chat/completions`），提供「AI 解读」「AI 周报」「问道」三种能力，并在未配置或调用失败时优雅回退。

## 一、开通与配置

1. 在华为云控制台开通 MaaS（ModelArts Studio）服务，获取推理服务地址与 API Key。
2. 为 `out/web-server` 设置环境变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `MAAS_BASE_URL` | 空 | 推理服务基础地址；程序会请求 `${MAAS_BASE_URL}/chat/completions`。若你的服务路径不同（非 `/chat/completions`），请把完整前缀配置到 `MAAS_BASE_URL` |
| `MAAS_API_KEY` | 空 | API Key（**仅服务端使用，不写入日志与前端**） |
| `MAAS_MODEL` | `deepseek-chat` | 模型名 |
| `MAAS_TIMEOUT_MS` | `25000` | 请求超时（毫秒），超时中止并回退 |
| `MAAS_MOCK` | 空 | 设为 `1` 时返回固定示例文本，便于无 Key 验收 |

> 请求体：`{ model, messages, temperature: 0.6, max_tokens: 500 }`；鉴权 `Authorization: Bearer <key>`。任何失败（未配置 Key、超时、非 2xx、空结果）都返回 `E_AI_UNAVAILABLE`（中文「AI 暂时没有回应，稍后再试」），不阻塞页面。

## 二、接口（均需登录）

- `POST /api/ai/verdict`：由服务端按该账号当日数据（正念/逍遥增量、课业完成、情绪标签、称号）生成「今日判词」。成功 `{ok:true,data:{text,source:'ai'}}`；失败回退规则判词 `source:'fallback'`。
- `POST /api/ai/weekly`：读取本周汇总生成解读 + 一条下周建议；失败回退规则文本。
- `POST /api/ai/ask`：body `{ question }`（1–200 字），仅传汇总数字与情绪标签，**不传日记正文**；失败返回 `E_AI_UNAVAILABLE`。

## 三、限流与隐私

- 每账号每分钟 **6 次**，超限 `429 E_RATE_LIMITED`；请求体上限 **8KB**。
- 提示词要求：中文、温和、不评判、不制造焦虑、字数受限、纯文本（不使用 Markdown 表格）。
- 隐私：仅向模型发送**汇总数字与情绪标签**，不发送日记/手记正文；日志仅记录 `{event:'ai_call',kind,source,ms}`，不记录 Key、问题原文或回答全文。

## 四、回退策略

- 未配置 `MAAS_API_KEY`/`MAAS_BASE_URL` 且 `MAAS_MOCK!=1`：判词/周报直接返回规则文本（`source:'fallback'`），问道返回 `E_AI_UNAVAILABLE`；UI 显示淡提示，页面不崩。
- 调用超时/失败：同上回退。
- 仅网页版显示 AI 入口（`document.documentElement.dataset.platform === 'web'` 且 `settings.aiEnabled !== false`）；桌面端不显示。
