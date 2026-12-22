const assert = require('node:assert/strict')
const { realpathSync } = require('node:fs')
const { dirname } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const vscode = require('vscode')
const { name, publisher } = require('../package.json')

async function waitFor(predicate, message) {
  for (let attempt = 0; attempt < 150; attempt++) {
    if (predicate()) return
    await delay(50)
  }
  assert.fail(message)
}

exports.run = async () => {
  const extension = vscode.extensions.getExtension(`${publisher}.${name}`)
  assert.equal(extension?.packageJSON.version, process.env.MF_EXPECTED_VERSION)
  assert.equal(
    realpathSync(dirname(extension.extensionPath)),
    realpathSync(process.env.MF_EXTENSIONS),
  )
  const folder = vscode.workspace.workspaceFolders[0].uri
  const active = () => vscode.window.tabGroups.activeTabGroup.activeTab?.input
  const visual = () =>
    active() instanceof vscode.TabInputCustom && active().viewType === 'markflowy.editor'
  const native = () => active() instanceof vscode.TabInputText
  const open = async (filename, expected) => {
    const uri = vscode.Uri.joinPath(folder, filename)
    await vscode.workspace.fs.writeFile(uri, Buffer.from('# MarkFlowy\n'))
    await vscode.commands.executeCommand('vscode.open', uri, { preview: false })
    await waitFor(
      () => expected() && active().uri.fsPath === uri.fsPath,
      'Wrong editor for ' + filename,
    )
  }

  await open('README.md', visual)
  await waitFor(() => extension.isActive, 'Installed extension failed to activate')
  await vscode.commands.executeCommand('markflowy.toggleEditor')
  await waitFor(native, 'Cannot switch to source')
  await vscode.commands.executeCommand('markflowy.toggleEditor')
  await waitFor(visual, 'Cannot switch back to MarkFlowy')
  await open('notes.markdown', visual)
  await open('plain.txt', native)
  const workbench = vscode.workspace.getConfiguration('workbench', folder)
  const hidden = workbench.inspect('editor.hiddenEditorTypes')
  assert.deepEqual(hidden.defaultValue, [
    'vscode.markdown.preview.editor',
    'vscode.markdown.editor',
  ])
  assert.equal(hidden.globalValue, undefined)
  assert.equal(hidden.workspaceValue, undefined)
  const settings = workbench.inspect('editorAssociations')
  assert.deepEqual(settings.globalValue ?? {}, {})
  assert.deepEqual(settings.workspaceValue ?? {}, {})
  await workbench.update(
    'editorAssociations',
    { 'source.md': 'default' },
    vscode.ConfigurationTarget.Workspace,
  )
  await open('source.md', native)
  const source = active().uri.toString()
  const sourceGroup = vscode.window.tabGroups.activeTabGroup
  await vscode.commands.executeCommand('markflowy.openInEditor')
  await waitFor(() => visual() && active().uri.toString() === source, 'Wrong preview editor')
  assert.equal(vscode.window.tabGroups.activeTabGroup, sourceGroup)
  await vscode.commands.executeCommand('markflowy.openSource')
  await waitFor(native, 'Cannot return from preview to source')
  await vscode.commands.executeCommand('markflowy.openInEditorToSide')
  await waitFor(
    () => visual() && active().uri.toString() === source && !sourceGroup.isActive,
    'Expected an editable MarkFlowy preview beside the source',
  )
  assert.ok(sourceGroup.activeTab.input instanceof vscode.TabInputText)
  assert.equal(sourceGroup.activeTab.input.uri.toString(), source)
}
