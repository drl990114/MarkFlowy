import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { $ } from '@wdio/globals'
import { fixture, installChecks, openFile, replaceDocument, save, sha256,
  visibleContent, waitState } from '../helpers'

describe('standalone file navigation', () => {
  installChecks()
  it('attaches the containing folder without discarding or duplicating the active draft', async () => {
    const original = await fixture('single', 'On disk')
    const neighbor = await fixture('neighbor', 'Another document')
    const { fileId } = await openFile(original, 'On disk')
    assert.ok(fileId)
    await replaceDocument(original, 'Keep this draft')
    await $('button[aria-label="Open containing folder in sidebar"]').click()
    const sibling = await $('//*[@data-mf-dock-side="left"]//span[normalize-space(.)="neighbor.md"]')
    await sibling.waitForDisplayed()
    await sibling.click()
    await waitState(neighbor, { active: true, ready: true, dirty: false })
    await $('//*[@data-mf-dock-side="left"]//span[normalize-space(.)="single.md"]').click()
    await waitState(original, {
      fileId, active: true, dirty: true, contentSha256: sha256('Keep this draft'),
    })
    await visibleContent('Keep this draft')
    assert.equal(await readFile(original, 'utf8'), 'On disk')
    await save(original, 'Keep this draft')
    assert.equal(await readFile(neighbor, 'utf8'), 'Another document')
  })
})
