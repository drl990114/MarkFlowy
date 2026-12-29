// @vitest-environment jsdom
import { act } from '@testing-library/react'
import { afterEach, beforeAll, expect, it } from 'vitest'
import { createCapricornRuntime } from 'virtual:markflowy-capricorn-runtime'
import { createMarkdownEdit } from '@/components/EditorArea/capricornMarkdownEdit'
import { createCapricornResumeApi } from '@/components/EditorArea/capricornResume'
import type {
  CapricornRuntimeFactory,
  CapricornRuntimeSession,
} from '@/components/EditorArea/capricornRuntimeAdapter'

let session: CapricornRuntimeSession
beforeAll(() => {
  Object.defineProperties(Range.prototype, {
    getClientRects: { configurable: true, value: () => [] },
    getBoundingClientRect: { configurable: true, value: () => new DOMRect() },
  })
})
afterEach(async () => {
  await act(async () => session.destroy())
  document.body.replaceChildren()
})

it.each([
  ['replace', 'A line\n\nnext'],
  ['below', 'first line\n\nA\n\nnext'],
  ['caret', 'Afirst line\n\nnext'],
  ['append', 'first line\n\nnext\n\nA'],
] as const)(
  'applies %s to a backwards selection, rejects stale edits and supports one undo',
  async (kind, expected) => {
    const container = document.createElement('div')
    document.body.append(container)
    const markdown = 'first line\n\nnext'
    await act(async () => {
      session = (createCapricornRuntime as CapricornRuntimeFactory)(container, {
        markdown,
        mode: 'edit',
        autoFocus: false,
        virtualize: { enable: false },
      })
      expect(
        createCapricornResumeApi(session).restore({
          kind: 'capricorn',
          anchor: { path: [0, 0], offset: 5 },
          focus: { path: [0, 0], offset: 0 },
        }),
      ).toBe(true)
    })
    const apply = createMarkdownEdit(session, () => true)()!
    await act(async () => expect(await apply(kind, 'A', () => true)).toBe(true))
    expect(session.getMarkdown()).toBe(expected)
    expect(await apply('append', 'stale', () => true)).toBe(false)
    await act(async () => session.commands.undo())
    expect(session.getMarkdown()).toBe(markdown)
  },
)
