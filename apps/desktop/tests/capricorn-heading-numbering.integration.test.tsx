// @vitest-environment jsdom
import { act } from '@testing-library/react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { createCapricornRuntime } from 'virtual:markflowy-capricorn-runtime'
import {
  createCapricornRuntimeAdapter,
  type CapricornHeading,
  type CapricornRuntimeAdapter,
  type CapricornRuntimeFactory,
  type CapricornRuntimeSession,
} from '@/components/EditorArea/capricornRuntimeAdapter'

let mountedEditor: CapricornRuntimeAdapter | undefined
beforeAll(() => {
  Object.defineProperties(Range.prototype, {
    getClientRects: { configurable: true, value: () => [] },
    getBoundingClientRect: { configurable: true, value: () => new DOMRect() },
  })
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: HTMLElement) {
      return new DOMRect(0, 0, 1000, this.hasAttribute('data-test-editor-viewport') ? 640 : 24)
    },
  })
})
afterEach(async () => {
  vi.restoreAllMocks()
  await act(async () => mountedEditor?.destroy())
  mountedEditor = undefined
  document.body.replaceChildren()
})

async function mount(markdown: string) {
  const container = document.createElement('div')
  container.setAttribute('data-test-editor-viewport', '')
  Object.defineProperties(container, {
    clientHeight: { value: 640 },
    offsetHeight: { value: 640 },
    clientWidth: { value: 1000 },
  })
  document.body.append(container)
  let runtime!: CapricornRuntimeSession
  const onChange = vi.fn()
  await act(async () => {
    mountedEditor = createCapricornRuntimeAdapter({
      container,
      createRuntime: (element, options) => {
        runtime = (createCapricornRuntime as CapricornRuntimeFactory)(element, options)
        return runtime
      },
      onChange,
      options: {
        markdown, mode: 'edit', autoFocus: false,
        getScrollableContainer: () => container,
        virtualize: { enable: true, firstPaintBlockSize: 12, bufferRange: 900 },
      },
    })
  })
  return { editor: mountedEditor!, runtime, onChange }
}

it(
  'batches a long document and publishes a single outline update per edit',
  { timeout: 20000 },
  async () => {
    const count = 12000
    const markdown = Array.from(
      { length: count },
      (_, index) => `# Heading ${index + 1}\n\nParagraph ${index + 1}.`,
    ).join('\n\n')
    const { editor, runtime, onChange } = await mount(markdown)
    const snapshots = vi.fn<(headings: CapricornHeading[]) => void>()
    const unsubscribe = editor.headings.subscribe(snapshots)
    const operationTypes: string[] = []
    if (runtime.headings.batchNumbering) {
      // The new runtime owns the operation budget. The host needs only the typed API.
      runtime.query = vi.fn(() => {
        throw new Error('unexpected query')
      })
      runtime.execute = vi.fn(() => {
        throw new Error('unexpected execute')
      })
    } else {
      const read = runtime.query as unknown as (
        query: (controller: {
          privateApplyOperation: (operation: { type: string }) => unknown
        }) => void,
      ) => void
      read.call(runtime, (controller) => {
        const apply = controller.privateApplyOperation
        vi.spyOn(controller, 'privateApplyOperation').mockImplementation(function (
          this: typeof controller,
          operation,
        ) {
          operationTypes.push(operation.type)
          return apply.call(this, operation)
        })
      })
    }
    await act(async () => {
      expect(editor.headings.applyNumbering().complete).toBe(true)
    })
    expect(editor.getMarkdown()).toContain(`# ${count}、Heading ${count}\n\nParagraph ${count}.`)
    expect(snapshots).toHaveBeenCalledOnce()
    expect(snapshots.mock.lastCall?.[0]).toHaveLength(count)
    expect(snapshots.mock.lastCall?.[0].at(-1)?.number).toBe(String(count))
    expect(onChange.mock.calls.filter(([event]) => event?.documentChanged)).toHaveLength(1)
    await act(async () => {
      expect(editor.headings.removeNumbering().complete).toBe(false)
    })
    expect(editor.getMarkdown()).toBe(markdown)
    expect(snapshots).toHaveBeenCalledTimes(2)
    expect(snapshots.mock.lastCall?.[0].at(-1)?.number).toBeNull()
    expect(onChange.mock.calls.filter(([event]) => event?.documentChanged)).toHaveLength(2)
    if (runtime.headings.batchNumbering) {
      expect(runtime.query).not.toHaveBeenCalled()
      expect(runtime.execute).not.toHaveBeenCalled()
    } else {
      expect(operationTypes.filter((type) => type !== 'set_selection')).toEqual([
        'set_node',
        'set_node',
        'set_node',
        'set_node',
      ])
    }
    unsubscribe()
  },
)

it('preserves heading formatting, selection and one undo entry per batch', async () => {
  const markdown = '# Root\n\n## **Alpha**\n\n## [Beta](https://example.com)\n\n# 2026、Plan\n\nOther'
  const numbered = '# 1、Root\n\n## 1.1、**Alpha**\n\n## 1.2、[Beta](https://example.com)\n\n# 2、2026、Plan\n\nOther'
  const { editor } = await mount(markdown)
  const initialSelection = {
    kind: 'capricorn' as const,
    anchor: { path: [0, 0], offset: 3 },
    focus: { path: [0, 0], offset: 1 },
  }
  const numberedSelection = {
    ...initialSelection,
    anchor: { ...initialSelection.anchor, offset: 5 },
    focus: { ...initialSelection.focus, offset: 3 },
  }
  const headingIds = editor.headings.getAll().map((heading) => heading.id)
  const observed: boolean[] = []
  const unsubscribe = editor.headings.subscribe((headings) =>
    observed.push(headings.every((heading) => heading.number !== null)),
  )
  await act(async () => {
    expect(editor.resume?.restore(initialSelection)).toBe(true)
    expect(editor.headings.applyNumbering()).toEqual({ hasHeadings: true, complete: true })
  })
  expect(editor.getMarkdown()).toBe(numbered)
  expect(editor.resume?.capture()).toEqual(numberedSelection)
  expect(editor.headings.getAll().map((heading) => heading.id)).toEqual(headingIds)
  await act(async () => {
    expect(editor.headings.removeNumbering()).toEqual({ hasHeadings: true, complete: false })
  })
  expect(editor.getMarkdown()).toBe(markdown)
  expect(editor.resume?.capture()).toEqual(initialSelection)

  await act(async () => editor.commands.undo())
  expect(editor.getMarkdown()).toBe(numbered)
  expect(editor.resume?.capture()).toEqual(numberedSelection)
  await act(async () => editor.commands.undo())
  expect(editor.getMarkdown()).toBe(markdown)
  expect(editor.resume?.capture()).toEqual(initialSelection)
  expect(editor.getUiState().canUndo).toBe(false)
  await act(async () => editor.commands.redo())
  expect(editor.getMarkdown()).toBe(numbered)
  expect(editor.resume?.capture()).toEqual(numberedSelection)
  expect(observed).toEqual([true, false, true, false, true])
  unsubscribe()
})

it('keeps inline prefixes compatible with the runtime range edit', async () => {
  const markdown = '# [1](https://example.com)、Title\n\n# 2、Second'
  const { editor, runtime } = await mount(markdown)
  let expected = ''
  await act(async () => {
    expect(runtime.headings.removeNumbering().complete).toBe(false)
    expected = runtime.getMarkdown()
    runtime.commands.undo()
  })
  expect(runtime.getMarkdown()).toBe(markdown)
  await act(async () => {
    expect(editor.headings.removeNumbering().complete).toBe(false)
  })
  expect(editor.getMarkdown()).toBe(expected)
  await act(async () => editor.commands.undo())
  expect(editor.getMarkdown()).toBe(markdown)
})

it('keeps automatic numbering active for subsequent structural edits', async () => {
  const { editor } = await mount('## Root\n\nParagraph\n\n### Tail')
  const numbered = '## 1、Root\n\nParagraph\n\n### 1.1、Tail'
  const point = { path: [1, 0], offset: 0 }
  await act(async () => {
    expect(editor.headings.applyNumbering().complete).toBe(true)
    expect(editor.resume?.restore({ kind: 'capricorn', anchor: point, focus: point })).toBe(true)
    editor.commands.setBlockType('heading-3')
  })
  expect(editor.getMarkdown()).toBe('## 1、Root\n\n### 1.1、Paragraph\n\n### 1.2、Tail')
  await act(async () => editor.commands.undo())
  expect(editor.getMarkdown()).toBe(numbered)
})

it('leaves numbering untouched in preview', async () => {
  const markdown = '# Root\n\n## Child'
  const { editor } = await mount(markdown)
  await act(async () => editor.setMode('preview'))
  await act(async () => {
    expect(editor.headings.applyNumbering()).toEqual({ hasHeadings: true, complete: false })
  })
  expect(editor.getMarkdown()).toBe(markdown)
})
