import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import './styles/tokens.css'
import './styles/themes.css'
import './styles/base.css'
import './styles/motion.css'

const reportError = (tag: string, err: unknown, info?: string): void => {
  const stack = err instanceof Error ? (err.stack || String(err)) : String(err)
  console.error(tag, info || '', stack)
}
window.addEventListener('unhandledrejection', (event) => reportError('[unhandled-rejection]', event.reason))
window.addEventListener('error', (event) => reportError('[window-error]', event.error || event.message))

const app = createApp(App)
app.config.errorHandler = (err, instance, info) => reportError('[vue-error]', err, info)
app.use(createPinia())
app.use(router)
app.mount('#app')