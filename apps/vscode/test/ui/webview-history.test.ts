// @vitest-environment happy-dom
import type { CapricornEditorSession } from '@drl990114/capricorn-runtime'
import { createCapricornRuntime } from '@drl990114/capricorn-runtime'
import { act, fireEvent, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { HostMessage, Snapshot, ViewMessage } from '../../src/document.ts'
import { readEditorSettings } from '../../src/editor-settings.ts'

vi.mock('@drl990114/capricorn-runtime', { spy: true })

it('preserves the mounted editor and insertion point across VS Code undo and redo', async () => {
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
  let version = 0
  const snapshot = (text: string, history?: Snapshot['history']) =>
    send({ type: 'snapshot', text, version: ++version, eol: '\n', history })
  try {
    await import('../../src/webview.ts')
    await waitFor(() => expect(postMessage).toHaveBeenCalledWith({ type: 'ready' }))
    await send({ type: 'settings', settings: readEditorSettings(new Map(), 'en') })
    await snapshot('word')
    const editor: CapricornEditorSession = vi.mocked(createCapricornRuntime).mock.results[0].value
    const replace = vi.spyOn(editor, 'setMarkdown')
    const input = document.querySelector('textarea[data-cap-input]')!
    const controls = within(document.getElementById('mf-controls')!)
    const insert = (text: string) => act(async () => editor.commands.insertText(text))
    await act(async () => editor.focus())
    await insert('a')
    await snapshot('aword')
    await insert('b')
    expect(editor.getMarkdown()).toBe('abword')
    postMessage.mockClear()
    fireEvent.keyDown(input, { key: 'z', code: 'KeyZ', metaKey: true })
    expect(postMessage).not.toHaveBeenCalled()
    await snapshot('abword')
    expect(postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'undo' })
    await snapshot('aword', 'undo')
    expect(editor.getMarkdown()).toBe('aword')
    await act(async () => {
      fireEvent.click(controls.getByRole('button', { name: 'Redo' }))
    })
    await snapshot('abword', 'redo')
    expect(editor.getMarkdown()).toBe('abword')
    await snapshot('aword', 'undo')
    expect(postMessage.mock.calls).toEqual([[{ type: 'undo' }], [{ type: 'redo' }]])
    expect(replace).not.toHaveBeenCalled()
    expect(document.querySelector('textarea[data-cap-input]')).toBe(input)
    expect(document.activeElement).toBe(input)
    await insert('!')
    expect(editor.getMarkdown()).toBe('a!word')
    await snapshot('a!word')
    await snapshot('source edit', 'undo')
    expect(replace).toHaveBeenCalledExactlyOnceWith('source edit')
    expect(editor.getMarkdown()).toBe('source edit')
    expect(postMessage).toHaveBeenCalledTimes(3)

    // While VS Code applies the first edit, Enter and the next input become
    // one WorkspaceEdit, but remain separate entries in Capricorn's history.
    const body = '---\ntitle: Test\n---\n\n' + 'Paragraph\n\n'.repeat(205) + 'Tail'
    await snapshot(body)
    await act(async () => {
      editor.focus()
      editor.execute('moveToEndOfDocument')
    })
    replace.mockClear()
    postMessage.mockClear()
    await insert('a')
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', keyCode: 13 })
    })
    await insert('字')
    const first = body + 'a'
    const second = first + '\n\n字'
    expect(editor.getMarkdown()).toBe(second)
    expect(postMessage).toHaveBeenCalledTimes(1)
    await snapshot(first)
    expect(postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'edit', start: first.length, text: '\n\n字' }),
    )
    await snapshot(second)
    await snapshot(first, 'undo')
    expect(editor.getMarkdown()).toBe(first)
    expect(replace).not.toHaveBeenCalled()
    await snapshot(second, 'redo')
    expect(editor.getMarkdown()).toBe(second)
    await snapshot(first, 'undo')
    expect(replace).not.toHaveBeenCalled()
    expect(postMessage).toHaveBeenCalledTimes(2)
    expect(document.activeElement).toBe(input)
    await insert('!')
    expect(editor.getMarkdown()).toBe(first + '!')
  } finally {
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'))
    })
    document.body.replaceChildren()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
}, 15000)
