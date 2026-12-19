import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runTests, runVSCodeCommand } from '@vscode/test-electron'
import semver from 'semver'
import { extensionRoot } from './bundle.mts'
import { stableVersion } from './release.mts'

const manifest = JSON.parse(await readFile(join(extensionRoot, 'package.json'), 'utf8'))
const version = stableVersion(process.argv[2] ?? manifest.version)
const vsix = join(extensionRoot, 'dist', manifest.name + '-' + version + '.vsix')
const scratch = await mkdtemp(join(tmpdir(), 'markflowy-installed-'))
try {
  const extensions = join(scratch, 'extensions')
  const profile = ['--extensions-dir=' + extensions, '--user-data-dir=' + join(scratch, 'profile')]
  const workspace = join(scratch, 'workspace')
  const runner = join(scratch, 'runner')
  await mkdir(workspace)
  await mkdir(runner)
  // A separate, empty development extension prevents loading the checkout instead of the VSIX.
  await writeFile(
    join(runner, 'package.json'),
    JSON.stringify({
      name: 'vsix-test-runner',
      publisher: 'local',
      version: '0.0.1',
      engines: manifest.engines,
    }),
  )
  const options = {
    version: semver.minVersion(manifest.engines.vscode)!.version,
    cachePath: join(scratch, 'vscode'),
  }
  await runVSCodeCommand([...profile, '--install-extension', vsix], options)
  await runTests({
    ...options,
    extensionDevelopmentPath: runner,
    extensionTestsPath: join(import.meta.dirname, 'installed.cjs'),
    extensionTestsEnv: { MF_EXPECTED_VERSION: version, MF_EXTENSIONS: extensions },
    launchArgs: [workspace, ...profile, '--disable-telemetry'],
  })
} finally {
  await rm(scratch, { recursive: true, force: true })
}
