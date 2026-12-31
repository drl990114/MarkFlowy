import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import glob from 'fast-glob'
import yaml from 'yaml'
import { checkUpdateLog, prepareRelease, verifyManifest } from './release-notes.mjs'
import { parseUpdateLog } from './update-log.mjs'

const execFileAsync = promisify(execFile)
const workflow = async (name) =>
  yaml.parse(await readFile(new URL(`../.github/workflows/${name}.yml`, import.meta.url), 'utf8'))
const release = await workflow('tauri-release')
const quality = await workflow('test-ci')

test('website sections and updater verification agree with the installed desktop parser', async () => {
  const cwd = path.join(import.meta.dirname, '../apps/desktop')
  const log = await readFile(path.join(cwd, 'UPDATE_LOG.md'), 'utf8')
  const tags = [...parseUpdateLog(log).keys()]
  assert.ok(tags.length > 0)
  const { stdout } = await execFileAsync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import updatelog from '../../node_modules/@tauri-release/cli/dist/updatelog.mjs'
       console.log(JSON.stringify(process.argv.slice(1).map(tag => updatelog(tag).content)))`,
      ...tags,
    ],
    { cwd },
  )
  assert.deepEqual(
    JSON.parse(stdout),
    tags.map((tag) => checkUpdateLog(tag, tag.slice(1), log)),
  )
})

test('update metadata must exactly match the tag and its non-empty update log section', () => {
  const log = '## v1.2.3\r\n  English\r\n\r\n---\r\n中文\r\n## v1.2.2\r\nEarlier'
  const tag = 'v1.2.3'
  const notes = checkUpdateLog(tag, '1.2.3', log)
  assert.equal(notes, 'English\n\n---\n中文')
  assert.throws(() => checkUpdateLog(tag, '1.2.4', log), /tauri.conf.json/)
  for (const invalid of ['## v1.2.30\nOther', '## v1.2.3\n  ', log + '\n## v1.2.3\nMore']) {
    assert.throws(() => checkUpdateLog(tag, '1.2.3', invalid), /UPDATE_LOG.md/)
  }
  verifyManifest(tag, notes, { version: tag, notes })
  for (const data of [{ version: 'v1.2.2', notes }, { version: tag }, { version: tag, notes: 'FAQ' }]) {
    assert.throws(() => verifyManifest(tag, notes, data), /install.json/)
  }
})

test('release reruns keep manual edits and only a confirmed missing release gets new notes', async (t) => {
  const env = { GITHUB_API_URL: 'https://api.example.test', GITHUB_REPOSITORY: 'example/project' }
  let status = 200
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, 'https://api.example.test/repos/example/project/releases/tags/v1.2.3')
    return new Response(null, { status })
  })
  assert.equal(await prepareRelease('v1.2.3', env), 'existing=true\n')
  status = 403
  await assert.rejects(prepareRelease('v1.2.3', env), /403/)
  status = 404
  assert.equal(await prepareRelease('v1.2.3', env), 'existing=false\n')
})

test('commit notes retry offline and cover direct commits since the last reachable stable tag', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'release-range-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const cliff = path.join(cwd, 'git-cliff')
  await writeFile(
    cliff,
    `#!/usr/bin/env bash
if [[ "$1" != --offline ]]; then echo "partial output"; exit 1; fi
echo "**Full Changelog** $PREVIOUS_TAG \${!#}"
`,
    { mode: 0o755 },
  )
  const generate = async () => {
    const { stdout } = await execFileAsync(
      'bash',
      [path.join(import.meta.dirname, 'commit-notes.sh'), 'changes.md'],
      {
        cwd,
        env: { ...process.env, GIT_CLIFF_BIN: cliff, GITHUB_REPOSITORY: 'example/project' },
      },
    )
    assert.match(stdout, /offline/)
    return readFile(path.join(cwd, 'changes.md'), 'utf8')
  }
  const git = (...args) => execFileAsync('git', args, { cwd })
  const commit = (subject) =>
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=test@example.org',
      'commit',
      '--no-gpg-sign',
      '--allow-empty',
      '-m',
      subject,
    )
  await git('init', '-q')
  await commit('feat: initial')
  // The initial release must omit the range argument altogether.
  assert.equal(await generate(), '**Full Changelog**  example/project\n')
  await git('tag', 'v1.2.2')
  await commit('fix: keep this direct commit')
  await git('tag', 'v1.2.3-rc.1')
  await commit('chore: release')
  await git('tag', 'v1.2.3')
  await git('tag', 'v9.0.0')
  assert.equal(await generate(), '**Full Changelog** v1.2.2 v1.2.2..HEAD\n')
  await writeFile(cliff, '#!/usr/bin/env bash\nexit 1\n')
  await assert.rejects(generate())
})

test('only a new release gets commit notes and FAQ, and updater verification gates both uploads', async (t) => {
  const steps = release.jobs.release.steps
  const step = (name) => steps.find((entry) => entry.name === name)
  const checkout = steps.find((entry) => entry.uses?.startsWith('actions/checkout@'))
  const notes = step('Generate commit notes')
  const faq = step('Append the update log link and installation FAQ')
  const create = step('Create Release')
  assert.equal(checkout.with['fetch-depth'], 0)
  assert.ok(steps.indexOf(checkout) < steps.indexOf(notes))
  assert.ok(steps.indexOf(notes) < steps.indexOf(step('Download x86_64 artifacts')))
  assert.equal(notes.run, 'bash scripts/commit-notes.sh release.txt')
  assert.equal(notes.if, "steps.notes.outputs.existing == 'false'")
  assert.equal(faq.if, notes.if)
  assert.match(create.with.body_path, /existing == 'false'.*release.txt.*\|\| ''/)
  assert.match(create.with.prerelease, /existing == 'false'.*'true'.*\|\| ''/)
  assert.equal(create.with.generate_release_notes, undefined)
  const cwd = await mkdtemp(path.join(tmpdir(), 'release-body-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const bodyPath = path.join(cwd, 'release.txt')
  await writeFile(bodyPath, '## Features\n- Direct commit\n')
  await execFileAsync('bash', ['-e', '-c', faq.run], {
    cwd,
    env: { ...process.env, GITHUB_REPOSITORY: 'example/project', GITHUB_REF_NAME: 'v1.2.3' },
  })
  const body = await readFile(bodyPath, 'utf8')
  assert.match(body, /^## Features\n- Direct commit/)
  assert.match(body, /blob\/v1.2.3\/apps\/desktop\/UPDATE_LOG.md/)
  assert.equal(body.match(/<summary> FAQ/g)?.length, 1)
  const verify = steps.findIndex((entry) => entry.run === 'node scripts/release-notes.mjs verify')
  assert.ok(verify > steps.indexOf(step('Updater JSON')))
  const upload = step('Upload Additional File to Same Release')
  assert.ok(verify < steps.indexOf(upload) && verify < steps.indexOf(step('Deploy install.json')))
  assert.deepEqual(Object.keys(upload.with).sort(), ['fail_on_unmatched_files', 'files', 'tag_name'])
})

function prerequisites(jobs, id, visiting = new Set()) {
  assert.ok(jobs[id], `Unknown prerequisite job: ${id}`)
  assert.ok(!visiting.has(id), `Circular job dependency: ${id}`)
  const seen = new Set([...visiting, id])
  const direct = [jobs[id].needs ?? []].flat()
  return new Set(
    direct.flatMap((dependency) => [dependency, ...prerequisites(jobs, dependency, seen)]),
  )
}

test('every release build and publication depends on the shared quality gate', () => {
  assert.equal(release.jobs.quality.uses, './.github/workflows/test-ci.yml')
  assert.ok(release.jobs.quality.secrets.CAPRICORN_READ_TOKEN)
  for (const id of ['build', 'build-offline-installer', 'release']) {
    assert.ok(prerequisites(release.jobs, id).has('quality'), `${id} bypasses quality checks`)
    assert.notEqual(release.jobs[id]['continue-on-error'], true, id)
    assert.doesNotMatch(release.jobs[id].if ?? '', /always\(\)/, id)
  }
})

test('the shared gate requires real runtime, type, Rust and content validation', () => {
  assert.equal(quality.on.workflow_call.secrets.CAPRICORN_READ_TOKEN.required, true)
  assert.equal(quality.permissions.contents, 'read')
  const steps = quality.jobs.test.steps
  const commands = steps.filter((step) => step.run).flatMap((step) => step.run.split('\n'))
  for (const command of [
    'yarn install:capricorn-runtime',
    'yarn workspace @markflowy/desktop build:types',
    'yarn workspace @markflowy/desktop test:e2e:types',
    'yarn workspace @markflowy/desktop test:e2e:runner',
    'yarn workspace @markflowy/desktop tauri:build:e2e',
    'yarn workspace @markflowy/desktop test:e2e',
    'yarn workspace @markflowy/web build:types',
    'yarn test',
    'yarn workspace @markflowy/desktop test:capricorn-published',
    'cargo test --workspace --lib --tests --locked',
    'yarn workspace @markflowy/web test:content',
    'yarn test:security-dependencies',
    'yarn test:release-workflows',
    'yarn test:dev-desktop',
    'yarn translate:check',
  ]) {
    assert.ok(commands.includes(command), `Missing release gate: ${command}`)
  }
  for (const step of steps) assert.notEqual(step['continue-on-error'], true, step.name)
  const generation = steps.findIndex((step) => step.run === 'yarn build')
  const verification = steps.findIndex(
    (step) => step.run === 'yarn workspace @markflowy/web test:content',
  )
  assert.ok(generation >= 0 && verification > generation)
})

test('native E2E is a required macOS gate and always retains diagnostics', () => {
  assert.equal(quality.jobs.test['runs-on'], 'macos-latest')
  const steps = quality.jobs.test.steps
  const frontend = steps.findIndex((step) => step.run === 'yarn build')
  const native = steps.findIndex(
    (step) => step.run === 'yarn workspace @markflowy/desktop tauri:build:e2e',
  )
  const execution = steps.findIndex(
    (step) => step.run === 'yarn workspace @markflowy/desktop test:e2e',
  )
  assert.ok(frontend >= 0 && native > frontend && execution > native)
  for (const step of [steps[native], steps[execution]]) {
    assert.equal(step.if, undefined, 'Native E2E must not be optional on a passing CI run')
    assert.equal(step['continue-on-error'], undefined)
  }
  assert.equal(steps[execution]['timeout-minutes'], 20)
  const artifact = steps.find((step) => step.uses === 'actions/upload-artifact@v4')
  assert.equal(artifact.if, 'always()')
  assert.equal(artifact.with.path, 'apps/desktop/e2e/reports/')
  assert.equal(artifact.with['retention-days'], 7)
  assert.ok(steps.indexOf(artifact) > execution)
})

test('Intel macOS packages build on Intel runners', async () => {
  for (const name of ['tauri-release', 'test-bundle', 'nodejs']) {
    const { build } = (await workflow(name)).jobs
    const intel = build.strategy.matrix.include.find(
      (entry) => entry.target === 'x86_64-apple-darwin',
    )
    assert.equal(build['runs-on'], '${{ matrix.os }}', name)
    assert.equal(intel?.os, 'macos-26-intel', name)
  }
})

test('Linux packages forward selected files and recommend the Zenity dialog fallback', async () => {
  const configUrl = new URL('../apps/desktop/src-tauri/tauri.conf.json', import.meta.url)
  const { bundle } = JSON.parse(await readFile(configUrl, 'utf8'))

  for (const format of ['deb', 'rpm']) {
    const { desktopTemplate, recommends } = bundle.linux[format]
    assert.ok(desktopTemplate, `${format} is missing its desktop template`)
    const template = await readFile(new URL(desktopTemplate, configUrl), 'utf8')
    assert.match(template, /^Exec=.* %[FU](?:\s|$)/m, `${format} must forward selected files`)
    assert.ok(recommends?.includes('zenity'), `${format} must recommend Zenity`)
  }
})

test('all release packages retain matching signatures through collection and publication', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'markflowy-release-artifacts-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const version = '1.2.3'
  const withSignatures = (assets) =>
    assets.flatMap(([source, destination]) => [
      [source, destination],
      [`${source}.sig`, `${destination}.sig`],
    ])
  const cases = [
    {
      build: 'linux',
      arch: 'x86_64',
      job: 'build',
      uploadIf: "matrix.os == 'ubuntu-22.04'",
      download: 'Download x86_64 artifacts',
      fixtures: withSignatures([
        ['deb/MarkFlowy_1.2.3_amd64.deb', 'MarkFlowy_v1.2.3_amd64.deb'],
        ['rpm/MarkFlowy-1.2.3-1.x86_64.rpm', 'MarkFlowy-1.2.3-1.x86_64.rpm'],
        ['appimage/MarkFlowy_1.2.3_amd64.AppImage', 'MarkFlowy_v1.2.3_amd64.AppImage'],
      ]),
    },
    ...[
      ['x86_64', 'x64', 'Download x86_64 artifacts'],
      ['aarch64', 'aarch64', 'Download aarch64 artifacts'],
    ].map(([arch, filenameArch, download]) => ({
      build: 'macos',
      arch,
      job: 'build',
      uploadIf: `matrix.target == '${arch}-apple-darwin'`,
      download,
      fixtures: [
        [`dmg/MarkFlowy_1.2.3_${filenameArch}.dmg`, `MarkFlowy_v1.2.3_${filenameArch}.dmg`],
        ...withSignatures([['macos/MarkFlowy.app.tar.gz', `MarkFlowy_${filenameArch}.app.tar.gz`]]),
      ],
    })),
    {
      build: 'windows',
      arch: 'x86_64',
      job: 'build',
      uploadIf: "matrix.os == 'windows-latest'",
      download: 'Download x86_64 artifacts',
      fixtures: [
        ...withSignatures([
          ['msi/MarkFlowy_1.2.3_x64_en-US.msi', 'MarkFlowy_v1.2.3_x64.msi'],
          ['nsis/MarkFlowy_1.2.3_x64-setup.exe', 'MarkFlowy_v1.2.3_x64-setup.exe'],
        ]),
        ['portable/MarkFlowy_1.2.3_x64_portable.zip', 'MarkFlowy_v1.2.3_x64_portable.zip'],
      ],
    },
    {
      build: 'windows',
      arch: 'aarch64',
      job: 'build',
      uploadIf: "matrix.os == 'windows-latest'",
      download: 'Download x86_64 artifacts',
      fixtures: [
        ...withSignatures([
          ['msi/MarkFlowy_1.2.3_arm64_en-US.msi', 'MarkFlowy_v1.2.3_arm64.msi'],
          ['nsis/MarkFlowy_1.2.3_arm64-setup.exe', 'MarkFlowy_v1.2.3_arm64-setup.exe'],
        ]),
        ['portable/MarkFlowy_1.2.3_arm64_portable.zip', 'MarkFlowy_v1.2.3_arm64_portable.zip'],
      ],
    },
    {
      build: 'windows-offline-installer',
      arch: 'x86_64',
      job: 'build-offline-installer',
      uploadIf: "matrix.os == 'windows-latest'",
      download: 'Download offline installer artifacts',
      fixtures: withSignatures([
        ['msi/MarkFlowy_1.2.3_x64_en-US.msi', 'MarkFlowy_v1.2.3_offline_installer_x64.msi'],
        ['nsis/MarkFlowy_1.2.3_x64-setup.exe', 'MarkFlowy_v1.2.3_offline_installer_x64-setup.exe'],
      ]),
    },
  ]

  const steps = release.jobs.release.steps
  for (const scenario of cases) {
    const label = `${scenario.build}-${scenario.arch}`
    const buildDirectory = path.join(directory, label)
    const job = release.jobs[scenario.job]
    const matrix = job.strategy.matrix.include.find(
      (entry) => entry.build === scenario.build && entry.arch === scenario.arch,
    )
    assert.ok(matrix, `Missing build matrix entry: ${label}`)
    const bundle = `target/${matrix.target}/release/bundle`
    for (const [source] of scenario.fixtures) {
      const filename = path.join(buildDirectory, bundle, source)
      await mkdir(path.dirname(filename), { recursive: true })
      await writeFile(filename, `fixture:${label}:${source}`)
    }

    const upload = job.steps.find(
      (step) => step.uses === 'actions/upload-artifact@v4' && step.if === scenario.uploadIf,
    )
    assert.ok(upload, `Missing artifact upload: ${label}`)
    const patterns = upload.with.path
      .trim()
      .split('\n')
      .map((pattern) => pattern.replaceAll('${{ matrix.target }}', matrix.target))
    const collected = await glob(patterns, { cwd: buildDirectory })
    assert.deepEqual(
      collected.map((filename) => path.relative(bundle, filename)).sort(),
      scenario.fixtures.map(([source]) => source).sort(),
      `${label} upload must include every package and its updater signature`,
    )

    const download = steps.find((step) => step.name === scenario.download)
    const artifactName = upload.with.name.replaceAll('${{ matrix.target }}', matrix.target)
    assert.ok(path.matchesGlob(artifactName, download.with.pattern), `${label} is not downloaded`)
    for (const filename of collected) {
      const destination = path.join(directory, download.with.path, path.relative(bundle, filename))
      await mkdir(path.dirname(destination), { recursive: true })
      await copyFile(path.join(buildDirectory, filename), destination)
    }
  }
  const rename = steps
    .find((step) => step.name === 'Rename artifacts')
    .run.replaceAll('${{ env.version }}', version)
  await execFileAsync('bash', ['-e', '-c', rename], { cwd: directory })

  const publication = steps.find((step) => step.name === 'Create Release')
  const published = await glob(publication.with.files, { cwd: directory })
  assert.deepEqual(
    published.map((filename) => path.relative('artifacts', filename)).sort(),
    cases.flatMap(({ fixtures }) => fixtures.map(([, destination]) => destination)).sort(),
    'Release assets must preserve adjacent package/signature names after renaming',
  )
  for (const { build, arch, fixtures } of cases) {
    for (const [source, destination] of fixtures) {
      assert.equal(
        await readFile(path.join(directory, 'artifacts', destination), 'utf8'),
        `fixture:${build}-${arch}:${source}`,
        `Published bytes changed for ${destination}`,
      )
    }
  }
})

test('VS Code release runs only on main and checks the installed package before attaching it', async () => {
  const draft = await workflow('vscode-release')
  assert.deepEqual(Object.keys(draft.on).sort(), ['push', 'workflow_dispatch'])
  assert.deepEqual(draft.on.push, {
    branches: ['main'],
    paths: ['scripts/install-capricorn-runtime.mjs'],
  })
  assert.deepEqual(draft.on.workflow_dispatch.inputs.bump.options, ['patch', 'minor', 'major'])
  assert.equal(draft.on.workflow_dispatch.inputs.bump.default, 'patch')
  assert.equal(draft.concurrency.queue, 'max')
  const job = draft.jobs.draft
  assert.match(job.if, /github.ref == 'refs\/heads\/main'/)
  assert.ok(job.steps.every((step) => !step.uses?.includes('upload-artifact')))
  assert.equal(job.steps[0].with['persist-credentials'], false)
  const commands = job.steps.map((step) => step.run).join('\n')
  const checks = [
    'scripts/release.mts',
    'install:capricorn-runtime',
    'typecheck',
    'yarn workspace markflowy test\n',
    'package:vsix',
    'test:vsix',
    'gh release create',
  ]
  let previous = -1
  for (const check of checks) {
    const index = commands.indexOf(check)
    assert.ok(index > previous, 'Missing or misplaced VSIX release step ' + check)
    previous = index
  }
  assert.doesNotMatch(commands, /vsce publish|gh release edit|git push|--clobber/)
  assert.ok(!release.on.push.tags.some((glob) => path.matchesGlob('mf-vscode-v0.0.5', glob)))
})

test('VSIX upload only creates drafts and rechecks an interrupted draft before retrying', async (t) => {
  const { run } = (await workflow('vscode-release')).jobs.draft.steps.at(-1)
  const cwd = await mkdtemp(path.join(tmpdir(), 'mf-vsix-draft-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const asset = 'apps/vscode/dist/markflowy-vscode-0.0.5.vsix'
  await mkdir(path.join(cwd, path.dirname(asset)), { recursive: true })
  await writeFile(path.join(cwd, asset), 'test package')
  const stub = `gh() {
    if [[ "$2" = view ]]; then printf '%s' "$DRAFT_TARGET"; else printf '%s' "$*"; fi
  }`
  const invoke = async (mode, draftTarget = '') => {
    const { stdout } = await execFileAsync('bash', ['-c', stub + '\n' + run], {
      cwd,
      env: {
        MODE: mode,
        VERSION: '0.0.5',
        TAG: 'mf-vscode-v0.0.5',
        CAPRICORN: '0.5.26',
        GITHUB_SHA: 'commit',
        DRAFT_TARGET: draftTarget,
      },
    })
    return stdout
  }
  const created = await invoke('create')
  assert.ok(created.startsWith('release create mf-vscode-v0.0.5 ' + asset + ' '))
  assert.match(created, /--draft --latest=false --target commit/)
  assert.equal(await invoke('resume', 'commit'), 'release upload mf-vscode-v0.0.5 ' + asset)
  await assert.rejects(invoke('resume', 'another-commit'))
  await assert.rejects(invoke('resume'))
  await assert.rejects(invoke('skip'))
})

test('Marketplace publishing is manual and only the final upload receives the PAT', async () => {
  const publish = await workflow('vscode-marketplace')
  const draft = await workflow('vscode-release')
  assert.deepEqual(Object.keys(publish.on), ['workflow_dispatch'])
  assert.deepEqual(publish.concurrency, draft.concurrency)
  const job = publish.jobs.publish
  assert.equal(job.if, draft.jobs.draft.if)
  assert.equal(job.steps[0].with['persist-credentials'], false)
  const upload = job.steps.at(-1)
  assert.deepEqual(upload.env, { VSCE_PAT: '${{ secrets.VSCE_PAT }}' })
  assert.match(upload.run, /vsce publish --packagePath/)
  assert.doesNotMatch(JSON.stringify(job.steps.slice(0, -1)), /VSCE_PAT|vsce publish/)
  assert.doesNotMatch(JSON.stringify(publish), /gh release (edit|create|upload|delete)|git push/)
})

test('Marketplace checks the draft, successful CI, reviewed bytes and extension identity', async (t) => {
  const { run } = (await workflow('vscode-marketplace')).jobs.publish.steps.at(-2)
  const cwd = await mkdtemp(path.join(tmpdir(), 'mf-marketplace-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  await mkdir(path.join(cwd, 'extension'))
  const stub = `gh() {
    case "$1 $2" in
      "release view") printf '%s' "$DRAFT" ;;
      "release download") cp fixture.zip "$RUNNER_TEMP/$5" ;;
      "api "*) printf '%s' "$RUNS" ;;
      *) exit 1 ;;
    esac
  }`
  const sha = 'a'.repeat(40)
  const version = '0.0.6'
  const invoke = async ({ manifest, draft, success = true, checksum } = {}) => {
    const pkg = { name: 'markflowy', publisher: 'rhysdong', version, ...manifest }
    await writeFile(path.join(cwd, 'extension/package.json'), JSON.stringify(pkg))
    await execFileAsync('zip', ['-q', 'fixture.zip', 'extension/package.json'], { cwd })
    const fixture = await readFile(path.join(cwd, 'fixture.zip'))
    const digest = checksum ?? createHash('sha256').update(fixture).digest('hex')
    const release = {
      tagName: 'mf-vscode-v' + version,
      isDraft: true,
      isPrerelease: false,
      targetCommitish: sha,
      assets: [
        {
          name: 'markflowy-vscode-' + version + '.vsix',
          state: 'uploaded',
          size: fixture.length,
          digest: 'sha256:' + digest,
        },
      ],
      ...draft,
    }
    return execFileAsync('bash', ['-c', stub + '\n' + run], {
      cwd,
      env: {
        PATH: process.env.PATH,
        VERSION: version,
        SHA256: digest,
        GITHUB_REPOSITORY: 'drl990114/MarkFlowy',
        RUNNER_TEMP: cwd,
        DRAFT: JSON.stringify(release),
        RUNS: JSON.stringify({
          workflow_runs: success ? [{ head_sha: sha, conclusion: 'success' }] : [],
        }),
      },
    })
  }
  await invoke()
  await assert.rejects(invoke({ draft: { isDraft: false } }))
  await assert.rejects(invoke({ draft: { targetCommitish: 'b'.repeat(40) } }))
  await assert.rejects(invoke({ success: false }))
  await assert.rejects(invoke({ checksum: '0'.repeat(64) }))
  await assert.rejects(invoke({ manifest: { publisher: 'halodong', name: 'markflowy-vscode' } }))
  await assert.rejects(invoke({ manifest: { name: 'markflowy-vscode' } }))
  await assert.rejects(invoke({ manifest: { publisher: 'drl990114' } }))
  await assert.rejects(invoke({ manifest: { version: '0.0.5' } }))
})
