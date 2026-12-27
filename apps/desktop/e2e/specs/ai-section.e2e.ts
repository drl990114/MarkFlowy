import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { $, browser } from '@wdio/globals'
import { editor, fixture, installChecks, openFile, root, sha256, waitState } from '../helpers'

async function chooseSection(title: string) {
  const attachment = await $('form button[title*="section-test.md"]')
  await attachment.waitForDisplayed()
  await attachment.click()
  const section = await $(`//button[.//span[normalize-space(.)="${title}"]]`)
  await section.waitForDisplayed()
  await section.click()
  await browser.waitUntil(async () => (await attachment.getAttribute('title'))?.includes(`${title} · ≈`) === true,
    { timeoutMsg: `Missing context preview for ${title}` })
}

describe('AI section attachment', () => {
  installChecks()
  it('blocks a stale duplicate heading until the renamed section is reselected', async () => {
    const original = '## Plan\n\nPUBLIC_A\n\n## Plan\n\nPRIVATE_B'
    const path = await fixture('section-test', original)
    const requests = () => readFile(join(root, 'chat.jsonl'), 'utf8')
    await openFile(path, original, 'PUBLIC_A')
    const ask = await $('button[aria-label="Chat AI"]')
    if (await ask.getAttribute('aria-pressed') !== 'true') await ask.click()
    const input = await $('textarea[placeholder^="Ask anything"]')
    await input.waitForEnabled()
    await $('button[aria-label="Add active file"]').click()
    await chooseSection('Plan')

    const heading = await $(`${editor} h2 [data-cap-leaf]`)
    await heading.click({ x: 0, y: 0 })
    await browser.keys('x')
    await waitState(path, { dirty: true })
    const renamed = await heading.getText()
    assert.notEqual(renamed, 'Plan')
    assert.equal(renamed.replace('x', ''), 'Plan')
    await waitState(path, { contentSha256: sha256(original.replace('Plan', renamed)) })
    assert.equal(await readFile(path, 'utf8'), original)

    await input.setValue('Review selected section')
    const send = await $('form button[type="submit"]')
    await send.waitForEnabled()
    await send.click()
    const warning = await $('form [role="alert"]')
    await browser.waitUntil(async () => !!(await requests()) || await warning.isDisplayed())
    assert.equal(await requests(), '', 'A stale section reached the provider')
    assert.equal(await warning.getText(), 'Section changed. Select it again.')
    assert.equal(await input.getValue(), 'Review selected section')

    await chooseSection(renamed)
    await warning.waitForDisplayed({ reverse: true })
    await send.waitForEnabled()
    await send.click()
    await browser.waitUntil(() => browser.execute(() =>
      document.querySelector('[data-mf-dock-panel="ai"]')?.textContent?.includes('Local QA response') === true,
    ))
    const bodies = (await requests()).trim().split('\n')
    assert.equal(bodies.length, 1)
    assert.doesNotMatch(bodies[0], /PRIVATE_B/)
    const { messages } = JSON.parse(bodies[0])
    assert.ok(messages.some((message: { role: string; content: string }) =>
      message.role === 'user' && message.content.includes(`## ${renamed}\n\nPUBLIC_A`)))
  })
})
