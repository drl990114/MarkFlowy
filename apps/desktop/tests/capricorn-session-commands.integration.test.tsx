// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { createCapricornRuntime } from 'virtual:markflowy-capricorn-runtime'
import {
  createCapricornRuntimeAdapter,
  type CapricornRuntimeAdapter,
  type CapricornRuntimeFactory,
  type CapricornRuntimeOptions,
  type CapricornRuntimeSession,
} from '@/components/EditorArea/capricornRuntimeAdapter'

let editor: CapricornRuntimeAdapter
beforeAll(() => {
  Object.defineProperties(Range.prototype, {
    getClientRects: { configurable: true, value: () => [] },
    getBoundingClientRect: { configurable: true, value: () => new DOMRect() },
  })
})
afterEach(async () => {
  await act(async () => editor?.destroy())
  document.body.replaceChildren()
})

async function mount(markdown: string, copilot?: CapricornRuntimeOptions['copilot']) {
  const container = document.createElement('div')
  document.body.append(container)
  let commands: CapricornRuntimeOptions['commands']
  let session!: CapricornRuntimeSession
  await act(async () => {
    editor = createCapricornRuntimeAdapter({
      container,
      createRuntime: (element, options) => {
        commands = options?.commands
        session = (createCapricornRuntime as CapricornRuntimeFactory)(element, options)
        session.query = () => {
          throw new Error('unexpected controller read')
        }
        session.execute = () => {
          throw new Error('unexpected legacy command')
        }
        return session
      },
      options: { markdown, copilot, mode: 'edit', autoFocus: false, virtualize: { enable: false } },
      onChange: vi.fn(),
    })
  })
  return {
    session,
    run: (id: string) => commands?.find((command) => command.id === id)?.execute({}),
  }
}

it('exposes the public session APIs used by Desktop without relying on legacy fallbacks', async () => {
  const { session } = await mount('Hello')
  expect(session.navigation?.captureViewport).toBeTypeOf('function')
  expect(session.navigation?.restoreViewport).toBeTypeOf('function')
  expect(session.markdownSelection?.snapshot).toBeTypeOf('function')
  expect(session.markdownEdits?.capture).toBeTypeOf('function')
  expect(session.headings.batchNumbering).toBe(true)
  expect(session.commands.insertTableRow).toBeTypeOf('function')
  expect(session.commands.runCopilot).toBeTypeOf('function')
})

it.each(['Above', 'Below'])(
  'runs the host row command %s and undoes it in one step',
  async (side) => {
    const markdown = '| Head | Other |\n| --- | --- |\n| A | B |\n| C | D |'
    const { run } = await mount(markdown)
    const cell = { path: [1, 0, 0], offset: 1 }
    await act(async () => {
      expect(editor.resume!.restore({ kind: 'capricorn', anchor: cell, focus: cell })).toBe(true)
      expect(run('host.table.insertRow' + side)).toBe(true)
    })
    const lines = editor.getMarkdown().trim().split('\n')
    expect(lines).toHaveLength(5)
    expect(lines[side === 'Above' ? 2 : 3].replace(/\s/g, '')).toBe('|||')
    await act(async () => editor.commands.undo())
    expect(editor.getMarkdown().trim()).toBe(markdown)
    expect(editor.getUiState().canUndo).toBe(false)
  },
)

it('requests and dismisses a manual completion without editing the document', async () => {
  const generateText = vi.fn(async function* ({ signal }: { signal: AbortSignal }) {
    yield ' world'
    if (!signal.aborted)
      await new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve(), { once: true }),
      )
  })
  await mount('Hello', { generateText })
  const point = { path: [0, 0], offset: 5 }
  await act(async () => {
    editor.focus()
    expect(editor.resume!.restore({ kind: 'capricorn', anchor: point, focus: point })).toBe(true)
    editor.copilotCommand!('request')
  })
  await waitFor(() =>
    expect(generateText).toHaveBeenCalledWith(
      expect.objectContaining({ triggerKind: 'explicit', currentBlockBefore: 'Hello' }),
    ),
  )
  const { signal } = generateText.mock.calls.at(-1)![0]
  expect(signal.aborted).toBe(false)
  await act(async () => editor.copilotCommand!('dismiss'))
  expect(signal.aborted).toBe(true)
  expect(editor.getMarkdown()).toBe('Hello')
  expect(editor.getUiState().canUndo).toBe(false)
})
