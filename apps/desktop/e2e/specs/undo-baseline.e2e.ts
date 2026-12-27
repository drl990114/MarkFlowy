import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fixture, installChecks, openFile, persistedDraft, replaceDocument, sha256,
  shortcut, waitState } from '../helpers'

describe('undo to disk', () => {
  installChecks()
  it('clears the draft indicator when undo returns to the verified disk version', async () => {
    const original = 'Clean baseline'
    const path = await fixture('undo-baseline', original)
    await openFile(path, original)
    await replaceDocument(path, 'Changed')
    await persistedDraft(path, 'Changed')
    await shortcut('z')
    await waitState(path, { dirty: false, conflict: false, contentSha256: sha256(original) })
    await persistedDraft(path, null)
    assert.equal(await readFile(path, 'utf8'), original)
    await shortcut('w')
    await waitState(path, { open: false })
  })
})
