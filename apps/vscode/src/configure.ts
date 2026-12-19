import { stat } from 'node:fs/promises'
import { posix } from 'node:path'
import * as vscode from 'vscode'
import {
  applyRules,
  customPatterns,
  folderPatterns,
  isMarkdown,
  literalPattern,
  planRules,
  textEditor,
  visualEditor,
  type Associations,
  type EditorId,
  type RuleChange,
} from './associations.ts'
import { t } from './messages.ts'

const key = 'editorAssociations'
const settings = () => vscode.workspace.getConfiguration('workbench')
const title = () => t('MarkFlowy · File associations', 'MarkFlowy · 文件关联')
const inherit = () => t('Inherit', '继承')
function editorName(id?: string) {
  if (id === visualEditor) return 'MarkFlowy'
  if (id === textEditor) return t('Text Editor', '文本编辑器')
  return id ?? inherit()
}

function read(target: vscode.ConfigurationTarget): Associations {
  const values = settings().inspect<Associations>(key)
  return (
    (target === vscode.ConfigurationTarget.Global ? values?.globalValue : values?.workspaceValue) ??
    {}
  )
}

async function write(target: vscode.ConfigurationTarget, changes: RuleChange[], undo = false) {
  const next = applyRules(read(target), changes, undo)
  if (!next) {
    void vscode.window.showWarningMessage(
      t(
        'These associations have changed. Reopen the configuration to review them.',
        '这些关联已被修改，请重新打开配置核对。',
      ),
    )
    return false
  }
  await settings().update(key, Object.keys(next).length ? next : undefined, target)
  return true
}

interface PatternChoice extends vscode.QuickPickItem {
  patterns?: string[]
  action?: 'custom' | 'manage' | 'desktop'
}

async function choosePatterns(
  uri: vscode.Uri | undefined,
  target: vscode.ConfigurationTarget,
  rules: Associations,
) {
  const items: PatternChoice[] = []
  const add = (label: string, patterns: string[]) => {
    if (patterns.length) items.push({ label, patterns, description: patterns.join(', ') })
  }
  let file = false
  if (uri?.scheme === 'file' && !uri.authority) {
    const folder = (await stat(uri.fsPath).catch(() => undefined))?.isDirectory()
    file = !folder && isMarkdown(uri.path)
    if (file && literalPattern(uri.path)) add(t('Only this file', '仅此文件'), ['file:' + uri.path])
    if (file && literalPattern(posix.basename(uri.path)))
      add(t('Files with this name', '所有同名文件'), [posix.basename(uri.path)])
    const directory = folder ? uri : vscode.Uri.joinPath(uri, '..')
    const workspace = vscode.workspace.getWorkspaceFolder(directory)
    const relative =
      workspace && target === vscode.ConfigurationTarget.Workspace
        ? posix.relative(workspace.uri.path, directory.path)
        : undefined
    add(
      t('Markdown in this folder and subfolders', '此目录及子目录中的 Markdown'),
      folderPatterns(directory.path, relative),
    )
    if (file) add(t('This extension', '当前扩展名'), ['*' + posix.extname(uri.path).toLowerCase()])
  }
  add(t('All Markdown files', '所有 Markdown 文件'), ['*.md', '*.markdown'])
  items.push({ label: t('Custom glob…', '自定义匹配规则…'), action: 'custom' })
  const existing = Object.keys(rules).filter(
    (pattern) => customPatterns(pattern).length || rules[pattern] === visualEditor,
  )
  if (existing.length)
    items.push({
      label: t('Edit or remove an existing rule…', '修改或删除已有规则…'),
      action: 'manage',
    })
  items.push({ label: t('Desktop file extensions…', '桌面端支持的扩展名…'), action: 'desktop' })
  const choice = await vscode.window.showQuickPick(items, {
    title: title(),
    placeHolder: t('Which files should this rule cover?', '对哪些文件生效？'),
  })
  if (!choice) return
  if (choice.action === 'desktop') {
    await vscode.commands.executeCommand(
      'workbench.action.openSettings',
      '@id:markflowy.desktop.extensions',
    )
    return
  }
  if (choice.action === 'manage') {
    const rule = await vscode.window.showQuickPick(
      existing.map((pattern) => ({ label: pattern, description: editorName(rules[pattern]) })),
      { title: title(), placeHolder: t('Choose a rule to change', '选择要修改的关联') },
    )
    if (rule) return { patterns: [rule.label], reopen: false }
    return
  }
  if (choice.action === 'custom') {
    const input = await vscode.window.showInputBox({
      title: title(),
      placeHolder: '**/docs/**/*.{md,markdown}',
      prompt: t(
        'Use / for folders. End the pattern with .md, .markdown or .{md,markdown}.',
        '目录用 / 分隔，规则以 .md、.markdown 或 .{md,markdown} 结尾。',
      ),
      validateInput: (value) =>
        customPatterns(value).length
          ? undefined
          : t('Enter a Markdown glob.', '请输入 Markdown 文件匹配规则。'),
    })
    if (input) return { patterns: customPatterns(input), reopen: false }
    return
  }
  if (choice.patterns) return { patterns: choice.patterns, reopen: file }
}

export async function configure(
  uri: vscode.Uri | undefined,
  reopen: (resource: vscode.Uri, editor: EditorId) => Promise<void>,
) {
  const scopes = [
    {
      label: t('User', '个人设置'),
      description: t('All workspaces on this profile', '当前配置文件下的所有工作区'),
      target: vscode.ConfigurationTarget.Global,
    },
  ]
  if (vscode.workspace.workspaceFolders?.length || vscode.workspace.workspaceFile) {
    scopes.unshift({
      label: t('Current workspace', '当前工作区'),
      description: vscode.workspace.name ?? '',
      target: vscode.ConfigurationTarget.Workspace,
    })
  }
  const scope =
    scopes.length === 1
      ? scopes[0]
      : await vscode.window.showQuickPick(scopes, {
          title: title(),
          placeHolder: t('Where should the rule be saved?', '将规则保存在哪里？'),
        })
  if (!scope) return
  const rules = read(scope.target)
  const selection = await choosePatterns(uri, scope.target, rules)
  if (!selection) return
  const { patterns } = selection
  const choices: (vscode.QuickPickItem & { editor?: EditorId })[] = [
    { label: t('Open in MarkFlowy Editor', '用 MarkFlowy 可视化编辑'), editor: visualEditor },
    {
      label: t('Use Text Editor', '用文本编辑器打开'),
      description: t('Exclude from broader rules', '排除更大范围的关联'),
      editor: textEditor,
    },
  ]
  if (patterns.some((pattern) => Object.hasOwn(rules, pattern))) {
    choices.push({ label: t('Remove rule and inherit', '删除规则并恢复继承') })
  }
  const selected = await vscode.window.showQuickPick(choices, {
    title: title(),
    placeHolder: patterns.join(', '),
  })
  if (!selected) return
  const changes = planRules(rules, patterns, selected.editor)
  if (!changes.length) {
    void vscode.window.showInformationMessage(
      t('These rules are already in effect at this scope.', '此范围内已存在相同规则。'),
    )
    return
  }
  const effective = settings().get<Associations>(key) ?? {}
  const workspaceRules = read(vscode.ConfigurationTarget.Workspace)
  const detail = changes
    .map(({ pattern, before, after }) => {
      const inherited = before === undefined && effective[pattern]
      const original = inherited
        ? inherit() + ' (' + editorName(effective[pattern]) + ')'
        : editorName(before)
      const overridden =
        scope.target === vscode.ConfigurationTarget.Global && Object.hasOwn(workspaceRules, pattern)
      const suffix = overridden
        ? t(' (overridden in this workspace)', '（当前工作区另有覆盖规则）')
        : ''
      return pattern + '\n' + original + '  →  ' + editorName(after) + suffix
    })
    .join('\n\n')
  const confirm = t('Apply', '应用')
  const note = t(
    'Other matching rules may take precedence. Paths with ** can match multiple folders.',
    '其他匹配规则可能优先生效。包含 ** 的路径可匹配多个同名目录。',
  )
  const action = await vscode.window.showInformationMessage(
    t('Update file associations in ', '更新文件关联 · ') + scope.label,
    { modal: true, detail: detail + '\n\n' + note },
    confirm,
  )
  if (action !== confirm || !(await write(scope.target, changes))) return
  const undo = t('Undo', '撤销')
  const now = t(
    'Open this file with ' + editorName(selected.editor),
    '立即用' + editorName(selected.editor) + '打开此文件',
  )
  const response = await vscode.window.showInformationMessage(
    t('File associations updated.', '文件关联已更新。'),
    ...(selection.reopen && selected.editor ? [now] : []),
    undo,
  )
  if (response === undo) await write(scope.target, changes, true)
  if (response === now && uri && selected.editor) await reopen(uri, selected.editor)
}
