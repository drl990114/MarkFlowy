import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  applyRules,
  customPatterns,
  folderPatterns,
  isMarkdown,
  literalPattern,
  planRules,
  textEditor,
  visualEditor,
} from '../src/associations.ts'

test('only local Markdown suffixes qualify for the embedded editor', () => {
  assert.ok(isMarkdown('Docs/intro.MARKDOWN'))
  assert.ok(isMarkdown('/x/测试.Md'))
  for (const file of ['.mdx', 'foo.md.txt', 'a.markdown.backup', 'untitled'])
    assert.equal(isMarkdown(file), false)
})

test('directory rules cover both extensions and support portable and machine-specific paths', () => {
  assert.deepEqual(folderPatterns('/user/me/project/文档 1', '文档 1'), [
    '**/文档 1/**/*.md',
    '**/文档 1/**/*.markdown',
  ])
  assert.deepEqual(folderPatterns('/user/me/project', ''), ['**/*.md', '**/*.markdown'])
  assert.deepEqual(folderPatterns('/c:/repo/docs'), [
    'file:/c:/repo/docs/**/*.md',
    'file:/c:/repo/docs/**/*.markdown',
  ])
  assert.equal(
    folderPatterns('/repo/docs/generated', 'docs/generated')[0],
    '**/docs/generated/**/*.md',
  )
})

test('literal filenames cannot silently become wildcard associations', () => {
  for (const token of ['*', '?', '[', ']', '{', '}', '\\', '\n']) {
    assert.equal(literalPattern('foo' + token + '.md'), false)
    assert.deepEqual(folderPatterns('/x' + token), [])
  }
  assert.ok(literalPattern('a + b (draft).md'))
})

test('custom patterns accept precise Markdown targets and reject unrelated defaults', () => {
  assert.deepEqual(customPatterns(' **/drafts/**/*.{md,markdown} '), [
    '**/drafts/**/*.md',
    '**/drafts/**/*.markdown',
  ])
  assert.deepEqual(customPatterns('CHANGELOG.md'), ['CHANGELOG.md'])
  for (const pattern of ['*', '**/*', '*.mdx', '*.ts', '**\\dir\\*.md', '*.js\n*.md', '']) {
    assert.deepEqual(customPatterns(pattern), [])
  }
})

test('editing and undo preserve other editors and intervening changes', () => {
  const initial = { '*.png': 'image.viewer', '*.md': 'other.editor' }
  const patch = planRules(initial, ['*.md', '*.markdown'], visualEditor)
  const updated = applyRules(initial, patch)
  assert.deepEqual(updated, {
    '*.png': 'image.viewer',
    '*.md': visualEditor,
    '*.markdown': visualEditor,
  })
  assert.deepEqual(applyRules({ ...updated, '*.xml': 'xml.editor' }, patch, true), {
    ...initial,
    '*.xml': 'xml.editor',
  })
  assert.equal(initial['*.md'], 'other.editor')
})

test('stale previews and stale undo abort the complete patch', () => {
  const patch = planRules({}, ['*.md', '*.markdown'], visualEditor)
  const concurrent = { '*.md': visualEditor, '*.markdown': 'another.editor' }
  assert.equal(applyRules(concurrent, patch), undefined)
  assert.equal(applyRules(concurrent, patch, true), undefined)
  assert.deepEqual(planRules(concurrent, ['*.md'], visualEditor), [])
})

test('restoring inheritance differs from overriding a broader rule with source', () => {
  const pattern = '**/generated/**/*.md'
  const current = { [pattern]: visualEditor }
  assert.deepEqual(applyRules(current, planRules(current, [pattern])), {})
  assert.deepEqual(applyRules(current, planRules(current, [pattern], textEditor)), {
    [pattern]: 'default',
  })
})

const read = (name: string) =>
  JSON.parse(readFileSync(new URL('../' + name, import.meta.url), 'utf8'))
const { contributes, capabilities } = read('package.json')

test('MarkFlowy is the default for local Markdown without contributing user association rules', () => {
  const [editor] = contributes.customEditors
  assert.equal(editor.viewType, visualEditor)
  assert.equal(editor.priority, 'default')
  assert.deepEqual(editor.selector, [
    { filenamePattern: 'file:/**/*.md' },
    { filenamePattern: 'file:/**/*.markdown' },
  ])
  assert.equal(contributes.configurationDefaults?.['workbench.editorAssociations'], undefined)
})

test('the editor picker hides only the two built-in Markdown views by default', () => {
  assert.deepEqual(contributes.configurationDefaults, {
    'workbench.editor.hiddenEditorTypes': [
      'vscode.markdown.preview.editor',
      'vscode.markdown.editor',
    ],
  })
  for (const item of contributes.commands) assert.match(item.command, /^markflowy\./)
})

test('both Markdown preview shortcuts target editable MarkFlowy views from source only', () => {
  const same = 'markflowy.openInEditor'
  const beside = 'markflowy.openInEditorToSide'
  const title = contributes.menus['editor/title'].find(
    (item: { command: string }) => item.command === same,
  )
  assert.equal(title.alt, beside)
  for (const [key, mac, command] of [
    ['ctrl+shift+v', 'cmd+shift+v', same],
    ['ctrl+k v', 'cmd+k v', beside],
  ]) {
    const binding = contributes.keybindings.find((item: { key: string }) => item.key === key)
    assert.equal(binding?.command, command)
    assert.equal(binding.mac, mac)
    assert.equal(binding.when, 'editorFocus && !notebookEditorFocused && ' + title.when)
    assert.match(binding.when, /resourceScheme == file/)
    assert.ok(binding.when.includes('/^\\.(md|markdown)$/i'))
    assert.match(binding.when, /!textCompareEditorActive && !sideBySideEditorActive/)
    assert.match(binding.when, /activeEditor == workbench\.editors\.files\.textFileEditor/)
    assert.doesNotMatch(binding.when, /markflowy\.editor/)
  }
})

test('the manifest keeps executable selection machine scoped and exposes desktop commands', () => {
  assert.equal(
    contributes.configuration.properties['markflowy.desktop.executablePath'].scope,
    'machine',
  )
  assert.equal(capabilities.untrustedWorkspaces.supported, false)
  assert.equal(contributes.keybindings[0].command, 'markflowy.openInDesktop')
  for (const menu of [
    'explorer/context',
    'editor/title/context',
    'editor/title',
    'commandPalette',
  ]) {
    assert.ok(
      contributes.menus[menu].some(
        (item: { command: string }) => item.command === 'markflowy.openInDesktop',
      ),
    )
  }
  const labels = read('package.nls.json')
  assert.deepEqual(Object.keys(labels).sort(), Object.keys(read('package.nls.zh-cn.json')).sort())
  for (const { title } of contributes.commands) assert.ok(labels[title.slice(1, -1)])
})

test('one WYSIWYG provider shares a title-bar slot and a shortcut with native source editing', () => {
  assert.deepEqual(
    contributes.customEditors.map((item: { viewType: string }) => item.viewType),
    [visualEditor],
  )
  assert.equal(textEditor, 'default')
  const title = contributes.menus['editor/title']
  const source = title.find((item: { command: string }) => item.command === 'markflowy.openSource')
  const visual = title.find(
    (item: { command: string }) => item.command === 'markflowy.openInEditor',
  )
  assert.equal(source.group, visual.group)
  assert.match(source.group, /^navigation/)
  assert.match(source.when, /activeCustomEditorId == markflowy\.editor/)
  assert.match(visual.when, /activeEditor == workbench\.editors\.files\.textFileEditor/)
  const toggle = contributes.keybindings.find(
    (item: { command: string }) => item.command === 'markflowy.toggleEditor',
  )
  assert.ok(toggle.key && toggle.mac)
  assert.match(toggle.when, /activeCustomEditorId == markflowy\.editor/)
  assert.match(toggle.when, /activeEditor == workbench\.editors\.files\.textFileEditor/)
  assert.match(toggle.when, /!textCompareEditorActive/)
})
