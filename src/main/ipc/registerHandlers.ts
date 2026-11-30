import { ipcMain } from 'electron'
import type { IpcMainInvokeEvent, WebContents } from 'electron'
import { IPC, INVOKE_CHANNELS } from '@shared/ipc'
import type { InvokeChannel } from '@shared/ipc'
import { fail } from '@shared/result'
import type { Settings } from '@shared/types/models'
import type { ServiceContext } from '../services/context'
import { errorToFail } from '../services/helpers'
import * as appSvc from '../services/appService'
import * as backupSvc from '../services/backupService'
import { createChannelHandlers } from './channelHandlers'
import type { ChannelPlatformOps } from './channelHandlers'
import { LOCK_WHITELIST } from './channelHandlers'
import { guardPayload } from './guard'
import { closeMiniWindow } from '../windows/miniWindow'

export interface WindowBridge {
    getState(): { maximized: boolean; fullscreen: boolean; focused: boolean }
    minimize(): void
    toggleMaximize(): { maximized: boolean; fullscreen: boolean; focused: boolean }
    close(): void
    setFullscreen(value: boolean): { maximized: boolean; fullscreen: boolean; focused: boolean }
    setMiniAlwaysOnTop(value: boolean): void
}

export interface HandlerDeps {
    ctx: ServiceContext
    windowBridge: WindowBridge
    openMini(): { opened: boolean; focused: boolean }
    isMiniSender(sender: WebContents): boolean
    onSettingsPatched(settings: Settings): void
}

function isMiniAllowed(channel: InvokeChannel): boolean {
    return channel === IPC.appBootstrap || channel.startsWith('moyu:timer:') || channel === IPC.windowSetMiniAlwaysOnTop || channel === IPC.windowCloseMini
}

function isTrusted(event: IpcMainInvokeEvent): boolean {
    const frame = event.senderFrame
    if (!frame) return false
    const url = frame.url
    return (
        url.startsWith('file://') ||
        url.startsWith('http://localhost') ||
        url.startsWith('http://127.0.0.1') ||
        url.startsWith('devtools://')
    )
}

function createPlatform(deps: HandlerDeps): ChannelPlatformOps {
    return {
        appBootstrap: async (ctx) => ({
            ok: true,
            data: appSvc.buildBootstrap(ctx)
        }),
        appVersion: async (ctx) => ({
            ok: true,
            data: appSvc.versionInfo(ctx)
        }),
        openDataDir: (ctx) => appSvc.openDataDir(ctx),
        openRulesFile: (ctx) => appSvc.openRulesFile(ctx),
        quitApp: () => appSvc.quitApp(),
        windowState: () => deps.windowBridge.getState(),
        minimize: () => deps.windowBridge.minimize(),
        toggleMaximize: () => deps.windowBridge.toggleMaximize(),
        close: () => deps.windowBridge.close(),
        setFullscreen: (value) => deps.windowBridge.setFullscreen(value),
        setMiniAlwaysOnTop: (value) => deps.windowBridge.setMiniAlwaysOnTop(value),
        closeMini: () => closeMiniWindow(),
        openMini: () => deps.openMini(),
        exportJson: (ctx) => backupSvc.exportJson(ctx),
        createBackup: (ctx) => backupSvc.createBackup(ctx),
        restoreBackup: (ctx) => backupSvc.restoreBackup(ctx),
        importJson: (ctx) => backupSvc.importJson(ctx)
    }
}

export function registerHandlers(deps: HandlerDeps): void {
    const handlers = createChannelHandlers({
        ctx: deps.ctx,
        platform: createPlatform(deps),
        onSettingsPatched: deps.onSettingsPatched
    })
    for (const channel of INVOKE_CHANNELS) {
        ipcMain.handle(channel, async (event, payload) => {
            try {
                if (!isTrusted(event)) return fail('E_FORBIDDEN', '请求来源不可信')
                if (deps.isMiniSender(event.sender) && !isMiniAllowed(channel)) return fail('E_FORBIDDEN', '迷你计时器无权执行此操作')
                if (!LOCK_WHITELIST.has(channel) && deps.ctx.lockRequired() && !deps.ctx.unlocked) return fail('E_LOCK_REQUIRED')
                const guardError = guardPayload(channel, payload)
                if (guardError) return fail('E_VALIDATION', guardError)
                const handler = handlers[channel]
                return await handler(payload)
            } catch (error) {
                return errorToFail('ipc', error)
            }
        })
    }
}