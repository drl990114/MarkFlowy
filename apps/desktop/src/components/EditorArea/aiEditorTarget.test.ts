// @vitest-environment jsdom
import { history, undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, expect, it, vi } from 'vitest'
import { sourceTarget } from './aiEditorTarget'

vi.mock('@/helper/files', () => ({ getFileObject: vi.fn() }))
let view: EditorView
afterEach(() => view.destroy())
function start() {
  view = new EditorView({
    state: EditorState.create({
      doc: 'first line\nnext',
      selection: { anchor: 5, head: 0 },
      extensions: history(),
    }),
  })
  return sourceTarget(view, () => true)!
}

it.each([
  ['caret', 'Afirst line\nnext'],
  ['replace', 'A line\nnext'],
  ['below', 'first line\n\nA\n\nnext'],
  ['append', 'first line\nnext\n\nA'],
] as const)(
  'applies %s atomically without overwriting the surrounding text',
  async (kind, expected) => {
    const target = start()
    expect(target.markdown).toBe('first')
    expect(await target.apply(kind, 'A')).toBe(true)
    expect(view.state.doc.toString()).toBe(expected)
    expect(await target.apply('replace', 'stale')).toBe(false)
    expect(undo(view)).toBe(true)
    expect(view.state.doc.toString()).toBe('first line\nnext')
  },
)
it('rejects changed selections and inactive editors', async () => {
  const target = start()
  view.dispatch({ selection: { anchor: 3 } })
  expect(await target.apply('replace', 'stale')).toBe(false)
  expect(await sourceTarget(view, () => false)!.apply('append', 'no')).toBe(false)
  expect(view.state.doc.toString()).toBe('first line\nnext')
})

it('rechecks the target after loading the source editor command', async () => {
  const edit = start().apply('replace', 'stale')
  view.dispatch({ selection: { anchor: 8 } })
  expect(await edit).toBe(false)
  expect(view.state.doc.toString()).toBe('first line\nnext')
})
