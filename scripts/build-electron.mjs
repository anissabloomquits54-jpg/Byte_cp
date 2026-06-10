import { cp, mkdir, rm } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = resolve(root, 'dist-electron')

await rm(outDir, { recursive: true, force: true })
await mkdir(outDir, { recursive: true })

await build({
  entryPoints: [resolve(root, 'src/pepa-ui.ts')],
  outfile: resolve(outDir, 'pepa-ui.js'),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  sourcemap: true,
  external: ['electron', 'officeparser'],
  banner: {
    js: [
      "import { createRequire as __pepaCreateRequire } from 'node:module';",
      'const require = __pepaCreateRequire(import.meta.url);',
    ].join('\n'),
  },
})

await cp(resolve(root, 'src/pepa/desktop'), resolve(outDir, 'pepa/desktop'), { recursive: true })
await cp(resolve(root, 'src/assets'), resolve(outDir, 'assets'), { recursive: true })
await cp(resolve(root, 'src/agenthub/web'), resolve(outDir, 'agenthub/web'), { recursive: true })
