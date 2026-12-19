import { randomBytes } from 'node:crypto'
import * as vscode from 'vscode'
import { t } from './messages.ts'
import { registerCommands } from './commands.ts'
import { isMarkdown, visualEditor } from './associations.ts'
import { isValidEdit, type HostMessage } from './document.ts'

function editorHtml(webview: vscode.Webview, media: vscode.Uri) {
  const nonce = randomBytes(16).toString('hex')
  const script = webview.asWebviewUri(vscode.Uri.joinPath(media, 'webview.js'))
  // Capricorn injects its own CSS. Only the extension module and its imports
  // may execute. Markdown is sent via postMessage, never interpolated here.
  return `<!doctype html>
    <html lang="${t('en', 'zh-CN')}"><head>
      <meta charset="UTF-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}' 'strict-dynamic'; style-src 'unsafe-inline'; img-src data:; font-src data:;">
      <style>
        body { padding: 0; color: var(--vscode-editor-foreground); background: var(--vscode-editor-background); }
        main { max-width: 820px; margin: auto; padding: 24px clamp(12px, 5vw, 52px); }
        #status { padding: 12px; color: var(--vscode-editorWarning-foreground); }
        #recover { margin: 0 12px 8px; padding: 4px 10px; border: 1px solid var(--vscode-button-border, transparent);
          background: var(--vscode-button-background); color: var(--vscode-button-foreground); cursor: pointer; }
        #recover:hover { background: var(--vscode-button-hoverBackground); }
        #recover:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px; }
      </style>
    </head><body>
      <div id="status" role="status">${t('Loading MarkFlowy…', '正在加载 MarkFlowy…')}</div>
      <button type="button" id="recover" hidden>${t('Recover Draft in VS Code', '在 VS Code 中恢复草稿')}</button>
      <main id="editor"></main>
      <script type="module" nonce="${nonce}" src="${script}"></script>
    </body></html>`
}

export class MarkFlowyEditor implements vscode.CustomTextEditorProvider {
  private readonly media: vscode.Uri
  private readonly views = new Map<vscode.TextDocument, Set<() => Promise<boolean>>>()

  async flush(uri: vscode.Uri) {
    const document = vscode.workspace.textDocuments.find(
      (doc) => doc.uri.toString() === uri.toString(),
    )
    const views = document && this.views.get(document)
    return !views || (await Promise.all([...views].map((request) => request()))).every(Boolean)
  }

  constructor(extensionUri: vscode.Uri) {
    this.media = vscode.Uri.joinPath(extensionUri, 'dist', 'media')
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel) {
    const { webview } = panel
    if (
      document.uri.scheme !== 'file' ||
      document.uri.authority ||
      !isMarkdown(document.uri.path)
    ) {
      webview.html = t(
        '<p>MarkFlowy supports local Markdown files only. Reopen with Text Editor.</p>',
        '<p>MarkFlowy 只支持本地 Markdown 文件，请使用文本编辑器重新打开。</p>',
      )
      return
    }
    webview.options = { enableScripts: true, localResourceRoots: [this.media] }
    let ready = false
    let disposed = false
    const post = (message: HostMessage) => {
      if (!disposed) void webview.postMessage(message)
    }
    const sendDocument = () => {
      if (!ready) return
      post({
        type: 'snapshot',
        version: document.version,
        text: document.getText(),
        eol: document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n',
      })
    }

    const views = this.views.get(document) ?? new Set<() => Promise<boolean>>()
    this.views.set(document, views)
    let sequence = 0
    const waiters = new Map<number, (ok: boolean) => void>()
    // A request cannot finish until the Webview has committed its IME text
    // and received the echo for the last edit, including any queued input.
    const flush = async () => {
      if (!ready) return true
      const id = ++sequence
      return new Promise<boolean>((resolve) => {
        const finish = (ok: boolean) => {
          clearTimeout(timer)
          waiters.delete(id)
          resolve(ok)
        }
        const timer = setTimeout(() => finish(false), 4000)
        waiters.set(id, finish)
        void webview.postMessage({ type: 'flush', id }).then(
          (sent) => {
            if (!sent) finish(false)
          },
          () => finish(false),
        )
      })
    }
    views.add(flush)
    const subscriptions = [
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document === document && event.contentChanges.length) sendDocument()
      }),
      panel.onDidChangeViewState(() => {
        if (panel.visible) sendDocument()
      }),
      webview.onDidReceiveMessage(async (message: unknown) => {
        if (!message || typeof message !== 'object' || !('type' in message)) return
        if (message.type === 'ready') {
          ready = true
          sendDocument()
          return
        }
        if (!ready || disposed) return
        if (message.type === 'flushed' && 'id' in message && typeof message.id === 'number') {
          waiters.get(message.id)?.('ok' in message && message.ok === true)
          return
        }
        if (message.type === 'recoverDraft') {
          if (!panel.active || !('text' in message) || typeof message.text !== 'string') {
            post({ type: 'draftOpened', ok: false })
            return
          }
          // Keep the shared document untouched. VS Code owns the recovery
          // buffer, including Save As and the prompt on closing unsaved text.
          try {
            const recovery = await vscode.workspace.openTextDocument({
              language: 'markdown',
              content: message.text,
            })
            await vscode.window.showTextDocument(recovery, {
              viewColumn: vscode.ViewColumn.Beside,
              preview: false,
            })
            post({ type: 'draftOpened', ok: true })
          } catch {
            post({ type: 'draftOpened', ok: false })
            void vscode.window.showErrorMessage(
              t(
                'Could not open the draft in VS Code. Keep MarkFlowy open and try again.',
                '无法在 VS Code 中打开草稿，请保留当前面板并重试。',
              ),
            )
          }
          return
        }
        if (message.type === 'undo' || message.type === 'redo') {
          if (panel.active) await vscode.commands.executeCommand(message.type)
          return
        }
        if (message.type !== 'edit') return
        if (document.isClosed || !isValidEdit(message, document.version, document.getText())) {
          post({ type: 'rejected' })
          return
        }
        const edit = new vscode.WorkspaceEdit()
        const range = new vscode.Range(
          document.positionAt(message.start),
          document.positionAt(message.end),
        )
        edit.replace(document.uri, range, message.text)
        try {
          // The document change event is the acknowledgement, also for undo,
          // formatter edits, and edits coming from other views of this file.
          if (!(await vscode.workspace.applyEdit(edit))) post({ type: 'rejected' })
        } catch {
          post({ type: 'rejected' })
        }
      }),
    ]
    panel.onDidDispose(() => {
      disposed = true
      views.delete(flush)
      if (!views.size) this.views.delete(document)
      for (const finish of waiters.values()) finish(false)
      for (const subscription of subscriptions) subscription.dispose()
    })
    webview.html = editorHtml(webview, this.media)
  }
}

export function activate(context: vscode.ExtensionContext) {
  const editor = new MarkFlowyEditor(context.extensionUri)
  registerCommands(context, (uri) => editor.flush(uri))
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(visualEditor, editor, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  )
}
