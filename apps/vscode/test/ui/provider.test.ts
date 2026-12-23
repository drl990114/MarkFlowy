import type { Range, TextDocument, TextDocumentChangeEvent, Uri, WebviewPanel } from 'vscode'
import { expect, it, vi } from 'vitest'
import { MarkFlowyEditor } from '../../src/extension.ts'
import type { HostMessage, ViewMessage } from '../../src/document.ts'

const workspace = vi.hoisted(() => ({
  getConfiguration: vi.fn(),
  onDidChangeConfiguration: vi.fn(),
  onDidChangeTextDocument: vi
    .fn<(listener: (event: TextDocumentChangeEvent) => void) => { dispose: () => void }>()
    .mockReturnValue({ dispose: vi.fn() }),
}))

vi.mock('vscode', () => ({
  workspace,
  env: { language: 'zh-cn' },
  Uri: { joinPath: (uri: string, ...parts: string[]) => [uri, ...parts].join('/') },
  EndOfLine: { CRLF: 2 },
  TextDocumentChangeReason: { Undo: 1, Redo: 2 },
}))

it('sends resource settings before the snapshot and keeps tab toggles independent of document sync', async () => {
  const uri = { scheme: 'file', path: '/a/readme.md', toString: () => 'file:///a/readme.md' } as Uri
  const document = { uri, version: 5, getText: () => 'private text' } as TextDocument
  const config = new Map<string, unknown>()
  const dispose = vi.fn()
  workspace.getConfiguration.mockReturnValue(config)
  workspace.onDidChangeConfiguration.mockReturnValue({ dispose })
  const postMessage = vi.fn<(message: HostMessage) => void>()
  const onDidReceiveMessage = vi.fn().mockReturnValue({ dispose: vi.fn() })
  const onDidDispose = vi.fn()
  const onDidChangeViewState = vi.fn().mockReturnValue({ dispose: vi.fn() })
  const webview = {
    html: '',
    asWebviewUri: (value: string) => value,
    onDidReceiveMessage,
    postMessage,
  }
  const panel = { active: true, visible: true, onDidDispose, onDidChangeViewState, webview }
  const provider = new MarkFlowyEditor('extension' as unknown as Uri)
  provider.resolveCustomTextEditor(document, panel as unknown as WebviewPanel)
  const receive: (message: ViewMessage) => Promise<void> = onDidReceiveMessage.mock.calls[0][0]
  const change = workspace.onDidChangeConfiguration.mock.calls[0][0]
  const affectsConfiguration = vi.fn(() => true)

  expect(workspace.getConfiguration).toHaveBeenCalledWith('markflowy.editor', uri)
  expect(webview.html).toContain('lang="zh-CN"')
  expect(webview.html).toContain('media/webview.css')
  expect(webview.html).not.toContain(document.getText())
  provider.toggleOutline()
  expect(postMessage).not.toHaveBeenCalled()
  await receive({ type: 'ready' })
  expect(postMessage).toHaveBeenNthCalledWith(1, {
    type: 'settings',
    settings: expect.objectContaining({ language: 'zh-CN', showOutline: true }),
  })
  expect(postMessage).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ type: 'snapshot', version: 5 }),
  )
  postMessage.mockClear()

  config.set('language', 'ja')
  config.set('showToolbar', false)
  change({ affectsConfiguration })
  expect(affectsConfiguration).toHaveBeenCalledWith('markflowy.editor', uri)
  expect(postMessage).toHaveBeenCalledExactlyOnceWith({
    type: 'settings',
    settings: expect.objectContaining({ language: 'ja', showOutline: true, showToolbar: false }),
  })
  await receive({ type: 'closeOutline' })
  expect(postMessage).toHaveBeenLastCalledWith({
    type: 'settings',
    settings: expect.objectContaining({ showOutline: false }),
  })
  config.set('showOutline', true)
  change({ affectsConfiguration })
  expect(postMessage).toHaveBeenLastCalledWith({
    type: 'settings',
    settings: expect.objectContaining({ showOutline: true }),
  })

  postMessage.mockClear()
  panel.active = false
  provider.toggleOutline()
  change({ affectsConfiguration: () => false })
  expect(postMessage).not.toHaveBeenCalled()
  onDidChangeViewState.mock.calls[0][0]()
  expect(postMessage.mock.calls.map(([message]) => message.type)).toEqual(['settings', 'snapshot'])
  postMessage.mockClear()
  const changed = workspace.onDidChangeTextDocument.mock.calls[0][0]
  const contentChanges = [{ range: {} as Range, rangeOffset: 0, rangeLength: 1, text: 't' }]
  for (const reason of [1, 2, undefined]) {
    changed({ document, reason, contentChanges })
  }
  expect(
    postMessage.mock.calls.map(([message]) => message.type === 'snapshot' && message.history),
  ).toEqual(['undo', 'redo', undefined])
  onDidDispose.mock.calls[0][0]()
  expect(dispose).toHaveBeenCalledOnce()
})
