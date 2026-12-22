import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { extensionRoot } from '../scripts/bundle.mts'
import { dependencyRoots, marketplaceReadme, thirdPartyNotices } from '../scripts/package.mts'
import {
  planVersion,
  runtimePin,
  shouldDraft,
  stableVersion,
  vsixFilename,
} from '../scripts/release.mts'
import { CAPRICORN_VERSION } from '../../desktop/capricornRuntimeResolver.ts'

const installer = readFileSync(
  resolve(extensionRoot, '../../scripts/install-capricorn-runtime.mjs'),
  'utf8',
)

test('the Marketplace guide identifies the packaged extension and omits maintainer notes', () => {
  const manifest = JSON.parse(readFileSync(resolve(extensionRoot, 'package.json'), 'utf8'))
  const readme = marketplaceReadme(readFileSync(resolve(extensionRoot, 'README.md'), 'utf8'))
  assert.equal(manifest.publisher + '.' + manifest.name, 'rhysdong.markflowy')
  assert.equal(manifest.displayName, 'MarkFlowy Markdown Editor')
  assert.ok(readme.includes('halodong.markflowy-vscode'))
  assert.ok(readme.includes('@id:' + manifest.publisher + '.' + manifest.name))
  assert.match(readme, /Current limitations/)
  assert.doesNotMatch(readme, /maintainer-notes|Run locally|VSCE_PAT/)
  assert.throws(() => marketplaceReadme('A guide without a boundary'), /boundary/)
})

test('VSIX filenames keep the existing release asset prefix when the extension moves', () => {
  assert.equal(vsixFilename('0.0.10'), 'markflowy-vscode-0.0.10.vsix')
  assert.throws(() => vsixFilename('../0.0.10'))
})

test('only changes to the verified runtime pin trigger automatic drafts', () => {
  const { version, digest } = runtimePin(installer)
  assert.equal(version, CAPRICORN_VERSION)
  assert.equal(shouldDraft('push', installer + '\n// Documentation only', installer), false)
  assert.equal(shouldDraft('push', installer, installer.replace(version, '0.0.0')), true)
  assert.equal(shouldDraft('push', installer, installer.replace(digest, 'a'.repeat(64))), true)
  assert.equal(shouldDraft('workflow_dispatch', installer), true)
  assert.throws(() => shouldDraft('pull_request', installer, installer))
  assert.throws(() => shouldDraft('push', installer))
  assert.throws(() => shouldDraft('push', installer.replace(digest, 'broken'), installer))
})

test('version allocation considers unpublished drafts and git tags but ignores desktop releases', () => {
  const tags = ['v64.0.0', 'mf-vscode-v0.0.9', 'mf-vscode-v0.0.10', 'mf-vscode-v9.1.0-rc.1']
  const releases = [{ tag: 'mf-vscode-v0.0.11', target: 'older', draft: true, assets: [] }]
  assert.deepEqual(planVersion('0.0.4', 'patch', 'new', [], []), {
    version: '0.0.5',
    tag: 'mf-vscode-v0.0.5',
    action: 'create',
  })
  assert.equal(planVersion('0.0.4', 'patch', 'new', tags, []).version, '0.0.11')
  assert.equal(planVersion('0.0.4', 'patch', 'new', tags, releases).version, '0.0.12')
  assert.equal(planVersion('0.0.4', 'minor', 'new', tags, releases).version, '0.1.0')
  assert.equal(planVersion('0.0.4', 'major', 'new', tags, releases).version, '1.0.0')
  assert.equal(planVersion('0.1.2', 'patch', 'new', tags, releases).version, '0.1.3')
  assert.throws(() => planVersion('0.0.4', 'prepatch', 'new', tags, releases))
  for (const value of ['v1.2.3', '1.02.3', '1.0.0-a', '1.0.0+abc', '1.2.3\nother=1', '../1.0.0']) {
    assert.throws(() => stableVersion(value))
  }
})

test('a repeated commit skips existing builds and can resume an incomplete draft at its original version', () => {
  const release = { tag: 'mf-vscode-v0.0.5', target: 'head', draft: true, assets: ['notes.txt'] }
  const plan = (item: typeof release) =>
    planVersion('0.0.4', 'minor', 'head', ['mf-vscode-v0.0.6'], [item])
  assert.deepEqual(plan(release), { action: 'resume', tag: release.tag, version: '0.0.5' })
  assert.equal(plan({ ...release, assets: ['markflowy-vscode-0.0.5.vsix'] }).action, 'skip')
  assert.equal(plan({ ...release, draft: false }).action, 'skip')
  assert.equal(plan({ ...release, tag: 'v1.0.0' }).action, 'create')
})

test('license collection covers the actual bundled packages, leaving Capricorn to its own notices', () => {
  assert.deepEqual(
    dependencyRoots([
      'src/webview.ts',
      '../../.private-runtime/node_modules/@drl990114/capricorn-runtime/dist/index.js',
      '../../node_modules/react/index.js',
      '../../node_modules/react/cjs/react.production.js',
      '../../node_modules/react-dom/node_modules/scheduler/index.js',
      '..\\..\\node_modules\\@lezer\\markdown\\dist\\index.js',
    ]),
    ['@lezer/markdown', 'react', 'react-dom/node_modules/scheduler'].map((name) =>
      resolve(extensionRoot, '../../node_modules', name),
    ),
  )
})

test('notices include the different license filenames used by Webview components', async () => {
  const packages = ['clsx', 'tailwind-merge', 'lucide-react', '@tanstack/react-virtual']
  const notices = await thirdPartyNotices(
    packages.map((name) => '../../node_modules/' + name + '/index.js'),
  )
  for (const name of packages) assert.ok(notices.includes(name + '@'))
})
