import assert from 'node:assert/strict'
import { $, browser } from '@wdio/globals'
import { Key } from 'webdriverio'
import { cli, fixture, installChecks, openFile, shortcut, visibleContent } from '../helpers'

async function changeScaling(handle: string, key: string) {
  // Switching the driver's target does not focus the native WKWebView.
  await cli('window', 'focus', handle)
  await shortcut(',')
  const search = await $('#setting-search')
  await search.waitForExist()
  assert.equal(await browser.execute(() =>
    getComputedStyle(document.querySelector('[data-mf-settings-surface]')!).animationName), 'none')
  await search.waitForDisplayed()
  await search.setValue('Scaling')
  await $('//nav//button[contains(., "Scaling")]').click()
  const thumb = await $('[data-setting-key="webview_zoom"] [role="slider"]')
  await thumb.scrollIntoView({ block: 'center' })
  await thumb.click()
  await browser.keys(key)
}

async function expectScaling(handle: string, originalWidth: number, zoom: number) {
  await browser.switchToWindow(handle)
  // Checking only the saved setting would miss a webview that never applied it.
  await browser.waitUntil(() => browser.execute(async (width, expected) => {
    const settings = await window.__TAURI__.core.invoke<{ webview_zoom: string }>('get_app_conf')
    return Number(settings.webview_zoom) === expected && Math.abs(window.innerWidth - width / expected) <= 1
  }, originalWidth, zoom), { timeoutMsg: `The ${handle} webview did not apply ${zoom} scaling` })
  assert.deepEqual(await browser.execute(() => window.__MARKFLOWY_E2E__?.errors), [])
}

describe('shared scaling', () => {
  installChecks()
  it('rescales both viewports when changing settings in either window', async () => {
    const text = 'Main zoom document'
    await openFile(await fixture('zoom-main', text), text)
    const mainWidth = await browser.execute(() => window.innerWidth)
    const otherText = 'Second zoom document'
    const path = await fixture('zoom-other', otherText)
    const other = await browser.execute((file) =>
      window.__TAURI__.core.invoke<string>('create_new_window', { path: file }), path)
    assert.notEqual(other, 'main')
    await browser.switchToWindow(other)
    await visibleContent(otherText)
    const otherWidth = await browser.execute(() => window.innerWidth)

    await changeScaling(other, Key.ArrowRight)
    await expectScaling(other, otherWidth, 1.1)
    await expectScaling('main', mainWidth, 1.1)
    await changeScaling('main', Key.ArrowLeft)
    await expectScaling('main', mainWidth, 1)
    await expectScaling(other, otherWidth, 1)
    await browser.switchToWindow('main')
  })
})
