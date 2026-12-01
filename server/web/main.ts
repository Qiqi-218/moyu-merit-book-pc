import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { AuthService } from './auth'
import { EventHub } from './events'
import { createHttpServer } from './http'
import { createWebPlatform } from './platform'
import { createPersistence } from './persistence'
import { RuntimeManager } from './runtime'

interface WebConfig {
    port: number
    host: string
    dataDir: string
    inviteCodes: string[]
    appVersion: string
    rulesPath: string
    defaultRelayUrl: string
}

function envValue(name: string, fallback: string): string {
    const value = process.env[name]
    return value !== undefined && value.trim() !== '' ? value.trim() : fallback
}

function readPackageVersion(): string {
    try {
        const text = readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')
        const parsed = JSON.parse(text) as { version?: unknown }
        return typeof parsed.version === 'string' ? parsed.version : '0.0.0'
    } catch {
        return '0.0.0'
    }
}

function loadConfig(): WebConfig {
    const portRaw = envValue('WEB_PORT', '3000')
    const port = Number.parseInt(portRaw, 10)
    const inviteCodes = envValue('WEB_INVITE_CODES', '')
        .split(',')
        .map((code) => code.trim())
        .filter((code) => code.length > 0)
    return {
        port: Number.isFinite(port) && port > 0 ? port : 3000,
        host: envValue('WEB_HOST', '0.0.0.0'),
        dataDir: resolve(process.cwd(), envValue('WEB_DATA_DIR', './data/web')),
        inviteCodes,
        appVersion: envValue('WEB_APP_VERSION', readPackageVersion()),
        rulesPath: resolve(process.cwd(), envValue('WEB_RULES_PATH', 'resources/rules/default-rules.json')),
        defaultRelayUrl: envValue('WEB_DEFAULT_RELAY_URL', '')
    }
}

async function main(): Promise<void> {
    const config = loadConfig()
    const startedAt = Date.now()
    const buildTime = new Date(startedAt).toISOString()
    const clock = (): number => Date.now()

    const events = new EventHub()
    const persistence = await createPersistence({ dataDir: config.dataDir })
    const auth = new AuthService(config.inviteCodes, {
        userStore: persistence.userStore,
        inviteStore: persistence.inviteStore,
        sessionStore: persistence.sessionStore
    })
    const runtime = new RuntimeManager(
        {
            dataDir: config.dataDir,
            appVersion: config.appVersion,
            buildTime,
            rulesPath: config.rulesPath,
            defaultRelayUrl: config.defaultRelayUrl,
            clock
        },
        events,
        auth
    )
    const platform = createWebPlatform()

    const init = await auth.init()
    if (init.generatedInvite) {
        console.log(JSON.stringify({ event: 'invite_code_generated', invite_code_generated: init.generatedInvite }))
    }

    const webDistDir = resolve(process.cwd(), 'web-dist')
    const server = createHttpServer({
        auth,
        runtime,
        events,
        platform,
        rateLimiter: persistence.rateLimiter,
        backends: persistence.backends,
        db: persistence.db,
        webDistDir,
        startedAt
    })

    server.on('error', (error) => {
        console.error(JSON.stringify({ event: 'web_error', message: error instanceof Error ? error.message : String(error) }))
        process.exitCode = 1
    })

    server.listen(config.port, config.host, () => {
        console.log(JSON.stringify({ event: 'web_listen', host: config.host, port: config.port, dataDir: config.dataDir, backends: persistence.backends, db: persistence.db }))
    })

    let shuttingDown = false
    const shutdown = (signal: string): void => {
        if (shuttingDown) return
        shuttingDown = true
        console.log(JSON.stringify({ event: 'web_shutdown', signal }))
        events.closeAll()
        server.close(() => {
            void persistence.close().finally(() => process.exit(0))
        })
        setTimeout(() => process.exit(0), 3000).unref()
    }
    process.on('SIGTERM', () => shutdown('SIGTERM'))
    process.on('SIGINT', () => shutdown('SIGINT'))
}

main().catch((error: unknown) => {
    console.error(JSON.stringify({ event: 'web_fatal', message: error instanceof Error ? error.message : String(error) }))
    process.exit(1)
})