import { appendFile, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseUpdateLog } from './update-log.mjs'

export function checkUpdateLog(tag, version, markdown) {
  if (tag !== 'v' + version) throw new Error('Release tag does not match tauri.conf.json')
  const notes = parseUpdateLog(markdown).get(tag)
  if (!notes) throw new Error('Missing or empty UPDATE_LOG.md section for ' + tag)
  // @tauri-release/cli trims each line before joining the selected section.
  return notes.split('\n').map((line) => line.trim()).join('\n')
}

export function verifyManifest(tag, notes, manifest) {
  if (manifest.version !== tag || !manifest.notes || manifest.notes !== notes) {
    throw new Error('install.json must contain the version and UPDATE_LOG.md notes for ' + tag)
  }
}

export async function prepareRelease(tag, env) {
  const response = await fetch(
    `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/releases/tags/${encodeURIComponent(tag)}`,
    { headers: { Authorization: 'Bearer ' + env.GITHUB_TOKEN }, signal: AbortSignal.timeout(15000) },
  )
  // Empty inputs tell action-gh-release to retain existing notes, title and publication status.
  if (response.ok) return 'existing=true\n'
  if (response.status !== 404) throw new Error('Cannot check existing release: ' + response.status)
  return 'existing=false\n'
}

async function main() {
  const tag = process.env.GITHUB_REF_NAME
  const { version } = JSON.parse(await readFile('apps/desktop/src-tauri/tauri.conf.json', 'utf8'))
  const notes = checkUpdateLog(tag, version, await readFile('apps/desktop/UPDATE_LOG.md', 'utf8'))
  if (process.argv[2] === 'prepare') {
    await appendFile(process.env.GITHUB_OUTPUT, await prepareRelease(tag, process.env))
  } else if (process.argv[2] === 'verify') {
    verifyManifest(tag, notes, JSON.parse(await readFile('apps/desktop/updater/install.json', 'utf8')))
  } else {
    throw new Error('Expected prepare or verify')
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
