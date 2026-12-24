import { resolve } from 'node:path'
import type { Range, TextDocument, TextDocumentChangeEvent, Uri, WebviewPanel } from 'vscode'
import { expect, it, vi } from 'vitest'
import { MarkFlowyEditor } from '../../src/extension.ts'
import type { HostMessage, ViewMessage } from '../../src/document.ts'

const workspace = vi.hoisted(() => ({
  fs: { stat: vi.fn().mockResolvedValue({ type: 1 }) },
  getConfiguration: vi.fn(),
  onDidChangeConfiguration: vi.fn(),
  onDidChangeTextDocument: vi
    .fn<(listener: (event: TextDocumentChangeEvent) => void) => { dispose: () => void }>()
    .mockReturnValue({ dispose: vi.fn() }),
}))

const links = vi.hoisted(() => ({
  openExternal: vi.fn().mockResolvedValue(true),
  executeCommand: vi.fn().mockResolvedValue(undefined),
  showWarningMessage: vi.fn(),
  file: (path: string) => ({ scheme: 'file', path, fsPath: path, authority: '' }),
}))

vi.mock('vscode', () => ({
  workspace,
  commands: { executeCommand: links.executeCommand },
  window: { showWarningMessage: links.showWarningMessage },
  env: { language: 'zh-cn', openExternal: links.openExternal },
  Uri: {
    joinPath: (uri: string, ...parts: string[]) => [uri, ...parts].join('/'),
    file: links.file,
    parse: (href: string) => new URL(href),
  },
  FileType: { Directory: 2 },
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

function openPanel(provider: MarkFlowyEditor, path: string) {
  const uri = links.file(resolve(path))
  const document = { uri, version: 1, getText: () => '# Intro' } as TextDocument
  const postMessage = vi.fn<(message: HostMessage) => void>()
  const onDidReceiveMessage = vi.fn().mockReturnValue({ dispose: vi.fn() })
  const onDidChangeViewState = vi.fn().mockReturnValue({ dispose: vi.fn() })
  const webview = { asWebviewUri: String, onDidReceiveMessage, postMessage }
  const panel = { active: true, visible: true, onDidDispose: vi.fn(), onDidChangeViewState, webview }
  workspace.getConfiguration.mockReturnValue(new Map())
  provider.resolveCustomTextEditor(document, panel as unknown as WebviewPanel)
  const receive: (message: ViewMessage) => Promise<void> = onDidReceiveMessage.mock.calls[0][0]
  return { panel, postMessage, receive, show: onDidChangeViewState.mock.calls[0][0], uri }
}

it('only opens supported links from a ready, active editor and reports failures', async () => {
  vi.clearAllMocks()
  const provider = new MarkFlowyEditor('extension' as unknown as Uri)
  const { panel, receive } = openPanel(provider, 'docs/readme.md')
  const open = (href: string) => receive({ type: 'openLink', href })
  const url = 'https://example.org/notes?q=one#title'
  await open(url)
  await receive({ type: 'ready' })
  panel.active = false
  await open(url)
  panel.active = true
  await open('command:workbench.action.closeWindow')
  expect(links.openExternal).not.toHaveBeenCalled()
  expect(links.executeCommand).not.toHaveBeenCalled()
  expect(workspace.fs.stat).not.toHaveBeenCalled()
  expect(links.showWarningMessage).toHaveBeenCalledOnce()

  await open(url)
  expect(links.openExternal).toHaveBeenCalledExactlyOnceWith(new URL(url))
  links.openExternal.mockResolvedValueOnce(false)
  await open('mailto:user@example.org')
  expect(links.openExternal).toHaveBeenLastCalledWith(new URL('mailto:user@example.org'))
  expect(links.showWarningMessage).toHaveBeenCalledTimes(2)
  workspace.fs.stat.mockRejectedValueOnce(new Error('missing'))
  await open('./missing.md')
  expect(links.showWarningMessage).toHaveBeenCalledTimes(3)
  expect(links.executeCommand).not.toHaveBeenCalled()
  await open('../notes%20file.txt')
  expect(links.executeCommand).toHaveBeenCalledExactlyOnceWith(
    'vscode.open',
    links.file(resolve('notes file.txt')),
    { preview: false },
  )
})

it('reveals a Markdown fragment once after the right tab has its snapshot', async () => {
  vi.clearAllMocks()
  const provider = new MarkFlowyEditor('extension' as unknown as Uri)
  const source = openPanel(provider, 'docs/readme.md')
  await source.receive({ type: 'ready' })
  await source.receive({ type: 'openLink', href: './readme.md#intro' })
  expect(source.postMessage).toHaveBeenLastCalledWith({ type: 'revealAnchor', fragment: '#intro' })
  expect(links.executeCommand).not.toHaveBeenCalled()
  await source.receive({ type: 'openLink', href: '../指南.md#intro' })
  const target = openPanel(provider, '指南.md')
  expect(links.executeCommand).toHaveBeenCalledExactlyOnceWith(
    'vscode.openWith',
    target.uri,
    'markflowy.editor',
  )
  target.show()
  expect(target.postMessage).not.toHaveBeenCalled()
  await target.receive({ type: 'ready' })
  expect(target.postMessage.mock.calls.map(([message]) => message.type)).toEqual([
    'settings',
    'snapshot',
    'revealAnchor',
  ])
  expect(target.postMessage).toHaveBeenLastCalledWith({ type: 'revealAnchor', fragment: '#intro' })

  target.panel.active = false
  await source.receive({ type: 'openLink', href: '../指南.md#%E7%AB%A0' })
  target.show()
  target.panel.active = true
  target.show()
  target.show()
  const jumps = target.postMessage.mock.calls.filter(([message]) => message.type === 'revealAnchor')
  expect(jumps).toEqual([
    [{ type: 'revealAnchor', fragment: '#intro' }],
    [{ type: 'revealAnchor', fragment: '#%E7%AB%A0' }],
  ])
})

it('does not let a delayed file lookup reopen an older link', async () => {
  vi.clearAllMocks()
  const provider = new MarkFlowyEditor('extension' as unknown as Uri)
  const source = openPanel(provider, 'readme.md')
  await source.receive({ type: 'ready' })
  const lookup = Promise.withResolvers<{ type: number }>()
  workspace.fs.stat.mockReturnValueOnce(lookup.promise)
  const first = source.receive({ type: 'openLink', href: './slow.md#heading' })
  workspace.fs.stat.mockResolvedValueOnce({ type: 2 })
  await source.receive({ type: 'openLink', href: './folder' })
  lookup.resolve({ type: 1 })
  await first
  expect(links.executeCommand).toHaveBeenCalledExactlyOnceWith(
    'revealInExplorer',
    links.file(resolve('folder')),
  )
})
