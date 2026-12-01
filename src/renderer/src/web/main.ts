import { createApp } from 'vue'
import type { App as VueApp } from 'vue'
import { createPinia } from 'pinia'
import App from '../App.vue'
import router from '../router'
import LoginView from './LoginView.vue'
import { createWebApi } from './moyuApi'
import '../styles/tokens.css'
import '../styles/themes.css'
import '../styles/base.css'
import '../styles/motion.css'

document.documentElement.dataset.platform = 'web'
window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    const stack = reason && reason.stack ? reason.stack : String(reason)
    console.error('[unhandled-rejection]', stack)
})
const reportError = (tag: string, err: unknown, info?: string): void => {
    const stack = err instanceof Error ? (err.stack || String(err)) : String(err)
    console.error(tag, info || '', stack)
}
window.addEventListener('error', (event) => reportError('[window-error]', event.error || event.message))
window.moyu = createWebApi()

const container = '#app'
let current: VueApp<Element> | null = null
let view: 'app' | 'login' | null = null

function mount(target: VueApp<Element>, name: 'app' | 'login'): void {
    if (current) {
        current.unmount()
        current = null
    }
    current = target
    view = name
    target.mount(container)
}

function mountApp(): void {
    if (view === 'app') return
    const app = createApp(App)
    app.use(createPinia())
    app.use(router)
    mount(app, 'app')
}

function mountLogin(): void {
    if (view === 'login') return
    const app = createApp(LoginView)
    app.config.errorHandler = (err, instance, info) => reportError('[vue-error]', err, info)
    mount(app, 'login')
}

window.addEventListener('moyu:unauthorized', () => {
    if (view === 'app') mountLogin()
})

async function start(): Promise<void> {
    try {
        const response = await fetch('/api/auth/me', { credentials: 'same-origin' })
        if (response.status === 200) {
            const body: unknown = await response.json().catch(() => null)
            if (typeof body === 'object' && body !== null && (body as { ok?: unknown }).ok === true) {
                mountApp()
                return
            }
        }
    } catch {
        /* 网络不可用时回到登录页，稍后可重试 */
    }
    mountLogin()
}

void start()