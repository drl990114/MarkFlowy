// @vitest-environment happy-dom
import { act, fireEvent, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import * as runtime from '@drl990114/capricorn-runtime'
import type { HostMessage, ViewMessage } from '../../src/document.ts'
import { readEditorSettings } from '../../src/editor-settings.ts'

vi.mock('@drl990114/capricorn-runtime', { spy: true })

it('runs toolbar edits, outline updates, and live language changes in the pinned editor', async () => {
  const postMessage = vi.fn<(message: ViewMessage) => void>()
  vi.stubGlobal('acquireVsCodeApi', () => ({ postMessage }))
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(300)
  const create = vi.mocked(runtime.createCapricornRuntime)
  document.documentElement.lang = 'en'
  document.body.innerHTML = `<div id="mf-workspace">
    <div id="mf-controls"></div>
    <div id="mf-scroll">
      <div id="status"></div>
      <button id="recover"></button>
      <main id="editor"></main>
    </div>
  </div>`
  const controls = within(document.getElementById('mf-controls')!)
  const settings = { ...readEditorSettings(new Map(), 'en'), showOutline: true }
  const send = (data: HostMessage) =>
    act(async () => {
      window.dispatchEvent(new MessageEvent('message', { data }))
    })
  try {
    await import('../../src/webview.ts')
    await waitFor(() => expect(postMessage).toHaveBeenCalledWith({ type: 'ready' }))
    await send({ type: 'settings', settings })
    await send({ type: 'snapshot', version: 1, text: 'Title\n\n## Section', eol: '\n' })
    const editor = create.mock.results[0].value as runtime.CapricornEditorSession
    const documentNode = document.querySelector<HTMLElement>('[data-cap-content]')!
    expect(documentNode).toBeTruthy()
    expect(documentNode.style.getPropertyValue('--cap-surface-subtle')).toBe(
      'var(--mf-surface-muted)',
    )
    expect(documentNode.style.getPropertyValue('--cap-code-border')).toBe(
      'var(--vscode-contrastBorder, transparent)',
    )
    const jump = vi.spyOn(editor.headings, 'jumpTo')
    fireEvent.click(controls.getByRole('button', { name: 'Section' }))
    expect(jump).toHaveBeenCalledWith(editor.headings.getAll()[0].id, { offset: 12 })
    await expect(jump.mock.results[0].value).resolves.toBe(true)

    const update = vi.spyOn(editor, 'setMarkdown')
    await send({ type: 'settings', settings: { ...settings, language: 'zh-CN', outlineDepth: 1 } })
    expect(controls.getByRole('toolbar', { name: '文字格式' })).toBeTruthy()
    expect(controls.getByRole('navigation', { name: '目录' })).toBeTruthy()
    expect(controls.queryByText('Section')).toBeNull()
    expect(postMessage.mock.calls).toEqual([[{ type: 'ready' }]])
    expect(create).toHaveBeenCalledOnce()
    expect(document.querySelector('[data-cap-content]')).toBe(documentNode)
    expect(update).not.toHaveBeenCalled()

    await act(async () => {
      fireEvent.click(controls.getByRole('button', { name: '标题 1' }))
    })
    expect(editor.getMarkdown()).toBe('# Title\n\n## Section')
    expect(controls.getByRole('button', { name: 'Title' })).toBeTruthy()
    expect(postMessage).toHaveBeenCalledWith({
      type: 'edit',
      version: 1,
      start: 0,
      end: 0,
      text: '# ',
    })
    await send({ type: 'settings', settings: { ...settings, language: 'ja', showToolbar: false } })
    expect(controls.queryByRole('toolbar')).toBeNull()
    expect(controls.getByRole('navigation')).toBeTruthy()
    await send({ type: 'snapshot', version: 2, text: editor.getMarkdown(), eol: '\n' })
    expect(update).not.toHaveBeenCalled()
    await send({ type: 'snapshot', version: 3, text: '# 外部の変更', eol: '\n' })
    expect(controls.getByRole('button', { name: '外部の変更' })).toBeTruthy()
    expect(controls.queryByText('Title')).toBeNull()
    await send({ type: 'snapshot', version: 4, text: '', eol: '\n' })
    const placeholder = () =>
      document.querySelector('[data-cap-placeholder]')?.getAttribute('data-placeholder')
    expect(placeholder()).toBe('「/」でコマンドを表示')
    await send({ type: 'settings', settings: { ...settings, language: 'zh-CN' } })
    expect(placeholder()).toBe('输入 / 使用命令')
    expect(postMessage).toHaveBeenCalledTimes(2)

    await send({ type: 'snapshot', version: 5, text: 'Selected text', eol: '\n' })
    const input = document.querySelector('textarea[data-cap-input]')!
    await act(async () => {
      editor.focus()
      const mac = /Mac/.test(navigator.platform)
      fireEvent.keyDown(input, { key: 'a', code: 'KeyA', keyCode: 65, metaKey: mac, ctrlKey: !mac })
      fireEvent.keyUp(input, { key: 'a', code: 'KeyA' })
    })
    const bold = controls.getByRole('button', { name: '粗体' })
    await act(async () => {
      fireEvent.mouseDown(bold)
      fireEvent.click(bold)
    })
    expect(editor.getMarkdown()).toBe('**Selected text**')
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'edit',
      version: 5,
      start: 0,
      end: 13,
      text: '**Selected text**',
    })
    await send({ type: 'rejected' })
    expect(document.getElementById('status')!.textContent).toContain('文件已在其他地方修改')
    await send({ type: 'settings', settings })
    expect(document.getElementById('status')!.textContent).toContain('document changed elsewhere')
    expect(controls.getByRole('button', { name: 'Bold' }).hasAttribute('disabled')).toBe(true)
    expect(document.getElementById('recover')!.hidden).toBe(false)
    expect(postMessage).toHaveBeenCalledTimes(3)
    fireEvent.click(document.getElementById('recover')!)
    expect(postMessage).toHaveBeenLastCalledWith({
      type: 'recoverDraft',
      text: '**Selected text**',
    })
  } finally {
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'))
    })
    document.body.replaceChildren()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
}, 15000)
