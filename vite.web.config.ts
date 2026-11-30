import { resolve } from 'path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
    root: 'src/renderer',
    base: '/',
    plugins: [vue()],
    resolve: {
        alias: {
            '@': resolve(__dirname, 'src/renderer/src'),
            '@renderer': resolve(__dirname, 'src/renderer/src'),
            '@shared': resolve(__dirname, 'src/shared')
        }
    },
    build: {
        outDir: '../../web-dist',
        emptyOutDir: true,
        rollupOptions: {
            input: resolve(__dirname, 'src/renderer/index.web.html')
        }
    }
})