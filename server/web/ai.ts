// 华为云 MaaS 大模型接入（OpenAI 兼容），支持 mock 与优雅回退

interface MaasConfig {
    baseUrl: string
    apiKey: string
    model: string
    timeoutMs: number
    mock: boolean
}

function readConfig(): MaasConfig {
    const timeout = Number(process.env.MAAS_TIMEOUT_MS ?? '25000')
    return {
        baseUrl: (process.env.MAAS_BASE_URL ?? '').trim().replace(/\/+$/, ''),
        apiKey: (process.env.MAAS_API_KEY ?? '').trim(),
        model: (process.env.MAAS_MODEL ?? '').trim() || 'deepseek-chat',
        timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : 25000,
        mock: process.env.MAAS_MOCK === '1'
    }
}

const MOCK_TEXTS: Record<string, string> = {
    verdict: '今日的一步虽小，却实实在在。愿你把这份从容带到明天，也给自己留些喘息。',
    weekly: '这一周你有起有落，仍在前行。下周不妨挑一件最想做的事，专心做一会儿，其余交给时间。',
    ask: '看得出你在认真对待自己的节奏。先照顾当下的呼吸，再把眼前这一小步走稳，就已经很好。'
}

const SYSTEM_PROMPT =
    '你是「摸鱼功德簿」的温和陪伴者。请用简体中文、纯文本回答，不评判、不说教、不制造焦虑，不使用 Markdown 表格，字数不超过 {LIMIT} 字。'

export interface AiOutcome {
    ok: boolean
    text?: string
}

async function callMaas(prompt: string, limit: number): Promise<AiOutcome> {
    const config = readConfig()
    if (config.mock) return { ok: true, text: MOCK_TEXTS[prompt.includes('下周') ? 'weekly' : prompt.length > 0 ? 'ask' : 'verdict'] ?? MOCK_TEXTS.ask }
    if (!config.baseUrl || !config.apiKey) return { ok: false }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), config.timeoutMs)
    try {
        const response = await fetch(`${config.baseUrl}/chat/completions`, {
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
}

export async function generateVerdict(digest: VerdictDigest): Promise<AiOutcome> {
    const prompt = [
        '请根据今天的修行数据写一句温和的「今日判词」。',
        `正念增量：${digest.mindfulness}；逍遥增量：${digest.freedom}；完成课业：${digest.completed} 项。`,
        digest.emotions.length > 0 ? `今日情绪标签：${digest.emotions.join('、')}。` : '今日未记录情绪。',
        digest.title ? `当前称号：${digest.title}。` : '',
        '不要复述数字，不要评判，80 字以内。'
    ]
        .filter(Boolean)
        .join('\n')
    return callMaas(prompt, 80)
}

export interface WeeklyDigest {
    mindfulness: number
    freedom: number
    activeDays: number
    ruleText: string
}

export async function generateWeekly(digest: WeeklyDigest): Promise<AiOutcome> {
    const prompt = [
        '请根据本周修行数据写一段简短解读，并给出一条下周建议。',
        `本周正念合计：${digest.mindfulness}；逍遥合计：${digest.freedom}；有记录天数：${digest.activeDays}。`,
        '温和、不评判、不制造焦虑，纯文本，120 字以内。'
    ].join('\n')
    return callMaas(prompt, 120)
}

export interface AskDigest {
    question: string
    mindfulness: number
    freedom: number
    completed: number
    emotions: string[]
}

export async function generateAsk(digest: AskDigest): Promise<AiOutcome> {
    const prompt = [
        `我的问题：${digest.question}`,
        `仅可参考以下汇总：正念 ${digest.mindfulness}，逍遥 ${digest.freedom}，完成 ${digest.completed} 项。`,
        digest.emotions.length > 0 ? `情绪标签：${digest.emotions.join('、')}。` : '',
        '请温和回应，纯文本，100 字以内，不要追问隐私。'
    ]
        .filter(Boolean)
        .join('\n')
    return callMaas(prompt, 100)
}