import { realpath, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import * as vscode from 'vscode'
import {
  compatible,
  desktopExtensions,
  findExecutable,
  openArgs,
  openResult,
  runCli,
  SingleFlight,
  supportsDesktop,
} from './cli.ts'
import { isMarkdown, markdownExtensions } from './associations.ts'
import { t } from './messages.ts'

function extensions() {
  return desktopExtensions(
    vscode.workspace.getConfiguration('markflowy.desktop').get('extensions', markdownExtensions),
  )
}

function refreshMenu() {
  const suffixes = extensions().flatMap((ext) => [
    ext,
    ext.toUpperCase(),
    '.' + ext[1].toUpperCase() + ext.slice(2),
  ])
  void vscode.commands.executeCommand('setContext', 'markflowy.desktopEnabled', suffixes.length > 0)
  return vscode.commands.executeCommand('setContext', 'markflowy.desktopExtensions', suffixes)
}

export function watchDesktopSettings(context: vscode.ExtensionContext) {
  void refreshMenu()
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('markflowy.desktop.extensions')) void refreshMenu()
    }),
  )
}

function documentFor(uri: vscode.Uri) {
  return vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === uri.toString())
}

export class DesktopLauncher {
  private readonly requests = new SingleFlight()
  private verified?: string

  open(uri: vscode.Uri, flush: () => Promise<void>) {
    return this.requests.run(uri.toString(), () => this.launch(uri, flush))
  }

  private async resolve(uri: vscode.Uri) {
    const settings = vscode.workspace.getConfiguration('markflowy.desktop')
    const roots = (vscode.workspace.workspaceFolders ?? [])
      .filter((folder) => folder.uri.scheme === 'file')
      .map((folder) => folder.uri.fsPath)
    // Machine scope plus explicit user-level lookup keeps a repository from
    // supplying the executable, even via a checked-in workspace setting.
    const personal = settings.inspect<string>('executablePath')?.globalValue
    const configured = typeof personal === 'string' ? personal.trim() : ''
    const verify = async (value: string) => {
      const file = await findExecutable(value, roots)
      if (
        file &&
        (this.verified === file || compatible(await runCli(file, ['status', '--json'])))
      ) {
        this.verified = file
        return file
      }
    }
    const executable = await verify(configured)
    if (executable) return executable
    const pick = t('Choose application…', '选择程序…')
    const install = t('Download MarkFlowy', '下载 MarkFlowy')
    const inline = t('Edit in VS Code', '在 VS Code 中编辑')
    const choice = await vscode.window.showWarningMessage(
      t(
        'Could not find a compatible MarkFlowy desktop app.',
        '未找到支持文件打开协议的 MarkFlowy 桌面端。',
      ),
      pick,
      install,
      ...(isMarkdown(uri.path) ? [inline] : []),
    )
    if (choice === install)
      await vscode.env.openExternal(
        vscode.Uri.parse('https://github.com/drl990114/MarkFlowy/releases/latest'),
      )
    if (choice === inline) await vscode.commands.executeCommand('markflowy.openInEditor', uri)
    if (choice !== pick) return
    const [selected] =
      (await vscode.window.showOpenDialog({
        title: t('Select the MarkFlowy app or executable', '选择 MarkFlowy 应用或可执行文件'),
        canSelectMany: false,
        canSelectFiles: true,
        canSelectFolders: process.platform === 'darwin',
        filters: process.platform === 'win32' ? { MarkFlowy: ['exe'] } : undefined,
      })) ?? []
    if (!selected || selected.scheme !== 'file') return
    const checked = await verify(selected.fsPath)
    if (!checked)
      throw new Error(
        t(
          'Select a MarkFlowy executable outside your workspace that supports CLI protocol 1.',
          '请选择工作区以外、支持 CLI 协议 1 的 MarkFlowy 程序。',
        ),
      )
    await settings.update('executablePath', checked, vscode.ConfigurationTarget.Global)
    return checked
  }

  private async launch(target: vscode.Uri, flush: () => Promise<void>) {
    if (!vscode.workspace.isTrusted)
      throw new Error(t('A trusted workspace is required.', '请在受信任的工作区使用此命令。'))
    if (!extensions().length)
      throw new Error(t('Desktop integration is disabled.', '桌面端入口已禁用。'))
    let uri = target
    let saved = false
    if (uri.scheme === 'untitled') {
      const saveAs = t('Save As and Open', '另存为并打开')
      if (
        (await vscode.window.showInformationMessage(
          t(
            'Save this document before opening in MarkFlowy?',
            '要先保存这份文档，再用 MarkFlowy 打开吗？',
          ),
          { modal: true },
          saveAs,
        )) !== saveAs
      )
        return
      const file = await vscode.workspace.saveAs(uri)
      if (!file) return
      uri = file
      saved = true
    }
    if (uri.scheme !== 'file' || uri.authority || !supportsDesktop(uri.fsPath, extensions())) {
      throw new Error(
        t(
          'Choose a local file enabled in markflowy.desktop.extensions.',
          '请选择 markflowy.desktop.extensions 允许的本地文件。',
        ),
      )
    }
    if (!(await stat(uri.fsPath)).isFile())
      throw new Error(t('Choose a file instead of a folder.', '请选择一个文件。'))
    const exe = await this.resolve(uri)
    if (!exe) return
    const path = await realpath(uri.fsPath)
    if (!saved) await flush()
    const doc = documentFor(uri)
    if (doc?.isDirty) {
      const save = t('Save and Open', '保存并打开')
      const name = basename(uri.fsPath)
      if (
        (await vscode.window.showInformationMessage(
          t(
            'Save changes to ' + name + ' before opening in MarkFlowy?',
            '要保存对 ' + name + ' 的修改并在 MarkFlowy 中打开吗？',
          ),
          { modal: true },
          save,
        )) !== save
      )
        return
      if (doc.isClosed || !(await doc.save()))
        throw new Error(t('Save failed. MarkFlowy was not opened.', '保存失败，已停止打开。'))
      saved = true
    }
    const savedVersion = doc?.version
    if (target.scheme === 'file' && saved) await flush()
    if (
      doc?.isClosed ||
      (saved && doc?.version !== savedVersion) ||
      documentFor(uri)?.isDirty ||
      !supportsDesktop(uri.fsPath, extensions())
    ) {
      throw new Error(
        t('The document changed. Check it and try again.', '文档状态已变化，请确认后重试。'),
      )
    }
    const reply = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Window,
        title: t('Opening in MarkFlowy…', '正在用 MarkFlowy 打开…'),
      },
      () => runCli(exe, openArgs(path, saved)),
    )
    const result = openResult(reply, path, saved)
    if (result === 'applied') return
    if (result === 'visible' || result === 'conflict') {
      const focus = t('Check in MarkFlowy', '去 MarkFlowy 检查')
      const id = (reply.output as { result?: { windowId?: unknown } })?.result?.windowId
      const answer = await vscode.window.showWarningMessage(
        t(
          'MarkFlowy has different content. Check the desktop draft before saving.',
          'MarkFlowy 中的内容与磁盘不同，请先检查桌面端草稿再保存。',
        ),
        ...(typeof id === 'string' ? [focus] : []),
      )
      if (answer === focus && typeof id === 'string')
        await runCli(exe, ['window', 'focus', '--json', '--', id])
      return
    }
    this.verified = undefined
    throw new Error(
      result === 'timeout'
        ? t(
            'MarkFlowy timed out. Check the desktop app before retrying.',
            '无法确认文件是否已打开，请先检查 MarkFlowy 再重试。',
          )
        : t(
            'MarkFlowy did not confirm the requested file. Check the app and file permissions.',
            'MarkFlowy 未确认已打开目标文件，请检查桌面端和文件权限。',
          ),
    )
  }
}
