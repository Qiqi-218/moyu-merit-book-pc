import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = resolve(root, 'out/web-server')
const outFile = resolve(outDir, 'index.mjs')

await build({
    entryPoints: [resolve(root, 'server/web/main.ts')],
    outfile: outFile,
    platform: 'node',
    target: 'node18',
    format: 'esm',
    bundle: true,
    sourcemap: false,
    external: [],
    alias: {
        '@shared': resolve(root, 'src/shared')
    },
    logLevel: 'info'
})

const rulesSource = resolve(root, 'resources/rules/default-rules.json')
const rulesTargetDir = resolve(outDir, 'resources/rules')
await mkdir(rulesTargetDir, { recursive: true })
await copyFile(rulesSource, resolve(rulesTargetDir, 'default-rules.json'))

console.log(`[build-web-server] 完成：${outFile}`)