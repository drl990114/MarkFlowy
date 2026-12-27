import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { $ } from '@wdio/globals'
import { fixture, installChecks, openFile, persistedDraft, replaceDocument, sha256,
  shortcut, waitState } from '../helpers'

describe('undo during a disk conflict', () => {
  installChecks()
  it('keeps a conflicting draft protected even after undo returns to the old text', async () => {
    const original = 'Earlier baseline'
    const path = await fixture('conflict-undo', original)
    await openFile(path, original)
    await replaceDocument(path, 'Changed')
    await writeFile(path, 'Newer disk content')
    await waitState(path, { dirty: true, conflict: true })
    await shortcut('z')
    await persistedDraft(path, original)
    await waitState(path, { dirty: true, conflict: true, contentSha256: sha256(original) })
    assert.equal(await readFile(path, 'utf8'), 'Newer disk content')
    await $('[role="alert"]').$('button=Update').click()
    await waitState(path, { dirty: false, conflict: false, contentSha256: sha256('Newer disk content') })
  })
})
