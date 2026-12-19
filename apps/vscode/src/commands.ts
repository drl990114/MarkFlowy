import * as vscode from 'vscode'
import { isMarkdown, textEditor, visualEditor, type EditorId } from './associations.ts'
import { configure } from './configure.ts'
import { DesktopLauncher, watchDesktopSettings } from './desktop.ts'
import { t } from './messages.ts'

function tabResource(tab?: vscode.Tab) {
  const input = tab?.input
  if (input instanceof vscode.TabInputText) return { uri: input.uri, editor: textEditor }
  if (input instanceof vscode.TabInputCustom) return { uri: input.uri, editor: input.viewType }
  return undefined
}

function activeResource() {
  // Activation can run before the first tab group arrives from the workbench.
  return tabResource(vscode.window.tabGroups.all.find((group) => group.isActive)?.activeTab)
}

function isLocalMarkdown(uri: vscode.Uri) {
  return uri.scheme === 'file' && !uri.authority && isMarkdown(uri.path)
}

function watchPreviewActions(context: vscode.ExtensionContext) {
  // VS Code's Markdown extension checks this window-wide key in its preview menus.
  // Only claim it while the active tab can actually use our visual editor.
  let claimed = false
  const setClaimed = (value: boolean) => {
    if (value === claimed) return
    claimed = value
    void vscode.commands.executeCommand(
      'setContext',
      'hasCustomMarkdownPreview',
      value || undefined,
    )
  }
  const refresh = () => {
    const tab = activeResource()
    setClaimed(
      !!tab &&
        (tab.editor === textEditor || tab.editor === visualEditor) &&
        isLocalMarkdown(tab.uri),
    )
  }
  const groups = vscode.window.tabGroups
  context.subscriptions.push(
    groups.onDidChangeTabs(refresh),
    groups.onDidChangeTabGroups(refresh),
    { dispose: () => setClaimed(false) },
  )
  refresh()
}

function requireFile(uri?: vscode.Uri) {
  if (!uri) throw new Error(t('Select a local file first.', '请先选择本地文件。'))
  return uri
}

export function registerCommands(
  context: vscode.ExtensionContext,
  flush: (uri: vscode.Uri) => Promise<boolean>,
) {
  const desktop = new DesktopLauncher()
  const commands = vscode.commands
  const available = commands.getCommands(true)
  watchDesktopSettings(context)
  watchPreviewActions(context)

  async function ensureSynced(uri: vscode.Uri) {
    if (!(await flush(uri))) {
      throw new Error(
        t(
          'The visual editor still has unsent input. Finish typing or recover the draft in the source editor.',
          '可视化编辑器还有未同步的输入，请完成组字或在 VS Code 中恢复草稿。',
        ),
      )
    }
  }

  async function show(uri: vscode.Uri, editor: EditorId, column?: vscode.ViewColumn.Beside) {
    if (!isLocalMarkdown(uri)) {
      throw new Error(
        t('Choose a local .md or .markdown file.', '请选择本地 .md 或 .markdown 文件。'),
      )
    }
    if (column === vscode.ViewColumn.Beside) {
      await commands.executeCommand('vscode.openWith', uri, editor, column)
      return
    }
    const actions = await available
    const canReopen = actions.includes('reopenActiveEditorWith')
    if (editor === textEditor && !(await flush(uri))) {
      // Preserve the only copy of an unsent draft in its existing Webview.
      const beside = t('Open Source Beside', '在旁边打开源码')
      const choice = await vscode.window.showWarningMessage(
        t(
          'The visual editor has unsent input. Keep it open while reviewing the source?',
          '可视化编辑器还有未同步内容。要保留当前面板并在旁边查看源码吗？',
        ),
        { modal: true },
        beside,
      )
      if (choice === beside)
        await commands.executeCommand('vscode.openWith', uri, editor, vscode.ViewColumn.Beside)
      return
    }
    const matches = (tab: ReturnType<typeof tabResource>) => tab?.uri.toString() === uri.toString()
    // Explorer can target an inactive pinned tab. Reveal that exact resource
    // first so reopening cannot replace a different active editor.
    if (canReopen && !matches(activeResource())) {
      const existing = vscode.window.tabGroups.activeTabGroup.tabs.map(tabResource).find(matches)
      if (existing && (existing.editor === textEditor || existing.editor === visualEditor)) {
        await commands.executeCommand('vscode.openWith', uri, existing.editor)
      }
    }
    const tab = activeResource()
    if (matches(tab)) {
      if (tab?.editor === editor) return
      // Reopen the same URI even when its default association is MarkFlowy.
      if (editor === textEditor && actions.includes('workbench.action.reopenTextEditor')) {
        await commands.executeCommand('workbench.action.reopenTextEditor', uri)
        return
      }
      if (canReopen) {
        await commands.executeCommand('reopenActiveEditorWith', editor, uri)
        return
      }
    }
    await commands.executeCommand('vscode.openWith', uri, editor)
  }

  function register(id: string, action: (uri?: vscode.Uri) => Promise<void>) {
    context.subscriptions.push(
      commands.registerCommand('markflowy.' + id, async (resource?: unknown) => {
        const uri = resource instanceof vscode.Uri ? resource : activeResource()?.uri
        try {
          await action(uri)
        } catch (error) {
          void vscode.window.showErrorMessage(
            'MarkFlowy · ' + (error instanceof Error ? error.message : String(error)),
          )
        }
      }),
    )
  }
  register('openInDesktop', (resource) => {
    const uri = requireFile(resource)
    return desktop.open(uri, () => ensureSynced(uri))
  })
  register('openInEditor', (uri) => show(requireFile(uri), visualEditor))
  register('openInEditorToSide', (uri) =>
    show(requireFile(uri), visualEditor, vscode.ViewColumn.Beside),
  )
  register('openSource', (uri) => show(requireFile(uri), textEditor))
  register('toggleEditor', (uri) =>
    show(requireFile(uri), activeResource()?.editor === visualEditor ? textEditor : visualEditor),
  )
  register('configureOpenWith', (uri) => configure(uri, show))
}
