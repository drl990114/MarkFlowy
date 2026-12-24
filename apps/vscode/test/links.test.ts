import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { resolveEditorLink } from '../src/links.ts'

const source = resolve('docs #1/README.md')

test('resolves local paths independently of the Webview URL and preserves encoded anchors', () => {
  const file = resolve('docs #1/笔记 #1/100%.md')
  for (const href of [
    './笔记%20%231/100%25.md?view=1#%E7%AB%A0',
    pathToFileURL(file).href + '#章',
  ]) {
    assert.deepEqual(resolveEditorLink(href, source), {
      kind: 'file',
      path: file,
      fragment: '#%E7%AB%A0',
    })
  }
  assert.deepEqual(resolveEditorLink('../hello%2520world.md', source), {
    kind: 'file',
    path: resolve('hello%20world.md'),
    fragment: '',
  })
})

test('only web and mail links can leave VS Code', () => {
  for (const href of ['https://example.org/a?q=b#c', 'http://localhost:3000/', 'mailto:a@b.org']) {
    assert.deepEqual(resolveEditorLink(href, source), { kind: 'external', href })
  }
  for (const href of [
    '',
    'command:workbench.action.closeWindow',
    'vscode:extension/test',
    'JaVaScript:alert(1)',
    'data:text/html,hello',
    'https://',
    'https:example.org',
    'mailto:',
    '//server/path',
    '\\\\server\\file.md',
    'file://server/path',
    'file:////server/path',
    './%2Fserver',
    './bad%00path',
    './bad%zz',
    'a\nb',
  ]) {
    assert.equal(resolveEditorLink(href, source), undefined, href)
  }
})
