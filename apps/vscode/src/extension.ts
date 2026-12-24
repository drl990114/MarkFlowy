import { randomBytes } from 'node:crypto'
import * as vscode from 'vscode'
import { t } from './messages.ts'
import { registerCommands } from './commands.ts'
import { isMarkdown, visualEditor } from './associations.ts'
import { isValidEdit, type HistoryDirection, type HostMessage } from './document.ts'
import { readEditorSettings, type EditorLanguage } from './editor-settings.ts'
import { editorNotices } from './editor-notices.ts'
import { resolveEditorLink } from './links.ts'

function editorHtml(webview: vscode.Webview, media: vscode.Uri, language: EditorLanguage) {
  const nonce = randomBytes(16).toString('hex')
  const script = webview.asWebviewUri(vscode.Uri.joinPath(media, 'webview.js'))
  const styles = webview.asWebviewUri(vscode.Uri.joinPath(media, 'webview.css'))
  // Capricorn injects its own CSS. Only the extension module and its imports
  // may execute. Markdown is sent via postMessage, never interpolated here.
  return `<!doctype html>
    <html lang="${language}"><head>
      <meta charset="UTF-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}' 'strict-dynamic'; style-src 'unsafe-inline' ${webview.cspSource}; img-src data:; font-src data:;">
      <link rel="stylesheet" href="${styles}">
    </head><body>
      <div id="mf-workspace">
        <div id="mf-controls"></div>
        <div id="mf-scroll">
          <div id="status" role="status" dir="auto">${editorNotices[language].loading}</div>
          <button type="button" id="recover" dir="auto" hidden></button>
          <main id="editor"></main>
        </div>
      </div>
      <script type="module" nonce="${nonce}" src="${script}"></script>
    </body></html>`
}

interface EditorView {
  panel: vscode.WebviewPanel
  flush: () => Promise<boolean>
  toggleOutline: () => void
}

export class MarkFlowyEditor implements vscode.CustomTextEditorProvider {
  private readonly media: vscode.Uri
  private readonly views = new Map<vscode.TextDocument, Set<EditorView>>()
  private navigation = 0
  private pendingAnchor?: { path: string; fragment: string }

  toggleOutline(uri?: vscode.Uri) {
    for (const [document, views] of this.views) {
      if (uri && uri.toString() !== document.uri.toString()) continue
      const active = [...views].find(({ panel }) => panel.active)
      if (active) return active.toggleOutline()
      if (uri) return [...views].find(({ panel }) => panel.visible)?.toggleOutline()
    }
  }

  async flush(uri: vscode.Uri) {
    const document = vscode.workspace.textDocuments.find(
      (doc) => doc.uri.toString() === uri.toString(),
    )
    const views = document && this.views.get(document)
    return !views || (await Promise.all([...views].map((view) => view.flush()))).every(Boolean)
  }

  constructor(extensionUri: vscode.Uri) {
    this.media = vscode.Uri.joinPath(extensionUri, 'dist', 'media')
  }

  private async openLink(source: vscode.Uri, href: string, post: (message: HostMessage) => void) {
    const request = ++this.navigation
    this.pendingAnchor = undefined
    try {
      const link = resolveEditorLink(href, source.fsPath)
      if (!link) return false
      if (link.kind === 'external') {
        return await vscode.env.openExternal(vscode.Uri.parse(link.href, true))
      }
      const target = vscode.Uri.file(link.path)
      if (target.authority) return false
      if (target.fsPath === source.fsPath) {
        post({ type: 'revealAnchor', fragment: link.fragment || '#' })
        return true
      }
      const stat = await vscode.workspace.fs.stat(target)
      if (request !== this.navigation) return true
      if (stat.type & vscode.FileType.Directory) {
        await vscode.commands.executeCommand('revealInExplorer', target)
      } else if (link.fragment && isMarkdown(target.path)) {
        // The target can be an existing tab or a new Webview that's still loading.
        // Deliver the fragment to its active panel after the document snapshot.
        this.pendingAnchor = { path: target.fsPath, fragment: link.fragment }
        await vscode.commands.executeCommand('vscode.openWith', target, visualEditor)
      } else {
        await vscode.commands.executeCommand('vscode.open', target, { preview: false })
      }
      return true
    } catch {
      if (request !== this.navigation) return true
      this.pendingAnchor = undefined
      return false
    }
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
    const readSettings = () =>
      readEditorSettings(
        vscode.workspace.getConfiguration('markflowy.editor', document.uri),
        vscode.env.language,
      )
    let settings = readSettings()
    // Title-bar changes belong to this tab. Preserve them across unrelated
    // configuration updates, including a language change or a panel reveal.
    let showOutline = settings.showOutline
    const sendSettings = () => {
      if (ready) post({ type: 'settings', settings: { ...settings, showOutline } })
    }
    const sendDocument = (history?: HistoryDirection) => {
      if (!ready) return
      post({
        type: 'snapshot',
        version: document.version,
        text: document.getText(),
        eol: document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n',
        ...(history && { history }),
      })
    }
    const showView = () => {
      sendSettings()
      sendDocument()
      const anchor = this.pendingAnchor
      if (ready && panel.active && anchor && anchor.path === document.uri.fsPath) {
        this.pendingAnchor = undefined
        post({ type: 'revealAnchor', fragment: anchor.fragment })
      }
    }

    const views = this.views.get(document) ?? new Set<EditorView>()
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
    const view = {
      panel,
      flush,
      toggleOutline() {
        showOutline = !showOutline
        sendSettings()
      },
    }
    views.add(view)
    const subscriptions = [
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (!event.affectsConfiguration('markflowy.editor', document.uri)) return
        const next = readSettings()
        if (next.showOutline !== settings.showOutline) showOutline = next.showOutline
        settings = next
        sendSettings()
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document !== document || !event.contentChanges.length) return
        if (event.reason === vscode.TextDocumentChangeReason.Undo) sendDocument('undo')
        else if (event.reason === vscode.TextDocumentChangeReason.Redo) sendDocument('redo')
        else sendDocument()
      }),
      panel.onDidChangeViewState(() => {
        if (panel.visible) showView()
      }),
      webview.onDidReceiveMessage(async (message: unknown) => {
        if (!message || typeof message !== 'object' || !('type' in message)) return
        if (message.type === 'ready') {
          ready = true
          showView()
          return
        }
        if (!ready || disposed) return
        if (message.type === 'openLink' || message.type === 'anchorNotFound') {
          if (!panel.active || document.isClosed) return
          if (message.type === 'anchorNotFound') {
            void vscode.window.showWarningMessage(
              t(
                'MarkFlowy could not find the linked heading or anchor.',
                '未找到链接指向的标题或锚点。',
              ),
            )
            return
          }
          if (!('href' in message) || typeof message.href !== 'string') return
          const opened = await this.openLink(document.uri, message.href, post)
          if (!opened) {
            void vscode.window.showWarningMessage(
              t('MarkFlowy could not open this link.', 'MarkFlowy 无法打开此链接。'),
            )
          }
          return
        }
        if (message.type === 'closeOutline') {
          showOutline = false
          sendSettings()
          return
        }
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
      views.delete(view)
      if (!views.size) this.views.delete(document)
      for (const finish of waiters.values()) finish(false)
      for (const subscription of subscriptions) subscription.dispose()
    })
    webview.html = editorHtml(webview, this.media, settings.language)
  }
}

export function activate(context: vscode.ExtensionContext) {
  const editor = new MarkFlowyEditor(context.extensionUri)
  registerCommands(context, (uri) => editor.flush(uri))
  context.subscriptions.push(
    vscode.commands.registerCommand('markflowy.toggleOutline', (uri?: vscode.Uri) =>
      editor.toggleOutline(uri),
    ),
    vscode.window.registerCustomEditorProvider(visualEditor, editor, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  )
}
