import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'url'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig, normalizePath, type Plugin, type ResolverFunction } from 'vite'
import svgr from 'vite-plugin-svgr'
import { configDefaults } from 'vitest/config'

import { capricornIntegrationTests } from './capricornIntegrationTests'
import { CAPRICORN_VERSION, resolvePrivateCapricornRuntime } from './capricornRuntimeResolver'
import { pdfPreviewAssets } from './pdfPreviewAssets'

const workspaceRoot = fileURLToPath(new URL('../..', import.meta.url))
const desktopSourceRoot = normalizePath(fileURLToPath(new URL('./src', import.meta.url)))
const rmeSourceRoot = normalizePath(
  fileURLToPath(new URL('../../packages/editor/src', import.meta.url)),
)
const zensSourceRoot = normalizePath(
  fileURLToPath(new URL('../../packages/zens/src', import.meta.url)),
)
const capricornRuntimeId = 'virtual:markflowy-capricorn-runtime'
const resolvedCapricornRuntimeId = `\0${capricornRuntimeId}`

// Tests execute workspace sources without rebuilding published artifacts. The
// editor owns a separate @/ namespace, so resolve it according to the importer.
const resolveTestWorkspaceAlias: ResolverFunction = function (
  this: ThisParameterType<ResolverFunction>,
  source,
  importer,
  options,
) {
  const target = importer?.startsWith(`${rmeSourceRoot}/`)
    ? `${rmeSourceRoot}${source.slice(desktopSourceRoot.length)}`
    : source
  return this.resolve(target, importer, { ...options, skipSelf: true })
}

function optionalCapricornRuntimePlugin(runtimeEntry: string | null): Plugin {
  return {
    name: 'markflowy-optional-capricorn-runtime',
    resolveId(source) {
      return source === capricornRuntimeId ? resolvedCapricornRuntimeId : null
    },
    load(id) {
      if (id !== resolvedCapricornRuntimeId) return null

      if (!runtimeEntry) {
        return `export function createCapricornRuntime() {
          throw new Error('Capricorn runtime is not installed. Run yarn install:capricorn-runtime with a GitHub Packages read token.');
        }`
      }

      // Re-export the package root so a new async capability remains optional
      // with older private packages that expose only the synchronous factory.
      return `export * from ${JSON.stringify(runtimeEntry)};`
    },
  }
}

export default defineConfig(async ({ command, mode }) => {
  const tauriConfig = JSON.parse(
    readFileSync(new URL('./src-tauri/tauri.conf.json', import.meta.url), 'utf8'),
  ) as { version: string; build: { devUrl: string } }
  const capricornRuntimeEntry = resolvePrivateCapricornRuntime(
    fileURLToPath(
      new URL(
        '../../.private-runtime/node_modules/@drl990114/capricorn-runtime/package.json',
        import.meta.url,
      ),
    ),
  )
  const capricornRuntimeEntrySha256 = capricornRuntimeEntry
    ? createHash('sha256').update(readFileSync(capricornRuntimeEntry)).digest('hex')
    : null
  const analyzePlugin =
    mode === 'analyze'
      ? (await import('rollup-plugin-visualizer')).visualizer({
          brotliSize: true,
          emitFile: true,
          filename: 'stats.html',
          gzipSize: true,
        })
      : null

  return {
    server: {
      port: Number(new URL(tauriConfig.build.devUrl).port),
      strictPort: true,
      fs: {
        allow: [workspaceRoot],
      },
    },
    clearScreen: false,
    optimizeDeps: {
      // Pre-discover the linked UI and lazy editor dependencies to avoid reloading
      // the first document or interrupting its first switch to source mode.
      entries: [
        '*.html',
        '../../packages/editor/dist/index.mjs',
        '../../packages/zens/src/index.ts',
        '../../packages/zens/src/components/*.tsx',
      ],
      // Keep linked workspace modules live so warm starts can reuse the cache
      // without retaining an old copy of their components or theme contexts.
      exclude: ['rme', 'zens', '@markflowy/theme'],
      // Discover the lazy history viewer before its first open, so loading a
      // version does not trigger dependency re-optimization mid-session.
      include: ['react-dom/server', '@codemirror/merge'],
    },
    plugins: [
      pdfPreviewAssets(),
      // The private installer can replace this entry without changing the lockfile.
      // Vite treats ?v= as immutable, but its rewritten React imports can change
      // across dev restarts even when the entry bytes match. Allow ETag revalidation.
      optionalCapricornRuntimePlugin(
        command === 'serve' && capricornRuntimeEntry
          ? `${capricornRuntimeEntry}?mf-runtime=${capricornRuntimeEntrySha256}`
          : capricornRuntimeEntry,
      ),
      // Shared and Desktop styles import theme + utilities explicitly without
      // Tailwind's global preflight layer.
      tailwindcss(),
      react({
        babel: {
          plugins: [
            ['@babel/plugin-proposal-decorators', { legacy: true }],
            ['@babel/plugin-proposal-class-properties', { loose: true }],
            'babel-plugin-react-compiler',
          ],
        },
      }),
      svgr({
        svgrOptions: {
          exportType: 'default',
        },
      }),
      analyzePlugin,
    ],
    build: {
      minify: 'esbuild',
      sourcemap: false,
      rolldownOptions: {
        input: {
          app: fileURLToPath(new URL('./index.html', import.meta.url)),
          themePreview: fileURLToPath(new URL('./theme-preview.html', import.meta.url)),
        },
        output: {
          // Preserve dynamic-import subgraphs instead of pulling every dependency
          // into a single eagerly preloaded vendor chunk.
          codeSplitting: true,
        },
      },
    },
    define: {
      __MARKFLOWY_HOST_VERSION__: JSON.stringify(tauriConfig.version),
      __MARKFLOWY_CAPRICORN_RUNTIME_AVAILABLE__: JSON.stringify(capricornRuntimeEntry !== null),
      __MARKFLOWY_CAPRICORN_RUNTIME_VERSION__: JSON.stringify(
        capricornRuntimeEntry ? CAPRICORN_VERSION : null,
      ),
      __MARKFLOWY_CAPRICORN_RUNTIME_ENTRY_SHA256__: JSON.stringify(
        capricornRuntimeEntrySha256,
      ),
    },
    resolve: {
      alias: [
        // Development consumes the same shared source as tests, including CSS.
        // Production still resolves the package's independently emitted output.
        ...(command === 'serve'
          ? [
              { find: /^zens\/esm\/(.*)$/, replacement: `${zensSourceRoot}/$1` },
              { find: /^zens$/, replacement: `${zensSourceRoot}/index.ts` },
              {
                find: /^@markflowy\/interface$/,
                replacement: fileURLToPath(
                  new URL('../../packages/interface/src/index.ts', import.meta.url),
                ),
              },
              {
                find: /^@markflowy\/theme$/,
                replacement: fileURLToPath(
                  new URL('../../packages/theme/src/index.ts', import.meta.url),
                ),
              },
            ]
          : []),
        // Source alias keeps the authoring model available without rebuilding workspace packages.
        {
          find: '@markflowy/theme/semantic',
          replacement: fileURLToPath(
            new URL('../../packages/theme/src/semantic/index.ts', import.meta.url),
          ),
        },
        {
          find: '@',
          replacement: desktopSourceRoot,
          ...(mode === 'test' ? { customResolver: resolveTestWorkspaceAlias } : {}),
        },
        {
          find: /^@markflowy\/i18n$/,
          replacement: fileURLToPath(new URL('./src/i18n/index.ts', import.meta.url)),
        },
        {
          find: '@markflowy/i18n/desktop',
          replacement: fileURLToPath(
            new URL('../../packages/i18n/src/desktop.ts', import.meta.url),
          ),
        },
      ],
      dedupe: ['react', 'react-dom'],
    },
    test: {
      environment: 'happy-dom',
      reporters: ['verbose'],
      // The dedicated runtime suite owns these contracts; CI runs it once after
      // the workspace unit tests, with the pinned package required.
      exclude: [...configDefaults.exclude, ...capricornIntegrationTests],
      // Use the theme's ESM entry so real RME tests share CodeMirror's classes
      // instead of mixing the externalized CommonJS and ESM state packages.
      server: { deps: { inline: ['rme', '@drl990114/codemirror-themes'] } },
      alias: [
        { find: /^rme$/, replacement: `${rmeSourceRoot}/index.ts` },
        {
          find: '@drl990114/codemirror-themes',
          replacement: fileURLToPath(
            new URL(
              '../../node_modules/@drl990114/codemirror-themes/esm/index.js',
              import.meta.url,
            ),
          ),
        },
      ],
    },
  }
})
