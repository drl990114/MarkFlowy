import assert from 'node:assert/strict'
import test from 'node:test'
import { getReleases, withUpdateNotes } from '../apps/web/utils/githubApi.ts'
import { parseUpdateLog } from './update-log.mjs'

test('only published tags use their own bilingual notes without mutating the GitHub cache', () => {
  const log = parseUpdateLog(
    '# Updates\r\n## v2.0.0\r\nFuture\r\n## v1.1.0\r\n### Changes\r\nNew\r\n---\r\n更新\r\n## v1.0.0\r\n   ',
  )
  const releases = [
    { tag_name: 'v1.1.0', body: 'Commit summary', id: 3 },
    { tag_name: 'v1.0.0', body: 'Older entry', id: 2 },
    { tag_name: 'v0.9.0', body: 'Legacy entry', id: 1 },
  ]
  assert.deepEqual(withUpdateNotes(releases, log), [
    { tag_name: 'v1.1.0', body: '### Changes\nNew\n---\n更新', id: 3 },
    releases[1],
    releases[2],
  ])
  assert.equal(releases[0].body, 'Commit summary')
  assert.deepEqual(withUpdateNotes(releases, parseUpdateLog('')), releases)
})

test('a transient GitHub failure can recover and only successful release lists are cached', async (t) => {
  let attempts = 0
  const releases = [{ id: 1, tag_name: 'v1.0.0', body: 'A release.' }]
  t.mock.method(globalThis, 'fetch', async () => {
    attempts += 1
    return attempts === 1
      ? Response.json({ message: 'Temporary failure' }, { status: 503 })
      : Response.json(releases)
  })
  await assert.rejects(getReleases('website-release-recovery'), /503/)
  assert.deepEqual(await getReleases('website-release-recovery'), releases)
  assert.deepEqual(await getReleases('website-release-recovery'), releases)
  assert.equal(attempts, 2)
})

test('an invalid API payload is rejected instead of cached as release data', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'not a release list' }))
  await assert.rejects(getReleases('website-release-invalid'), /not a list/)
})
