// AI 接口客户端（浏览器版，走同源 /api/ai/*）
import type { PersonaKey, PersonaTraits } from '@shared/types/models'

export type AiSource = 'ai' | 'fallback' | 'cache' | ''

export interface AiData {
    text?: string
    source?: AiSource
    persona?: PersonaKey
    traits?: PersonaTraits
    date?: string
}

export interface AiResponse {
    ok: boolean
    data?: AiData
    error?: { code: string; message: string }
}

async function requestAi(method: 'GET' | 'POST', path: string, payload?: unknown): Promise<AiResponse> {
    try {
        const response = await fetch(path, {
            method,
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: method === 'POST' ? JSON.stringify(payload ?? {}) : undefined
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

export function postAi(path: string, payload?: unknown): Promise<AiResponse> {
    return requestAi('POST', path, payload)
}

export function getAi(path: string): Promise<AiResponse> {
    return requestAi('GET', path)
}
