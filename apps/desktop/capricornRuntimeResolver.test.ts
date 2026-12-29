import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { normalizePath } from 'vite'
import { afterEach, describe, expect, it } from 'vitest'

import { resolvePrivateCapricornRuntime } from './capricornRuntimeResolver'

const temporaryRoots: string[] = []

function createRuntimeFixture(
  options: { importEntry?: string; name?: string; version?: string } = {},
) {
  const packageRoot = mkdtempSync(join(tmpdir(), 'markflowy-capricorn-resolver-'))
  temporaryRoots.push(packageRoot)

  const importEntry = options.importEntry ?? './dist/index.js'
  const runtimeEntry = join(packageRoot, importEntry)
  mkdirSync(join(packageRoot, 'dist'), { recursive: true })
  writeFileSync(runtimeEntry, 'export function createCapricornRuntime() {}')
  const packageJsonPath = join(packageRoot, 'package.json')
  writeFileSync(
    packageJsonPath,
    JSON.stringify({
      name: options.name ?? '@drl990114/capricorn-runtime',
      version: options.version ?? '0.5.35',
      exports: { '.': { import: importEntry } },
    }),
  )

  return { packageJsonPath, runtimeEntry }
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { force: true, recursive: true })
})

describe('resolvePrivateCapricornRuntime', () => {
  it('resolves an ESM-only import export from the private package manifest', () => {
    const fixture = createRuntimeFixture()

    expect(resolvePrivateCapricornRuntime(fixture.packageJsonPath)).toBe(
      normalizePath(fixture.runtimeEntry),
    )
  })

  it('returns null when the private package is not installed', () => {
    const fixture = createRuntimeFixture()
    rmSync(fixture.packageJsonPath)

    expect(resolvePrivateCapricornRuntime(fixture.packageJsonPath)).toBeNull()
  })

  it('returns null for a malformed package manifest', () => {
    const fixture = createRuntimeFixture()
    writeFileSync(fixture.packageJsonPath, '{ invalid JSON')

    expect(resolvePrivateCapricornRuntime(fixture.packageJsonPath)).toBeNull()
  })

  it('rejects a different package name', () => {
    const fixture = createRuntimeFixture({ name: '@other/editor-runtime' })

    expect(resolvePrivateCapricornRuntime(fixture.packageJsonPath)).toBeNull()
  })

  it('returns null when the runtime entry file is missing', () => {
    const fixture = createRuntimeFixture()
    rmSync(fixture.runtimeEntry)

    expect(resolvePrivateCapricornRuntime(fixture.packageJsonPath)).toBeNull()
  })

  it('rejects a runtime entry that is a directory', () => {
    const fixture = createRuntimeFixture()
    rmSync(fixture.runtimeEntry)
    mkdirSync(fixture.runtimeEntry)

    expect(resolvePrivateCapricornRuntime(fixture.packageJsonPath)).toBeNull()
  })

  it.each([
    '0.1.2',
    '0.1.3',
    '0.1.4',
    '0.1.5',
    '0.1.6',
    '0.1.7',
    '0.1.8',
    '0.1.9',
    '0.1.10',
    '0.1.11',
    '0.1.12',
    '0.1.13',
    '0.1.14',
    '0.1.15',
    '0.1.16',
    '0.1.17',
    '0.1.18',
    '0.1.19',
    '0.1.20',
    '0.1.21',
    '0.1.22',
    '0.1.23',
    '0.1.24',
    '0.1.25',
    '0.1.26',
    '0.1.27',
    '0.2.0',
    '0.2.1',
    '0.2.2',
    '0.2.3',
    '0.2.4',
    '0.2.5',
    '0.2.6',
    '0.2.7',
    '0.2.8',
    '0.2.9',
    '0.2.10',
    '0.3.0',
    '0.3.1',
    '0.3.2',
    '0.4.0',
    '0.4.1',
    '0.4.2',
    '0.4.3',
    '0.5.0',
    '0.5.1',
    '0.5.2',
    '0.5.3',
    '0.5.4',
    '0.5.5',
    '0.5.6',
    '0.5.7',
    '0.5.8',
    '0.5.9',
    '0.5.10',
    '0.5.11',
    '0.5.12',
    '0.5.13',
    '0.5.14',
    '0.5.15',
    '0.5.16',
    '0.5.17',
    '0.5.18',
    '0.5.19',
    '0.5.20',
    '0.5.21',
    '0.5.22',
    '0.5.23',
    '0.5.24',
    '0.5.25',
    '0.5.26',
    '0.5.27',
    '0.5.28',
    '0.5.29',
    '0.5.30',
    '0.5.31',
    '0.5.32',
    '0.5.33',
    '0.5.34',
  ])('rejects an unexpected package version %s', (version) => {
    const fixture = createRuntimeFixture({ version })

    expect(resolvePrivateCapricornRuntime(fixture.packageJsonPath)).toBeNull()
  })
})
