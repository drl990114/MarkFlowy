import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  editorLanguage,
  editorLanguages,
  readEditorSettings,
  toolbarItems,
} from '../src/editor-settings.ts'

const read = (name: string) =>
  JSON.parse(readFileSync(new URL('../' + name, import.meta.url), 'utf8'))
const { configuration, menus } = read('package.json').contributes
const setting = (key: string) => configuration.properties['markflowy.editor.' + key]

test('settings, defaults and localized labels agree with the Webview', () => {
  const defaults = readEditorSettings(new Map(), 'en')
  for (const [key, value] of Object.entries(defaults)) {
    const entry = setting(key)
    assert.equal(entry.scope, 'resource')
    assert.deepEqual(entry.default, key === 'language' ? 'auto' : value)
    for (const file of ['package.nls.json', 'package.nls.zh-cn.json']) {
      assert.ok(read(file)[entry.description.slice(1, -1)])
      assert.ok(read(file).followVSCode)
    }
  }
  assert.deepEqual(setting('toolbarItems').items.enum, toolbarItems)
  assert.deepEqual(setting('language').enum, ['auto', ...editorLanguages])
  assert.equal(setting('language').enumItemLabels.length, editorLanguages.length + 1)
  for (const menu of ['editor/title', 'commandPalette']) {
    const item = menus[menu].find(
      ({ command }: { command: string }) => command === 'markflowy.toggleOutline',
    )
    assert.match(item.when, /activeCustomEditorId == markflowy\.editor/)
    assert.doesNotMatch(item.when, /textFileEditor/)
  }
})

test('auto matches VS Code language variants and explicit choices always win', () => {
  for (const [host, expected] of [
    ['zh-hans', 'zh-CN'],
    ['JA-jp', 'ja'],
    ['PT_br', 'pt-BR'],
    ['fr-CA', 'fr-FR'],
    ['es-MX', 'es'],
    ['vi', 'vi'],
    ['ru-RU', 'ru'],
    ['ar', 'ar-EG'],
    ['ar-SA', 'ar-EG'],
    ['tr-TR', 'tr'],
    ['TR_tr', 'tr'],
    ['de', 'en'],
  ]) {
    assert.equal(editorLanguage('auto', host), expected)
    assert.equal(editorLanguage('invalid', host), expected)
  }
  for (const language of editorLanguages) assert.equal(editorLanguage(language, 'fr'), language)
})

test('normalize invalid workspace values and preserve the requested button order', () => {
  const config = new Map<string, unknown>([
    ['language', '"><script>'],
    ['showToolbar', false],
    ['showOutline', true],
    ['outlineDepth', 2],
    ['toolbarItems', ['italic', 'undo', false, 'unknown', 'italic', 'bold']],
  ])
  assert.deepEqual(readEditorSettings(config, 'ja'), {
    language: 'ja',
    showToolbar: false,
    showOutline: true,
    outlineDepth: 2,
    toolbarItems: ['italic', 'undo', 'bold'],
  })
  for (const depth of [0, 7, 3.5, '4', null]) {
    config.set('outlineDepth', depth)
    assert.equal(readEditorSettings(config, 'en').outlineDepth, 6)
  }
  config.set('toolbarItems', [])
  assert.deepEqual(readEditorSettings(config, 'en').toolbarItems, [])
})
