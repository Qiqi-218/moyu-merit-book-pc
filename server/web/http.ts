import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { INVOKE_CHANNELS } from '@shared/ipc'
import type { InvokeChannel } from '@shared/ipc'
import { guardPayload } from '../../src/main/ipc/guard'
import { createChannelHandlers, LOCK_WHITELIST } from '../../src/main/ipc/channelHandlers'
import type { ChannelHandler, ChannelPlatformOps } from '../../src/main/ipc/channelHandlers'
import type { ServiceContext } from '../../src/main/services/context'
import type { AuthService, AuthUser } from './auth'
import type { EventHub } from './events'
import type { RuntimeManager } from './runtime'
import { generateVerdict, generateWeekly, generateAsk, generateDaily } from './ai'
import { applyDailyTraits, buildSignals, bumpTraits, defaultAiMeta, isPersonaKey, ruleDaily } from './persona'
import type { AiPersonaMeta, PersonaTraits } from '@shared/types/models'

const MAX_BODY_BYTES = 1024 * 1024
const COOKIE_NAME = 'moyu_sid'
const COOKIE_MAX_AGE = 7 * 24 * 60 * 60

const CONTENT_TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.webp': 'image/webp',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.map': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8'
}

export interface ServerDeps {
    auth: AuthService
    runtime: RuntimeManager
    events: EventHub
    platform: ChannelPlatformOps
    webDistDir: string
    startedAt: number
}

class HttpError extends Error {
    constructor(readonly status: number, readonly code: string, message: string) {
        super(message)
    }
}

class IpRateLimiter {
    private readonly buckets = new Map<string, { count: number; resetAt: number }>()

    constructor(private readonly limit: number, private readonly windowMs: number) { }

    hit(key: string): boolean {
        const now = Date.now()
        let bucket = this.buckets.get(key)
        if (!bucket || bucket.resetAt <= now) {
            bucket = { count: 0, resetAt: now + this.windowMs }
            this.buckets.set(key, bucket)
        }
        bucket.count += 1
        return bucket.count <= this.limit
    }
}

function setBaseHeaders(res: ServerResponse): void {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
    if (res.writableEnded) return
    setBaseHeaders(res)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.statusCode = status
    res.end(JSON.stringify(body))
}

function failBody(code: string, message: string): { ok: false; error: { code: string; message: string } } {
    return { ok: false, error: { code, message } }
}

function statusFor(code: string): number {
    switch (code) {
        case 'E_VALIDATION':
            return 400
        case 'E_CONFLICT':
            return 409
        case 'E_FORBIDDEN':
            return 403
        case 'E_UNAUTHORIZED':
            return 401
        case 'E_RATE_LIMITED':
            return 429
        default:
            return 400
    }
}

function clientIp(req: IncomingMessage): string {
    const forwarded = req.headers['x-forwarded-for']
    const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded
    if (raw) {
        const first = raw.split(',')[0]?.trim()
        if (first) return first
    }
    return req.socket.remoteAddress ?? 'unknown'
}

function readCookie(header: string | undefined, name: string): string | null {
    if (!header) return null
    for (const part of header.split(';')) {
        const index = part.indexOf('=')
        if (index === -1) continue
        if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim())
    }
    return null
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
        const buffer = chunk as Buffer
        size += buffer.length
        if (size > MAX_BODY_BYTES) throw new HttpError(413, 'E_VALIDATION', '请求体过大')
        chunks.push(buffer)
    }
    const text = Buffer.concat(chunks).toString('utf8')
    if (!text.trim()) return {}
    let parsed: unknown
    try {
        parsed = JSON.parse(text)
    } catch {
        throw new HttpError(400, 'E_VALIDATION', '请求体不是合法 JSON')
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    return parsed as Record<string, unknown>
}

function safeJoin(root: string, requestPath: string): string | null {
    const decoded = requestPath.replace(/^\/+/, '')
    const rootResolved = resolve(root)
    const target = resolve(rootResolved, decoded)
    if (target !== rootResolved && !target.startsWith(rootResolved + sep)) return null
    return target
}

export function createHttpServer(deps: ServerDeps): Server {
    const rateLimiter = new IpRateLimiter(10, 60_000)
    const aiBuckets = new Map<string, { count: number; resetAt: number }>()

    function aiAllowed(uid: string): boolean {
        const now = Date.now()
        let bucket = aiBuckets.get(uid)
        if (!bucket || bucket.resetAt <= now) {
            bucket = { count: 0, resetAt: now + 60_000 }
            aiBuckets.set(uid, bucket)
        }
        bucket.count += 1
        return bucket.count <= 6
    }
    const handlersCache = new Map<string, Record<InvokeChannel, ChannelHandler>>()

    function handlersFor(uid: string, ctx: ServiceContext): Record<InvokeChannel, ChannelHandler> {
        let handlers = handlersCache.get(uid)
        if (!handlers) {
            handlers = createChannelHandlers({ ctx, platform: deps.platform })
            handlersCache.set(uid, handlers)
        }
        return handlers
    }

    function currentUser(req: IncomingMessage): AuthUser | null {
        return deps.auth.sessionOf(readCookie(req.headers.cookie, COOKIE_NAME))
    }

    async function handleRegister(req: IncomingMessage, res: ServerResponse): Promise<void> {
        if (!rateLimiter.hit(clientIp(req))) {
            sendJson(res, 429, failBody('E_RATE_LIMITED', '请求过于频繁，请稍后再试'))
            return
        }
        const body = await readJsonBody(req)
        const outcome = await deps.auth.register(String(body.inviteCode ?? ''), String(body.username ?? ''), String(body.password ?? ''))
        if (!outcome.ok) {
            sendJson(res, statusFor(outcome.code), failBody(outcome.code, outcome.message))
            return
        }
        const session = deps.auth.issueSession(outcome.user.uid)
        res.setHeader('Set-Cookie', `${COOKIE_NAME}=${session.token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${COOKIE_MAX_AGE}`)
        sendJson(res, 200, { ok: true, data: { user: outcome.user } })
    }

    async function handleLogin(req: IncomingMessage, res: ServerResponse): Promise<void> {
        if (!rateLimiter.hit(clientIp(req))) {
            sendJson(res, 429, failBody('E_RATE_LIMITED', '请求过于频繁，请稍后再试'))
            return
        }
        const body = await readJsonBody(req)
        const outcome = await deps.auth.login(String(body.username ?? ''), String(body.password ?? ''))
        if (!outcome.ok) {
            sendJson(res, statusFor(outcome.code), failBody(outcome.code, outcome.message))
            return
        }
        res.setHeader('Set-Cookie', `${COOKIE_NAME}=${outcome.token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${COOKIE_MAX_AGE}`)
        sendJson(res, 200, { ok: true, data: { user: outcome.user } })
    }

    async function handleLogout(req: IncomingMessage, res: ServerResponse): Promise<void> {
        deps.auth.logout(readCookie(req.headers.cookie, COOKIE_NAME))
        res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`)
        sendJson(res, 200, { ok: true, data: {} })
    }

    async function handleMe(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = currentUser(req)
        if (!user) {
            sendJson(res, 401, failBody('E_UNAUTHORIZED', '请先登录'))
            return
        }
        sendJson(res, 200, { ok: true, data: { user } })
    }

    async function handleInvoke(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = currentUser(req)
        if (!user) {
            sendJson(res, 401, failBody('E_UNAUTHORIZED', '请先登录'))
            return
        }
        const body = await readJsonBody(req)
        const channel = body.channel
        if (typeof channel !== 'string' || !INVOKE_CHANNELS.includes(channel as InvokeChannel)) {
            sendJson(res, 400, failBody('E_UNKNOWN_CHANNEL', '未知的调用通道'))
            return
        }
        const runtime = await deps.runtime.getRuntime(user.uid)
        if (!LOCK_WHITELIST.has(channel) && runtime.ctx.lockRequired() && !runtime.ctx.unlocked) {
            sendJson(res, 200, failBody('E_LOCK_REQUIRED', '需要先解锁'))
            return
        }
        const guardError = guardPayload(channel as InvokeChannel, body.payload)
        if (guardError) {
            sendJson(res, 200, failBody('E_VALIDATION', guardError))
            return
        }
        const handlers = handlersFor(user.uid, runtime.ctx)
        const result = await handlers[channel as InvokeChannel](body.payload)
        sendJson(res, 200, result)
    }

    async function handleEvents(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const user = currentUser(req)
        if (!user) {
            sendJson(res, 401, failBody('E_UNAUTHORIZED', '请先登录'))
            return
        }
        res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-store',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer'
        })
        res.write(': connected\n\n')
        deps.events.subscribe(user.uid, res)
    }

    function sendFile(req: IncomingMessage, res: ServerResponse, filePath: string): void {
        setBaseHeaders(res)
        try {
            const stat = statSync(filePath)
            res.statusCode = 200
            res.setHeader('Content-Type', CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream')
            res.setHeader('Content-Length', String(stat.size))
            res.setHeader('Cache-Control', 'no-store')
            if (req.method === 'HEAD') {
                res.end()
                return
            }
            const stream = createReadStream(filePath)
            stream.on('error', () => {
                try {
                    res.destroy()
                } catch {
                    /* 忽略 */
                }
            })
            stream.pipe(res)
        } catch {
            sendJson(res, 500, failBody('E_INTERNAL', '读取资源失败'))
        }
    }

    function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string): void {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            sendJson(res, 405, failBody('E_FORBIDDEN', '不支持的请求方法'))
            return
        }
        if (!existsSync(deps.webDistDir)) {
            setBaseHeaders(res)
            res.statusCode = 503
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            res.end('<!doctype html><meta charset="utf-8"><p>网页资源未构建，请先执行 npm run build:web</p>')
            return
        }
        let relative = '/index.html'
        try {
            relative = decodeURIComponent(pathname) || '/index.html'
        } catch {
            relative = '/index.html'
        }
        if (relative === '/') relative = '/index.html'
        const target = safeJoin(deps.webDistDir, relative)
        if (target && existsSync(target) && statSync(target).isFile()) {
            sendFile(req, res, target)
            return
        }
        const index = [join(deps.webDistDir, 'index.html'), join(deps.webDistDir, 'index.web.html')].find((candidate) => existsSync(candidate))
        if (index) {
            sendFile(req, res, index)
            return
        }
        sendJson(res, 404, failBody('E_NOT_FOUND', '未找到资源'))
    }


    async function aiPrep(req: IncomingMessage, res: ServerResponse): Promise<{ uid: string; rt: Awaited<ReturnType<RuntimeManager['getRuntime']>>; handlers: Record<InvokeChannel, ChannelHandler> } | null> {
        const user = currentUser(req)
        if (!user) {
            sendJson(res, 401, failBody('E_UNAUTHORIZED', '请先登录'))
            return null
        }
        const len = Number(req.headers['content-length'] ?? 0)
        if (len > 8192) {
            sendJson(res, 413, failBody('E_VALIDATION', '请求体过大'))
            return null
        }
        if (!aiAllowed(user.uid)) {
            sendJson(res, 429, failBody('E_RATE_LIMITED', '请求太频繁，请稍后再试'))
            return null
        }
        const rt = await deps.runtime.getRuntime(user.uid)
        return { uid: user.uid, rt, handlers: handlersFor(user.uid, rt.ctx) }
    }

    function logAi(kind: string, source: string, start: number): void {
        console.error(JSON.stringify({ event: 'ai_call', kind, source, ms: Date.now() - start }))
    }

    type UserRuntime = Awaited<ReturnType<RuntimeManager['getRuntime']>>

    function readAiMeta(rt: UserRuntime): AiPersonaMeta {
        return rt.ctx.doc.meta.ai ?? defaultAiMeta()
    }

    async function saveAiMeta(rt: UserRuntime, meta: AiPersonaMeta): Promise<void> {
        await rt.ctx.commit((draft) => {
            draft.meta.ai = meta
        })
    }

    function todayEmotionNames(ctx: UserRuntime['ctx']): string[] {
        const today = ctx.today()
        const tagById = new Map(ctx.doc.tags.map((tag) => [tag.id, tag] as const))
        const names = new Set<string>()
        for (const diary of ctx.doc.diaries) {
            if (diary.deletedAt || diary.businessDate !== today) continue
            for (const tagId of diary.tagIds) {
                const tag = tagById.get(tagId)
                if (tag?.kind === 'emotion') names.add(tag.name)
            }
        }
        return [...names]
    }

    async function userPrep(req: IncomingMessage, res: ServerResponse): Promise<{ rt: UserRuntime } | null> {
        const user = currentUser(req)
        if (!user) {
            sendJson(res, 401, failBody('E_UNAUTHORIZED', '请先登录'))
            return null
        }
        const rt = await deps.runtime.getRuntime(user.uid)
        return { rt }
    }

    async function handleAiPersonaGet(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const prepared = await userPrep(req, res)
        if (!prepared) return
        const meta = readAiMeta(prepared.rt)
        sendJson(res, 200, { ok: true, data: { persona: meta.persona, traits: meta.traits } })
    }

    async function handleAiPersonaSet(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const prepared = await userPrep(req, res)
        if (!prepared) return
        const body = await readJsonBody(req)
        const persona = body.persona
        if (!isPersonaKey(persona)) {
            sendJson(res, 400, failBody('E_VALIDATION', '口吻不在可选范围内'))
            return
        }
        const start = Date.now()
        const meta = readAiMeta(prepared.rt)
        const traits: PersonaTraits = bumpTraits(meta.traits, persona)
        await saveAiMeta(prepared.rt, { ...meta, persona, traits })
        logAi('persona', 'set', start)
        sendJson(res, 200, { ok: true, data: { persona, traits } })
    }

    async function handleAiDaily(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const prepared = await aiPrep(req, res)
        if (!prepared) return
        const start = Date.now()
        const today = prepared.rt.ctx.today()
        const meta = readAiMeta(prepared.rt)
        if (meta.daily && meta.daily.date === today) {
            logAi('daily', 'cache', start)
            sendJson(res, 200, {
                ok: true,
                data: { text: meta.daily.text, source: 'cache', persona: meta.persona, traits: meta.traits, date: today }
            })
            return
        }
        const signals = buildSignals(prepared.rt.ctx.doc, today)
        const traits = applyDailyTraits(meta.traits, signals)
        const result = await generateDaily({ persona: meta.persona, traits, signals })
        const source = result.ok ? 'ai' : 'fallback'
        const text = result.ok && result.text ? result.text : ruleDaily(meta.persona, signals)
        await saveAiMeta(prepared.rt, {
            persona: meta.persona,
            traits,
            daily: { date: today, text, createdAt: prepared.rt.ctx.nowIso() }
        })
        logAi('daily', source, start)
        sendJson(res, 200, {
            ok: true,
            data: { text, source, persona: meta.persona, traits, date: today }
        })
    }

    async function handleAiVerdict(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const prepared = await aiPrep(req, res)
        if (!prepared) return
        const start = Date.now()
        const overview = await prepared.handlers['moyu:records:overview' as InvokeChannel]({ businessDate: prepared.rt.ctx.today() })
        const rec = (overview.ok ? overview.data : {}) as Record<string, unknown>
        const delta = rec.todayDelta as { mindfulness?: number; freedom?: number } | undefined
        const stats = rec.todayStats as { records?: number } | undefined
        const verdict = rec.verdict as { text?: string } | undefined
        const ruleText = verdict?.text || `今日正念 ${delta?.mindfulness ?? 0}，逍遥 ${delta?.freedom ?? 0}。且行且住，自在即可。`
        const meta = readAiMeta(prepared.rt)
        const result = await generateVerdict({
            mindfulness: delta?.mindfulness ?? 0,
            freedom: delta?.freedom ?? 0,
            completed: stats?.records ?? 0,
            emotions: todayEmotionNames(prepared.rt.ctx),
            title: prepared.rt.ctx.titles().mindfulness.name,
            ruleText,
            persona: meta.persona,
            traits: meta.traits
        })
        const source = result.ok ? 'ai' : 'fallback'
        logAi('verdict', source, start)
        sendJson(res, 200, { ok: true, data: { text: result.text || ruleText, source } })
    }

    async function handleAiWeekly(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const prepared = await aiPrep(req, res)
        if (!prepared) return
        const start = Date.now()
        const weekly = await prepared.handlers['moyu:insights:weekly' as InvokeChannel](undefined)
        const data = (weekly.ok ? weekly.data : {}) as Record<string, unknown>
        const mindfulness = Number((data.totalMindfulness ?? 0))
        const freedom = Number((data.totalFreedom ?? 0))
        const activeDays = Number((data.activeDays ?? 0))
        const ruleText = `本周正念 ${mindfulness}，逍遥 ${freedom}，共记录 ${activeDays} 天。下周挑一件小事专心做一会儿。`
        const meta = readAiMeta(prepared.rt)
        const result = await generateWeekly({ mindfulness, freedom, activeDays, ruleText, persona: meta.persona, traits: meta.traits })
        const source = result.ok ? 'ai' : 'fallback'
        logAi('weekly', source, start)
        sendJson(res, 200, { ok: true, data: { text: result.text || ruleText, source } })
    }

    async function handleAiAsk(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const prepared = await aiPrep(req, res)
        if (!prepared) return
        const start = Date.now()
        const body = await readJsonBody(req)
        const question = String(body.question ?? '').trim()
        if (question.length < 1 || question.length > 200) {
            sendJson(res, 400, failBody('E_VALIDATION', '问题需在 1–200 字之间'))
            return
        }
        const overview = await prepared.handlers['moyu:records:overview' as InvokeChannel]({ businessDate: prepared.rt.ctx.today() })
        const rec = (overview.ok ? overview.data : {}) as Record<string, unknown>
        const totals = rec.totals as { mindfulness?: number; freedom?: number } | undefined
        const stats = rec.todayStats as { records?: number } | undefined
        const meta = readAiMeta(prepared.rt)
        const result = await generateAsk({
            question,
            mindfulness: totals?.mindfulness ?? 0,
            freedom: totals?.freedom ?? 0,
            completed: stats?.records ?? 0,
            emotions: todayEmotionNames(prepared.rt.ctx),
            persona: meta.persona,
            traits: meta.traits
        })
        const source = result.ok ? 'ai' : 'fallback'
        logAi('ask', source, start)
        if (!result.ok) {
            sendJson(res, 200, failBody('E_AI_UNAVAILABLE', 'AI 暂时没有回应，稍后再试'))
            return
        }
        sendJson(res, 200, { ok: true, data: { text: result.text ?? '' } })
    }

    async function handleApi(req: IncomingMessage, res: ServerResponse, method: string, pathname: string): Promise<void> {
        if (method === 'POST' && pathname === '/api/auth/register') return handleRegister(req, res)
        if (method === 'POST' && pathname === '/api/auth/login') return handleLogin(req, res)
        if (method === 'POST' && pathname === '/api/auth/logout') return handleLogout(req, res)
        if (method === 'GET' && pathname === '/api/auth/me') return handleMe(req, res)
        if (method === 'POST' && pathname === '/api/invoke') return handleInvoke(req, res)
        if (method === 'GET' && pathname === '/api/events') return handleEvents(req, res)
        if (method === 'POST' && pathname === '/api/ai/verdict') return handleAiVerdict(req, res)
        if (method === 'POST' && pathname === '/api/ai/weekly') return handleAiWeekly(req, res)
        if (method === 'POST' && pathname === '/api/ai/ask') return handleAiAsk(req, res)
        if (method === 'GET' && pathname === '/api/ai/persona') return handleAiPersonaGet(req, res)
        if (method === 'POST' && pathname === '/api/ai/persona') return handleAiPersonaSet(req, res)
        if (method === 'POST' && pathname === '/api/ai/daily') return handleAiDaily(req, res)
        sendJson(res, 404, failBody('E_NOT_FOUND', '接口不存在'))
    }

    async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
        const method = req.method ?? 'GET'
        const host = req.headers.host ?? 'localhost'
        let url: URL
        try {
            url = new URL(req.url ?? '/', `http://${host}`)
        } catch {
            throw new HttpError(400, 'E_VALIDATION', '请求地址不正确')
        }
        const pathname = url.pathname
        if (method === 'GET' && pathname === '/healthz') {
            sendJson(res, 200, {
                status: 'ok',
                users: deps.auth.userCount(),
                uptimeSec: Math.floor((Date.now() - deps.startedAt) / 1000)
            })
            return
        }
        if (pathname.startsWith('/api/')) {
            await handleApi(req, res, method, pathname)
            return
        }
        serveStatic(req, res, pathname)
    }

    return createServer((req, res) => {
        handle(req, res).catch((error: unknown) => {
            if (error instanceof HttpError) {
                sendJson(res, error.status, failBody(error.code, error.message))
                return
            }
            sendJson(res, 500, failBody('E_INTERNAL', '服务器内部错误'))
        })
    })
}