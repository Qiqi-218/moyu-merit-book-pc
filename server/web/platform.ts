import { ok } from '@shared/result'
import type { ErrorCode, Result } from '@shared/result'
import type { WindowState } from '@shared/types/dto'
import type { ChannelPlatformOps } from '../../src/main/ipc/channelHandlers'
import { buildBootstrap, versionInfo } from '../../src/main/services/bootstrapBuilder'

function unsupported(): Result<never> {
    return {
        ok: false,
        error: {
            code: 'E_UNSUPPORTED_WEB' as ErrorCode,
            message: '网页版暂不支持该操作',
            retryable: false
        }
    }
}

function safeWindowState(): WindowState {
    return { maximized: false, fullscreen: false, focused: true }
}

export function createWebPlatform(): ChannelPlatformOps {
    return {
        appBootstrap: async (ctx) => ok(buildBootstrap(ctx)),
        appVersion: async (ctx) => ok(versionInfo(ctx)),
        openDataDir: async () => unsupported(),
        openRulesFile: async () => unsupported(),
        quitApp: () => { },
        windowState: () => safeWindowState(),
        minimize: () => { },
        toggleMaximize: () => safeWindowState(),
        close: () => { },
        setFullscreen: () => safeWindowState(),
        setMiniAlwaysOnTop: () => { },
        closeMini: () => { },
        openMini: () => ({ opened: false, focused: false }),
        exportJson: async () => unsupported(),
        createBackup: async () => unsupported(),
        restoreBackup: async () => unsupported(),
        importJson: async () => unsupported()
    }
}