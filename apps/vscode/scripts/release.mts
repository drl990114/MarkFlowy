import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import semver from 'semver'

const prefix = 'mf-vscode-v'
const installer = 'scripts/install-capricorn-runtime.mjs'

function isStable(value: string) {
  return /^\d+\.\d+\.\d+$/.test(value) && semver.valid(value) === value
}

export function stableVersion(value: string): string {
  if (!isStable(value)) {
    throw new Error('Expected a stable extension version, got ' + value)
  }
  return value
}

// Keep draft assets and direct download links stable across Marketplace name changes.
export function vsixFilename(version: string) {
  return `markflowy-vscode-${stableVersion(version)}.vsix`
}

export function runtimePin(source: string) {
  const version = /^const CAPRICORN_VERSION = ['"]([^'"]+)['"]/m.exec(source)?.[1]
  const digest = /^const CAPRICORN_SHA256 = ['"]([0-9a-f]{64})['"]/m.exec(source)?.[1]
  if (!version || semver.valid(version) !== version || !digest) {
    throw new Error('Cannot read the pinned Capricorn version and SHA-256')
  }
  return { version, digest }
}

export function shouldDraft(event: string, current: string, previous?: string) {
  const pin = runtimePin(current)
  if (event === 'workflow_dispatch') return true
  if (event !== 'push' || !previous) throw new Error('Expected a main push or a manual dispatch')
  const before = runtimePin(previous)
  return before.version !== pin.version || before.digest !== pin.digest
}

interface Release {
  tag: string
  target: string
  draft: boolean
  assets: string[]
}

export function planVersion(
  base: string,
  bump: string,
  sha: string,
  tags: string[],
  releases: Release[],
) {
  if (bump !== 'patch' && bump !== 'minor' && bump !== 'major') {
    throw new Error('Unsupported version increment')
  }
  const forCommit = new Map(
    releases.filter((item) => item.target === sha).map((item) => [item.tag, item]),
  )
  let latest = stableVersion(base)
  // Drafts may have no git tag yet. Reserve their versions as well as existing tags.
  for (const tag of [...tags, ...releases.map((item) => item.tag)]) {
    if (!tag.startsWith(prefix)) continue
    const version = tag.slice(prefix.length)
    if (!isStable(version)) continue
    if (semver.gt(version, latest)) latest = version
    const existing = forCommit.get(tag)
    if (!existing) continue
    if (!existing.draft || existing.assets.includes(vsixFilename(version))) {
      return { action: 'skip', version, tag }
    }
    return { action: 'resume', version, tag }
  }
  const version = stableVersion(semver.inc(latest, bump) ?? '')
  return { action: 'create', version, tag: prefix + version }
}

function run(program: string, ...args: string[]) {
  return execFileSync(program, args, { encoding: 'utf8' }).trim()
}

function prepare() {
  const { GITHUB_EVENT_NAME, GITHUB_SHA, GITHUB_OUTPUT, BEFORE_SHA, BUMP } = process.env
  if (
    !GITHUB_SHA ||
    !GITHUB_OUTPUT ||
    !GITHUB_EVENT_NAME ||
    process.env.GITHUB_REF !== 'refs/heads/main'
  ) {
    throw new Error('Run this step on main in GitHub Actions')
  }
  if (run('git', 'rev-parse', 'HEAD') !== GITHUB_SHA) throw new Error('Unexpected checkout')
  const current = readFileSync(installer, 'utf8')
  const previous =
    GITHUB_EVENT_NAME === 'push' && BEFORE_SHA
      ? run('git', 'show', BEFORE_SHA + ':' + installer)
      : undefined
  if (!shouldDraft(GITHUB_EVENT_NAME, current, previous)) {
    console.log('The Capricorn runtime pin is unchanged.')
    appendFileSync(GITHUB_OUTPUT, 'action=skip\n')
    return
  }

  const tags = run('git', 'tag', '--list', prefix + '*').split('\n')
  const releases = run(
    'gh',
    'api',
    '--paginate',
    'repos/{owner}/{repo}/releases?per_page=100',
    '--jq',
    `.[] | select(.tag_name | startswith("${prefix}")) |
      {tag: .tag_name, target: .target_commitish, draft,
       assets: [.assets[] | select(.state == "uploaded" and .size > 0) | .name]} | @json`,
  )
    .split('\n')
    .filter(Boolean)
    .map((line): Release => JSON.parse(line))
  const { version: base } = JSON.parse(readFileSync('apps/vscode/package.json', 'utf8'))
  const { action, version, tag } = planVersion(base, BUMP || 'patch', GITHUB_SHA, tags, releases)
  console.log(action, tag, 'for', GITHUB_SHA)
  const outputs = { action, version, tag, capricorn: runtimePin(current).version }
  for (const [name, value] of Object.entries(outputs)) {
    appendFileSync(GITHUB_OUTPUT, `${name}=${value}\n`)
  }
}

if (import.meta.main) prepare()
