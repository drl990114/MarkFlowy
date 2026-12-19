import { resolve } from 'node:path'
import { build } from 'esbuild'
import { resolvePrivateCapricornRuntime } from '../../desktop/capricornRuntimeResolver.ts'

export const extensionRoot = resolve(import.meta.dirname, '..')
export const runtimeRoot = resolve(
  extensionRoot,
  '../../.private-runtime/node_modules/@drl990114/capricorn-runtime',
)

export async function bundle(output: string) {
  const runtime = resolvePrivateCapricornRuntime(resolve(runtimeRoot, 'package.json'))
  if (!runtime)
    throw new Error('Install the pinned runtime with yarn install:capricorn-runtime first.')

  const common = { absWorkingDir: extensionRoot, bundle: true, metafile: true } as const
  const host = await build({
    ...common,
    entryPoints: ['src/extension.ts'],
    platform: 'node',
    format: 'cjs',
    external: ['vscode'],
    outfile: resolve(output, 'extension.cjs'),
  })
  const webview = await build({
    ...common,
    entryPoints: ['src/webview.ts'],
    alias: { '@drl990114/capricorn-runtime': runtime },
    define: { 'process.env.NODE_ENV': '"production"' },
    platform: 'browser',
    format: 'esm',
    splitting: true,
    outdir: resolve(output, 'media'),
  })
  return [...Object.keys(host.metafile.inputs), ...Object.keys(webview.metafile.inputs)]
}

if (import.meta.main) await bundle(resolve(extensionRoot, 'dist'))
