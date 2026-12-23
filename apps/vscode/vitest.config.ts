import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'
import { resolvePrivateCapricornRuntime } from '../desktop/capricornRuntimeResolver.ts'
import { runtimeRoot } from './scripts/bundle.mts'

const runtime = resolvePrivateCapricornRuntime(resolve(runtimeRoot, 'package.json'))

export default defineConfig({
  resolve: { alias: runtime ? { '@drl990114/capricorn-runtime': runtime } : {} },
  test: {
    include: ['test/ui/**/*.test.{ts,tsx}'],
    exclude: runtime ? [] : ['test/ui/webview*.test.ts'],
  },
})
