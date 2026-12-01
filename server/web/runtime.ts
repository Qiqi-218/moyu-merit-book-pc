import { join } from 'node:path'
import { JsonStore } from '../../src/main/store/jsonStore'
import { BackupManager } from '../../src/main/store/backupManager'
import { migrate } from '../../src/main/store/migrator'
import { repairDocument } from '../../src/main/store/repair'
import { ServiceContext } from '../../src/main/services/context'
import { ensureRulesFile } from '../../src/main/services/rulesService'
import type { AuthService } from './auth'
import type { EventHub } from './events'

export interface UserRuntime {
    uid: string
    ctx: ServiceContext
    store: JsonStore
}

export interface RuntimeConfig {
    dataDir: string
    appVersion: string
    buildTime: string
    rulesPath: string
    defaultRelayUrl: string
    clock: () => number
}

export class RuntimeManager {
    private readonly cache = new Map<string, Promise<UserRuntime>>()

    constructor(
        private readonly config: RuntimeConfig,
        private readonly events: EventHub,
        private readonly auth: AuthService
    ) { }

    getRuntime(uid: string): Promise<UserRuntime> {
        const existing = this.cache.get(uid)
        if (existing) return existing
        const created = this.create(uid).catch((error) => {
            this.cache.delete(uid)
            throw error
        })
        this.cache.set(uid, created)
        return created
    }

    private async create(uid: string): Promise<UserRuntime> {
        const baseDir = join(this.config.dataDir, 'users', uid)
        const store = new JsonStore(baseDir, this.config.appVersion, () => new Date(this.config.clock()).toISOString())
        const loaded = await store.load()
        const migrated = migrate(loaded)
        if (migrated !== loaded) await store.replace(migrated)
        try {
            const repaired = repairDocument(store.document)
            if (repaired.changed) {
                await store.replace(repaired.doc)
                console.error(JSON.stringify({ event: 'repair_applied' }))
            }
        } catch (error) {
            console.error(JSON.stringify({ event: 'repair_failed', message: error instanceof Error ? error.message : String(error) }))
        }
        await ensureRulesFile(store.dataDir, this.config.rulesPath)
        const backup = new BackupManager(baseDir, 30)
        const emit = (channel: string, payload: unknown): void => {
            this.events.emit(uid, channel, payload)
        }
        const ctx = new ServiceContext(store, backup, this.config.appVersion, this.config.buildTime, emit, this.config.clock)
        ctx.unlocked = true
        // 强制对齐稳定身份：同一账号在任意浏览器上 deviceId 与修行号保持不变
        const user = await this.auth.getUser(uid)
        const desiredDeviceId = `web-${uid}`
        const desiredFriendCode = user?.friendCode ?? ''
        const settings = ctx.doc.settings
        const needsRelay = !settings.onlineServerUrl && Boolean(this.config.defaultRelayUrl)
        if (settings.onlineDeviceId !== desiredDeviceId || settings.onlineFriendCode !== desiredFriendCode || needsRelay) {
            await ctx.commit((draft) => {
                draft.settings.onlineDeviceId = desiredDeviceId
                draft.settings.onlineFriendCode = desiredFriendCode
                if (!draft.settings.onlineServerUrl && this.config.defaultRelayUrl) {
                    draft.settings.onlineServerUrl = this.config.defaultRelayUrl
                }
            })
        }
        return { uid, ctx, store }
    }

    cachedCount(): number {
        return this.cache.size
    }
}