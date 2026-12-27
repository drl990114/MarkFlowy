import assert from 'node:assert/strict'
import { $, browser } from '@wdio/globals'
import { editor, fixture, installChecks, openFile, shortcut, waitState } from '../helpers'

async function chooseLanguage(name: string, bold: string) {
  const select = await $('[data-setting-key="language"] [role="combobox"]')
  await select.waitForExist()
  await select.scrollIntoView({ block: 'center' })
  await select.click()
  await $(`//*[@role="option"][normalize-space(.)="${name}"]`).click()
  await $(`[role="main"] button[aria-label="${bold}"]`).waitForExist()
  const [heading, empty] = name === 'العربية'
    ? ['المخطط', 'لم يُعثر على أسطر عناوين']
    : ['İçindekiler', 'Başlık satırı bulunamadı']
  await browser.waitUntil(() => browser.execute((title, message) => {
    const dock = document.querySelector('[data-mf-dock-side="right"]')
    return dock?.querySelector('[data-slot="dock-toolbar"]')?.getAttribute('aria-label') === title &&
      dock.textContent?.includes(message) === true
  }, heading, empty), { timeoutMsg: 'The open outline did not switch its title and empty state' })
  assert.equal(await browser.execute(() => document.documentElement.lang), name === 'العربية' ? 'ar-EG' : 'tr')
  const directions = await browser.execute(
    (selector) => Array.from(document.querySelectorAll<HTMLElement>(selector), (block) => block.dir),
    `${editor} [data-cap-leaf-block]`,
  )
  assert.deepEqual(directions, ['ltr', 'rtl'])
}

describe('mixed-language document', () => {
  installChecks()
  it('switches the UI without changing paragraph direction or document content', async () => {
    const text = 'İlk satır\n\nمرحبا بالعالم'
    const path = await fixture('mixed-language', text)
    const original = await openFile(path, text, 'İlk satır')
    const outline = await $('button[aria-label="Table of Contents"]')
    if (await outline.getAttribute('aria-pressed') !== 'true') await outline.click()
    await $('[data-mf-dock-side="right"] [data-slot="dock-toolbar"][aria-label="Table of Contents"]').waitForExist()
    await shortcut(',')
    await chooseLanguage('العربية', 'عريض')
    await chooseLanguage('Türkçe', 'Kalın')
    await $('#setting-search').setValue('ilk satır')
    await $('//nav//button[contains(., "İlk satır girintisi")]').waitForDisplayed()
    await $('[data-slot="dialog-close"]').click()
    await waitState(path, { active: true, dirty: false, contentSha256: original.contentSha256 })
  })
})
