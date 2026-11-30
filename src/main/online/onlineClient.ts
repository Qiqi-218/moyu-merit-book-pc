import type { OnlineConnectionState } from '@shared/types/online'

interface SocketLike {
    readyState: number
    send(data: string): void
    close(): void
    addEventListener(type: string, listener: (event: { data?: unknown }) => void): void
}

type SocketCtor = new (url: string) => SocketLike

function builtinWebSocket(): SocketCtor | null {
    const record = globalThis as unknown as { WebSocket?: SocketCtor }
    return record.WebSocket ?? null
}

function normalizeUrl(input: string): string {
    let url = (input ?? '').trim()
    if (!url) return ''
    if (url.startsWith('http:')) url = `ws:${url.slice(5)}`
    else if (url.startsWith('https:')) url = `wss:${url.slice(6)}`
    else if (!url.startsWith('ws:') && !url.startsWith('wss:')) url = `ws://${url}`
    url = url.replace(/\/+$/, '')
    if (!url.endsWith('/ws')) url = `${url}/ws`
    return url
}

export interface OnlineClientHooks {
    onState: (state: OnlineConnectionState, detail?: string) => void
    onMessage: (type: string, payload: Record<string, unknown>) => void
}

export class OnlineClient {
    private socket: SocketLike | null = null
    private url = ''
    private manual = false
    private retry = 0
    private seq = 0
    private reconnectTimer: ReturnType<typeof setTimeout> | null = null
    private heartbeatTimer: ReturnType<typeof setInterval> | null = null
    private lastSeen = 0

    constructor(private hooks: OnlineClientHooks) { }

    connect(serverUrl: string): void {
        this.url = normalizeUrl(serverUrl)
        this.manual = false
        this.retry = 0
        this.open()
    }

    isOpen(): boolean {
        return this.socket?.readyState === 1
    }

    private open(): void {
        this.clearReconnect()
        if (!this.url) {
            this.hooks.onState('offline', '服务器地址为空')
            return
        }
        const Ctor = builtinWebSocket()
        if (!Ctor) {
            this.hooks.onState('offline', '当前运行时不支持 WebSocket')
            return
        }
        this.hooks.onState(this.retry === 0 ? 'connecting' : 'reconnecting')
        try {
            const socket = new Ctor(this.url)
            this.socket = socket
            socket.addEventListener('open', () => {
                this.retry = 0
                this.lastSeen = Date.now()
                this.hooks.onState('connected')
                this.startHeartbeat()
            })
            socket.addEventListener('message', (event) => {
                this.lastSeen = Date.now()
                this.handleRaw(String(event.data ?? ''))
            })
            socket.addEventListener('close', () => {
                this.stopHeartbeat()
                if (this.manual) {
                    this.hooks.onState('offline')
                    return
                }
                this.scheduleReconnect()
            })
            socket.addEventListener('error', () => {
                /* close 事件统一处理重连 */
            })
        } catch (error) {
            this.hooks.onState('offline', error instanceof Error ? error.message : '连接失败')
        }
    }

    private handleRaw(raw: string): void {
        try {
            const msg = JSON.parse(raw) as { type?: string; payload?: Record<string, unknown> }
            if (msg.type === 'pong') return
            if (typeof msg.type === 'string') this.hooks.onMessage(msg.type, msg.payload ?? {})
        } catch {
            /* 忽略非法报文 */
        }
    }

    private startHeartbeat(): void {
        this.stopHeartbeat()
        this.heartbeatTimer = setInterval(() => {
            if (Date.now() - this.lastSeen > 60000) {
                this.socket?.close()
                return
            }
            this.send('ping', {})
        }, 25000)
    }

    private stopHeartbeat(): void {
        if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer)
            this.heartbeatTimer = null
        }
    }

    private scheduleReconnect(): void {
        this.clearReconnect()
        this.retry += 1
        const delay = Math.min(30000, 1000 * 2 ** Math.min(this.retry, 5))
        this.hooks.onState('reconnecting')
        this.reconnectTimer = setTimeout(() => this.open(), delay)
    }

    private clearReconnect(): void {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer)
            this.reconnectTimer = null
        }
    }

    send(type: string, payload: Record<string, unknown>): void {
        if (!this.isOpen()) return
        this.seq += 1
        this.socket?.send(JSON.stringify({ v: 1, type, ts: Date.now(), seq: this.seq, payload }))
    }

    disconnect(): void {
        this.manual = true
        this.clearReconnect()
        this.stopHeartbeat()
        try {
            this.socket?.close()
        } catch {
            /* 忽略关闭异常 */
        }
        this.socket = null
        this.hooks.onState('offline')
    }
}