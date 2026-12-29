import { expect, it, vi } from 'vitest'
import { canInsertCapricornBlock, createCapricornBlockInsertApi } from './capricornBlockInsert'
import { createMarkdownEdit, type MarkdownEdit } from './capricornMarkdownEdit'
import type { CapricornRuntimeSession } from './capricornRuntimeAdapter'

function modernSession() {
  const query = vi.fn(() => {
    throw new Error('Unexpected access to the legacy controller')
  })
  const apply = vi.fn(async (_kind: MarkdownEdit, _text: string, current: () => boolean) => {
    await Promise.resolve()
    return current()
  })
  const edits = {
    canInsertBlock: vi.fn(() => true),
    insertBlock: vi.fn(async (_kind: 'code' | 'math', _text: string, current: () => boolean) => {
      await Promise.resolve()
      return current()
    }),
    capture: vi.fn(() => apply),
  }
  const session = {
    markdownEdits: edits,
    query,
    execute: query,
  } as unknown as CapricornRuntimeSession
  return { session, query, edits, apply }
}

it('delegates the edit and source focus to the runtime without using the controller bridge', async () => {
  const { session, query, edits, apply } = modernSession()
  const capture = createMarkdownEdit(session, () => true)
  const insert = createCapricornBlockInsertApi(session, {} as HTMLElement, () => true)!
  expect(canInsertCapricornBlock(session)).toBe(true)
  expect(await insert('math', 'x', () => true)).toBe(true)
  expect(edits.insertBlock).toHaveBeenCalledWith('math', 'x', expect.any(Function))
  expect(await capture()!('replace', '**new**', () => true)).toBe(true)
  expect(apply).toHaveBeenCalledWith('replace', '**new**', expect.any(Function))
  edits.canInsertBlock.mockReturnValue(false)
  expect(canInsertCapricornBlock(session)).toBe(false)
  expect(query).not.toHaveBeenCalled()
})

it('passes a live target guard to both runtime commands and rejects a disposed editor', async () => {
  const { session, edits } = modernSession()
  let active = true
  let current = true
  const capture = createMarkdownEdit(session, () => active)
  const insert = createCapricornBlockInsertApi(session, {} as HTMLElement, () => active)!
  const apply = capture()!
  const edit = apply('append', 'new', () => current)
  current = false
  expect(await edit).toBe(false)
  const block = insert('code', 'value', () => true)
  active = false
  expect(await block).toBe(false)
  expect(capture()).toBeUndefined()
  expect(await insert('code', '', () => true)).toBe(false)
  expect(edits.insertBlock).toHaveBeenCalledTimes(1)
  expect(edits.capture).toHaveBeenCalledTimes(1)
})
