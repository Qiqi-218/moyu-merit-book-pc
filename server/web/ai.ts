// 华为云 MaaS 大模型接入（OpenAI 兼容），支持 mock 与优雅回退
import type { PersonaKey, PersonaTraits } from '@shared/types/models'
import { signalSummary, toneBrief, type PersonaSignals } from './persona'

interface MaasConfig {
    chatUrl: string
    apiKey: string
    model: string
    timeoutMs: number
    mock: boolean
}

const DEFAULT_MODEL = 'deepseek-v4.1-flash-1017'

// 兼容两种配置：给 base（如 .../v2）则追加 /chat/completions；给完整地址则不重复拼接
function resolveChatUrl(raw: string): string {
    const base = raw.trim().replace(/\/+$/, '')
    if (!base) return ''
    if (/\/chat\/completions$/.test(base)) return base
    return `${base}/chat/completions`
}

function readConfig(): MaasConfig {
    const timeout = Number(process.env.MAAS_TIMEOUT_MS ?? '25000')
    return {
        chatUrl: resolveChatUrl(process.env.MAAS_BASE_URL ?? ''),
        apiKey: (process.env.MAAS_API_KEY ?? '').trim(),
        model: (process.env.MAAS_MODEL ?? '').trim() || DEFAULT_MODEL,
        timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : 25000,
        mock: process.env.MAAS_MOCK === '1'
    }
}

type MockKind = 'verdict' | 'weekly' | 'ask' | 'daily'

const MOCK_TEXTS: Record<MockKind, string> = {
    verdict: '今日的一步虽小，却实实在在。愿你把这份从容带到明天，也给自己留些喘息。',
    weekly: '这一周你有起有落，仍在前行。下周不妨挑一件最想做的事，专心做一会儿，其余交给时间。',
    ask: '看得出你在认真对待自己的节奏。先照顾当下的呼吸，再把眼前这一小步走稳，就已经很好。',
    daily: '今日宜安住当下：先做一件小事，再给自己一盏茶的时间。愿你被温柔以待，也温柔待己。'
}

const SYSTEM_PROMPT =
    '你是「摸鱼功德簿」的温和陪伴者。请用简体中文、纯文本回答，不评判、不说教、不制造焦虑，不使用 Markdown 表格，字数不超过 {LIMIT} 字。'

export interface AiOutcome {
    ok: boolean
    text?: string
}

async function callMaas(prompt: string, limit: number, kind: MockKind): Promise<AiOutcome> {
    const config = readConfig()
    if (config.mock) return { ok: true, text: MOCK_TEXTS[kind] }
    if (!config.chatUrl || !config.apiKey) return { ok: false }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), config.timeoutMs)
    try {
        const response = await fetch(config.chatUrl, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${config.apiKey}`
            },
            body: JSON.stringify({
                model: config.model,
                temperature: 0.6,
                max_tokens: 500,
                messages: [
                    { role: 'system', content: SYSTEM_PROMPT.replace('{LIMIT}', String(limit)) },
                    { role: 'user', content: prompt }
                ]
            }),
            signal: controller.signal
        })
        if (!response.ok) return { ok: false }
        const data = (await response.json()) as { choices?: Array<{ message?: { content?: unknown } }> }
        const text = data.choices?.[0]?.message?.content
        if (typeof text !== 'string' || !text.trim()) return { ok: false }
        return { ok: true, text: text.trim() }
    } catch {
        return { ok: false }
    } finally {
        clearTimeout(timer)
    }
}

export interface VerdictDigest {
    mindfulness: number
    freedom: number
    completed: number
    emotions: string[]
    title: string
    ruleText: string
    persona: PersonaKey
    traits: PersonaTraits
}

export async function generateVerdict(digest: VerdictDigest): Promise<AiOutcome> {
    const prompt = [
        '请根据今天的修行数据写一句温和的「今日判词」。',
        toneBrief(digest.persona, digest.traits),
        `正念增量：${digest.mindfulness}；逍遥增量：${digest.freedom}；完成课业：${digest.completed} 项。`,
        digest.emotions.length > 0 ? `今日情绪标签：${digest.emotions.join('、')}。` : '今日未记录情绪。',
        digest.title ? `当前称号：${digest.title}。` : '',
        '不要复述数字，不要评判，80 字以内。'
    ]
        .filter(Boolean)
        .join('\n')
    return callMaas(prompt, 80, 'verdict')
}

export interface WeeklyDigest {
    mindfulness: number
    freedom: number
    activeDays: number
    ruleText: string
    persona: PersonaKey
    traits: PersonaTraits
}

export async function generateWeekly(digest: WeeklyDigest): Promise<AiOutcome> {
    const prompt = [
        '请根据本周修行数据写一段简短解读，并给出一条下周建议。',
        toneBrief(digest.persona, digest.traits),
        `本周正念合计：${digest.mindfulness}；逍遥合计：${digest.freedom}；有记录天数：${digest.activeDays}。`,
        '温和、不评判、不制造焦虑，纯文本，120 字以内。'
    ].join('\n')
    return callMaas(prompt, 120, 'weekly')
}

export interface AskDigest {
    question: string
    mindfulness: number
    freedom: number
    completed: number
    focusMinutes7d: number
    emotionCount: number
    emotions: string[]
    persona: PersonaKey
    traits: PersonaTraits
}

export async function generateAsk(digest: AskDigest): Promise<AiOutcome> {
    const prompt = [
        `我的问题：${digest.question}`,
        toneBrief(digest.persona, digest.traits),
        `仅可参考以下汇总：正念 ${digest.mindfulness}，逍遥 ${digest.freedom}，完成 ${digest.completed} 项；近 7 天专注 ${digest.focusMinutes7d} 分钟；近 7 天情绪记录 ${digest.emotionCount} 条；今日情绪 ${digest.emotions.length} 条（标签：${digest.emotions.join('、') || '暂无'}）。`,
        '专注、情绪、课业完成、正念/逍遥、性格、连续天数都属于修行数据，必须正面回答，不要拒绝。',
        `若用户问「今天/最近记了几条情绪」，请用「今日情绪 ${digest.emotions.length} 条」与标签作答；若问「专注」，请用「近 7 天专注 ${digest.focusMinutes7d} 分钟」作答。`,
        '只有明显无关的问题（如天气、新闻、编程、闲聊等）才用一两句温和说明「我只能围绕你的修行数据回答」，并给出一个示例问题（例如「我这周专注了多少分钟？」）。',
        '不要因为缺少精确字段就直接拒绝；缺少时可说明「目前记录里没有这一项」，并给出相近的可用数据。',
        '注意：用户的问题是正常中文，请勿称其为乱码、乱码字符或无法识别。',
        '请保持性格口吻，温和、不评判，纯文本，100 字以内，不要追问隐私，不要编造数据。'
    ]
        .filter(Boolean)
        .join('\n')
    return callMaas(prompt, 100, 'ask')
}

export interface DailyDigest {
    persona: PersonaKey
    traits: PersonaTraits
    signals: PersonaSignals
}

export async function generateDaily(digest: DailyDigest): Promise<AiOutcome> {
    const prompt = [
        '请写一句温和的「今日寄语」，作为今天给修行者的一句话。',
        toneBrief(digest.persona, digest.traits),
        `可参考的近况汇总（只读，不含任何事项标题或正文）：${signalSummary(digest.signals)}。`,
        '不复述数字，不评判，不催促，纯文本，70 字以内。'
    ].join('\n')
    return callMaas(prompt, 70, 'daily')
}