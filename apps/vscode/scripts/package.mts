import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { CAPRICORN_VERSION } from '../../desktop/capricornRuntimeResolver.ts'
import { bundle, extensionRoot, runtimeRoot } from './bundle.mts'
import { stableVersion } from './release.mts'

export function dependencyRoots(inputs: string[]) {
  const roots = new Set<string>()
  for (const input of inputs) {
    // esbuild reports paths relative to absWorkingDir. Use the innermost package
    // so that different versions of a transitive dependency retain their notices.
    const match = /^(.*\bnode_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input.replaceAll('\\', '/'))
    if (!match) continue
    const dir = resolve(extensionRoot, match[1])
    if (dir !== runtimeRoot) roots.add(dir)
  }
  return [...roots].sort()
}

export async function thirdPartyNotices(inputs: string[]) {
  const notices = [
    'The MarkFlowy source license is in LICENSE.txt. The embedded Capricorn runtime ' +
      CAPRICORN_VERSION +
      ' is proprietary. See CAPRICORN_THIRD_PARTY_LICENSES.txt for its third-party notices.',
  ]
  for (const directory of dependencyRoots(inputs)) {
    const { name, version } = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'))
    // clsx ships "license", and tailwind-merge ships "LICENSE.md".
    const filename = (await readdir(directory)).find((file) =>
      /^license(?:\.(md|txt))?$/i.test(file),
    )
    if (!filename) throw new Error('Missing license for ' + name)
    const license = await readFile(join(directory, filename), 'utf8')
    notices.push(name + '@' + version + '\n' + license.trim())
  }
  return notices.join('\n\n') + '\n'
}

export function marketplaceReadme(source: string) {
  const end = source.indexOf('<!-- maintainer-notes -->')
  if (end < 1) throw new Error('Missing Marketplace README boundary')
  return source.slice(0, end).trimEnd() + '\n'
}

async function packageVsix() {
  const { createVSIX } = await import('@vscode/vsce')
  const manifest = JSON.parse(await readFile(join(extensionRoot, 'package.json'), 'utf8'))
  // Only the staged manifest gets the CI version. Never reuse an earlier build's chunks.
  manifest.version = stableVersion(process.argv[2] ?? manifest.version)
  manifest.icon = 'icon.png'
  const stage = await mkdtemp(join(tmpdir(), 'markflowy-vsix-'))
  try {
    const inputs = await bundle(join(stage, 'dist'))
    for (const name of ['package.nls.json', 'package.nls.zh-cn.json']) {
      await copyFile(join(extensionRoot, name), join(stage, name))
    }
    const readme = await readFile(join(extensionRoot, 'README.md'), 'utf8')
    await writeFile(join(stage, 'README.md'), marketplaceReadme(readme))
    await copyFile(resolve(extensionRoot, '../../public/logo.png'), join(stage, manifest.icon))
    await copyFile(resolve(extensionRoot, '../../LICENSE'), join(stage, 'LICENSE.txt'))
    await copyFile(
      join(runtimeRoot, 'THIRD_PARTY_LICENSES.txt'),
      join(stage, 'CAPRICORN_THIRD_PARTY_LICENSES.txt'),
    )
    await writeFile(join(stage, 'THIRD_PARTY_NOTICES.txt'), await thirdPartyNotices(inputs))
    await writeFile(join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
    await mkdir(join(extensionRoot, 'dist'), { recursive: true })
    const packagePath = join(
      extensionRoot,
      'dist',
      manifest.name + '-' + manifest.version + '.vsix',
    )
    await createVSIX({ cwd: stage, packagePath, dependencies: false })
    console.log(packagePath)
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}

if (import.meta.main) await packageVsix()
