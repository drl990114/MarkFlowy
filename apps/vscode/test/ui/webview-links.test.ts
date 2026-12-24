// @vitest-environment happy-dom
import { createCapricornRuntime, type CapricornEditorSession } from '@drl990114/capricorn-runtime'
import { act, fireEvent, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { HostMessage, ViewMessage } from '../../src/document.ts'
import { readEditorSettings } from '../../src/editor-settings.ts'

vi.mock('@drl990114/capricorn-runtime', { spy: true })

it('follows links once from the document and the link menu without editing Markdown', async () => {
  const postMessage = vi.fn<(message: ViewMessage) => void>()
  vi.stubGlobal('acquireVsCodeApi', () => ({ postMessage }))
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(300)
  document.body.innerHTML = `<div id="mf-controls"></div><div id="mf-scroll">
    <div id="status"></div><button id="recover"></button><main id="editor"></main>
  </div>`
  const send = (data: HostMessage) =>
    act(async () => {
      window.dispatchEvent(new MessageEvent('message', { data }))
    })
  const text = [
    '[Site](https://example.com/path?q=one#two)',
    '[Notes](./notes%20file.md#intro)',
    '[Section](#getting-started)',
    '## Getting started',
  ].join('\n\n')
  const webviewClick = vi.fn()
  try {
    await import('../../src/webview.ts')
    await waitFor(() => expect(postMessage).toHaveBeenCalledWith({ type: 'ready' }))
    await send({ type: 'settings', settings: readEditorSettings(new Map(), 'en') })
    await send({ type: 'snapshot', version: 1, text, eol: '\n' })
    const editor: CapricornEditorSession = vi.mocked(createCapricornRuntime).mock.results[0].value
    const jump = vi.spyOn(editor.headings, 'jumpToAnchor')
    const content = within(document.getElementById('editor')!)
    const site = content.getByRole('link', { name: 'Site' })
    window.addEventListener('click', webviewClick)
    postMessage.mockClear()
    for (const keys of [{}, { metaKey: true }, { ctrlKey: true }]) {
      expect(fireEvent.click(site, keys)).toBe(false)
      expect(postMessage).toHaveBeenCalledExactlyOnceWith({
        type: 'openLink',
        href: 'https://example.com/path?q=one#two',
      })
      postMessage.mockClear()
    }
    expect(webviewClick).not.toHaveBeenCalled()
    const notes = content.getByRole('link', { name: 'Notes' })
    for (const event of [
      new MouseEvent('click', { bubbles: true, cancelable: true }),
      new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }),
    ]) {
      fireEvent(notes.querySelector('span') ?? notes, event)
      expect(event.defaultPrevented).toBe(true)
      expect(postMessage).toHaveBeenCalledExactlyOnceWith({
        type: 'openLink',
        href: './notes%20file.md#intro',
      })
      postMessage.mockClear()
    }

    fireEvent.click(content.getByRole('link', { name: 'Section' }))
    expect(jump).toHaveBeenCalledExactlyOnceWith('#getting-started')
    await expect(jump.mock.results[0].value).resolves.toBe(true)
    await send({ type: 'revealAnchor', fragment: '#getting-started' })
    expect(jump).toHaveBeenCalledTimes(2)
    expect(postMessage).not.toHaveBeenCalled()
    await send({ type: 'revealAnchor', fragment: '#missing' })
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'anchorNotFound' })
    postMessage.mockClear()

    await act(async () => {
      site.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
    })
    const actions = within(document.body).getByRole('group', { name: 'Link actions' })
    expect(within(actions).getByRole('button', { name: 'Edit link' })).toBeTruthy()
    fireEvent.click(within(actions).getByRole('button', { name: 'Open link' }))
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({
      type: 'openLink',
      href: 'https://example.com/path?q=one#two',
    })
    expect(editor.getMarkdown()).toBe(text)
  } finally {
    window.removeEventListener('click', webviewClick)
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'))
    })
    document.body.replaceChildren()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
}, 15000)
