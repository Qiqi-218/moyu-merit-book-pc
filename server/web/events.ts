import type { ServerResponse } from 'node:http'

export class EventHub {
    private readonly connections = new Map<string, Set<ServerResponse>>()
    private readonly timers = new Map<ServerResponse, NodeJS.Timeout>()

    subscribe(uid: string, res: ServerResponse): void {
        let set = this.connections.get(uid)
        if (!set) {
            set = new Set()
            this.connections.set(uid, set)
        }
        set.add(res)
        const timer = setInterval(() => {
            try {
                res.write(': ping\n\n')
            } catch {
                /* 连接已断开，交由 close 事件清理 */
            }
        }, 15_000)
        if (typeof timer.unref === 'function') timer.unref()
        this.timers.set(res, timer)
        const cleanup = (): void => this.unsubscribe(uid, res)
        res.on('close', cleanup)
        res.on('error', cleanup)
    }

    private unsubscribe(uid: string, res: ServerResponse): void {
        const timer = this.timers.get(res)
        if (timer) {
            clearInterval(timer)
            this.timers.delete(res)
        }
        const set = this.connections.get(uid)
        if (!set) return
        set.delete(res)
        if (set.size === 0) this.connections.delete(uid)
    }

    emit(uid: string, channel: string, payload: unknown): void {
        const set = this.connections.get(uid)
        if (!set || set.size === 0) return
        let data: string
        try {
            data = JSON.stringify(payload ?? null)
        } catch {
            data = 'null'
        }
        const frame = `event: ${channel}\ndata: ${data}\n\n`
        for (const res of [...set]) {
            try {
                res.write(frame)
            } catch {
                this.unsubscribe(uid, res)
            }
        }
    }

    connectionCount(uid: string): number {
        return this.connections.get(uid)?.size ?? 0
    }

    closeAll(): void {
        for (const res of this.timers.keys()) {
            const timer = this.timers.get(res)
            if (timer) clearInterval(timer)
            try {
                res.end()
            } catch {
                /* 忽略关闭异常 */
            }
        }
        this.timers.clear()
        this.connections.clear()
    }
}