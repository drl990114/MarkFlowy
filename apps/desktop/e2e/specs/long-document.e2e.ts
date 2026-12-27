import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { $, browser } from '@wdio/globals'
import { editor, fixture, installChecks, openFile, save, selectTab, shortcut, switchMode, waitState } from '../helpers'

async function waitForSection(title: string, checkOutline: boolean) {
  // A virtualized heading can be mounted outside the viewport. Require the
  // same visible target on consecutive polls through the layout update.
  let previous = false
  await browser.waitUntil(async () => {
    const visible = await browser.execute((selector, target, checkActive) => {
      const pane = document.querySelector(selector)
      const viewport = pane?.closest('[data-overlayscrollbars-viewport]')?.getBoundingClientRect()
      const heading = Array.from(pane?.querySelectorAll('h1') ?? [])
        .find((node) => node.textContent?.trim() === target)?.getBoundingClientRect()
      if (!viewport || !heading?.height || heading.top < viewport.top || heading.bottom > viewport.bottom)
        return false
      const active = document.querySelector('[data-mf-dock-side="right"] [aria-current="location"] .toc-link__title')
      return !checkActive || active?.textContent?.trim() === target
    }, editor, title, checkOutline)
    const settled = visible && previous
    previous = visible
    return settled
  }, { timeoutMsg: `Expected ${title} in the viewport${checkOutline ? ' and highlighted in the outline' : ''}` })
}

async function jumpTo(title: string) {
  const link = await $(`//*[@data-mf-dock-side="right"]//a[.//span[normalize-space(.)="${title}"]]`)
  await link.waitForExist()
  await link.scrollIntoView({ block: 'center' })
  await link.click()
  await waitForSection(title, true)
}

async function paragraphOffset(text: string) {
  return browser.execute((selector, target) => {
    const pane = document.querySelector(selector)
    const viewport = pane?.closest('[data-overlayscrollbars-viewport]')?.getBoundingClientRect()
    const line = Array.from(pane?.querySelectorAll('[data-cap-leaf]') ?? [])
      .find((node) => node.textContent === target)?.getBoundingClientRect()
    if (!viewport || !line?.height || line.top < viewport.top || line.bottom > viewport.bottom)
      return null
    return line.top - viewport.top
  }, editor, text)
}

describe('long document navigation', () => {
  installChecks()
  it('restores the reading position across tabs and reopen and follows outline jumps in edit and preview', async () => {
    const markdown = Array.from({ length: 20 }, (_, section) => [
      `# Section ${section + 1}`,
      ...Array.from({ length: 30 }, (_line, line) => `Entry ${section}-${line} İstanbul and العربية`),
    ].join('\n\n')).join('\n\n')
    const path = await fixture('long-document', markdown)
    const original = await openFile(path, markdown, 'Section 1')
    assert.ok(original.fileId)
    const outline = await $('button[aria-label="Table of Contents"]')
    if (await outline.getAttribute('aria-pressed') !== 'true') await outline.click()
    await jumpTo('Section 15')

    await openFile(await fixture('other', 'Other document'), 'Other document')
    await selectTab(original.fileId)
    await waitState(path, { active: true, ready: true, dirty: false, contentSha256: original.contentSha256 })
    await waitForSection('Section 15', false)

    const target = 'Entry 14-2 İstanbul and العربية'
    const paragraph = await $(`//*[@data-editor-active="true"]//*[@data-cap-leaf][.="${target}"]`)
    await paragraph.click({ x: 0, y: 0 })
    await browser.keys('x')
    await waitState(path, { dirty: true })
    const edited = await paragraph.getText()
    assert.equal(edited.replace('x', ''), target)
    const saved = markdown.replace(target, edited)
    await save(path, saved)
    await waitForSection('Section 15', true)
    const before = await paragraphOffset(edited)
    assert.notEqual(before, null)
    await shortcut('w')
    await waitState(path, { open: false })
    await openFile(path, saved, edited)
    await waitForSection('Section 15', true)
    const after = await paragraphOffset(edited)
    assert.ok(before !== null && after !== null && Math.abs(after - before) < 8,
      `Edited paragraph moved from ${before} to ${after} after reopen`)
    await switchMode('preview', path)
    await jumpTo('Section 5')
    assert.equal(await readFile(path, 'utf8'), saved)
  })
})
