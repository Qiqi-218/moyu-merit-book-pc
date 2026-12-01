// AI 接口客户端（浏览器版，走同源 /api/ai/*）
export type AiSource = 'ai' | 'fallback' | ''

export interface AiResponse {
    ok: boolean
    data?: { text: string; source?: AiSource }
    error?: { code: string; message: string }
}

export async function postAi(path: string, payload?: unknown): Promise<AiResponse> {
    try {
        const response = await fetch(path, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload ?? {})
        })
        if (response.status === 401) {
            window.dispatchEvent(new CustomEvent('moyu:unauthorized'))
            return { ok: false, error: { code: 'E_UNAUTHORIZED', message: '请先登录' } }
        }
        return (await response.json()) as AiResponse
    } catch {
        return { ok: false, error: { code: 'E_NETWORK', message: '网络连接中断，请稍后重试' } }
    }
}
