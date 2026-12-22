import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import tailwind from '@tailwindcss/postcss'
import { build } from 'esbuild'
import postcss from 'postcss'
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
    jsx: 'automatic',
    format: 'esm',
    splitting: true,
    outdir: resolve(output, 'media'),
  })
  // The VSIX workflow starts from source without building Desktop or zens.
  const from = resolve(extensionRoot, 'src/webview.css')
  const styles = await postcss([tailwind({ base: extensionRoot, optimize: true })]).process(
    await readFile(from, 'utf8'),
    { from },
  )
  await writeFile(resolve(output, 'media/webview.css'), styles.css)
  // A barrel such as radix-ui also resolves unused modules. Collect notices
  // for the code emitted into the extension and its lazy Webview chunks.
  return [host, webview].flatMap(({ metafile }) =>
    Object.values(metafile.outputs).flatMap(({ inputs }) => Object.keys(inputs)),
  )
}

if (import.meta.main) await bundle(resolve(extensionRoot, 'dist'))
