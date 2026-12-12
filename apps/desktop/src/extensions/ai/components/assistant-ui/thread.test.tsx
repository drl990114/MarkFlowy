import {
  AssistantRuntimeProvider,
  ThreadPrimitive,
  useLocalRuntime,
  type ChatModelAdapter,
} from '@assistant-ui/react'
import { act, useMemo } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AskComposerTriggers } from '../../AskComposerTools'
import { EditorContextAttachmentAdapter } from '../../editorContextAttachmentAdapter'
import { Thread, type ComposerSendShortcut } from './thread'

vi.mock('@/commands', () => ({ commandRegistry: { execute: vi.fn() } }))
vi.mock('@/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/helper/files', () => ({
  getFileObject: () => ({ kind: 'file', id: 'note', name: 'note.md', path: '/note.md' }),
}))
vi.mock('@/stores/useEditorStore', () => {
  const state = { activeId: 'note', opened: ['note'] }
  return {
    default: Object.assign((select: (value: typeof state) => unknown) => select(state), {
      getState: () => state,
    }),
  }
})

const reactActEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }

beforeAll(() => {
  reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true
})

afterAll(() => {
  delete reactActEnvironment.IS_REACT_ACT_ENVIRONMENT
})

const noopAdapter: ChatModelAdapter = {
  async run() {
    return { content: [{ type: 'text', text: 'ok' }] }
  },
}

function TestThreadHarness({
  composerSendShortcut,
  onComposerSubmit,
}: {
  composerSendShortcut?: ComposerSendShortcut
  onComposerSubmit: () => void
}) {
  const adapter = useMemo(() => new EditorContextAttachmentAdapter(), [])
  const runtime = useLocalRuntime(noopAdapter, { adapters: { attachments: adapter } })

  return (
    <TooltipProvider>
      <AssistantRuntimeProvider runtime={runtime}>
        <ThreadPrimitive.ViewportProvider>
          <Thread
            composerSendShortcut={composerSendShortcut}
            composerTriggers={<AskComposerTriggers attachmentAdapter={adapter} disabled={false} />}
            onComposerSubmit={(event) => {
              event.preventDefault()
              onComposerSubmit()
            }}
          />
        </ThreadPrimitive.ViewportProvider>
      </AssistantRuntimeProvider>
    </TooltipProvider>
  )
}

function setTextareaValue(textarea: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  setter?.call(textarea, value)
  textarea.setSelectionRange(value.length, value.length)
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('Thread composer send shortcut', () => {
  let root: Root
  let container: HTMLDivElement

  beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
  })

  async function renderHarness(
    composerSendShortcut?: ComposerSendShortcut,
    onComposerSubmit = vi.fn(),
  ) {
    await act(async () => {
      root.render(
        <TestThreadHarness
          composerSendShortcut={composerSendShortcut}
          onComposerSubmit={onComposerSubmit}
        />,
      )
    })

    const textarea = container.querySelector('textarea')
    if (!textarea) throw new Error('Expected composer textarea to render')

    await act(async () => {
      setTextareaValue(textarea, 'hello')
    })

    return { textarea, onComposerSubmit }
  }

  it('lets the open @ menu select a file before Enter can submit the composer', async () => {
    const { textarea, onComposerSubmit } = await renderHarness()
    await act(async () => setTextareaValue(textarea, 'question @'))
    await vi.waitFor(() => {
      expect(textarea.getAttribute('aria-expanded')).toBe('true')
      expect(container.textContent).toContain('note.md')
    })
    const pressEnter = () => {
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
        }),
      )
    }
    await act(pressEnter)
    expect(onComposerSubmit).not.toHaveBeenCalled()
    expect(textarea.getAttribute('aria-expanded')).toBeNull()
    expect(container.textContent).toContain('note.md')
    await act(pressEnter)
    expect(onComposerSubmit).toHaveBeenCalledOnce()
  })

  it('defaults to Enter to send and Shift+Enter for newline', async () => {
    const { textarea, onComposerSubmit } = await renderHarness()
    expect(textarea.getAttribute('enterkeyhint')).toBe('send')

    await act(async () => {
      const shiftEnter = new KeyboardEvent('keydown', {
        key: 'Enter',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      })
      textarea.dispatchEvent(shiftEnter)
      expect(shiftEnter.defaultPrevented).toBe(false)
    })
    expect(onComposerSubmit).not.toHaveBeenCalled()

    await act(async () => {
      const enter = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      })
      textarea.dispatchEvent(enter)
      expect(enter.defaultPrevented).toBe(true)
    })
    expect(onComposerSubmit).toHaveBeenCalledTimes(1)
  })

  it('does not submit while IME composition is active', async () => {
    const { textarea, onComposerSubmit } = await renderHarness('enter')

    await act(async () => {
      const composingEnter = new KeyboardEvent('keydown', {
        key: 'Enter',
        isComposing: true,
        bubbles: true,
        cancelable: true,
      })
      textarea.dispatchEvent(composingEnter)
      expect(composingEnter.defaultPrevented).toBe(false)
    })
    expect(onComposerSubmit).not.toHaveBeenCalled()
  })

  it('supports Shift+Enter to send and Enter for newline when configured', async () => {
    const { textarea, onComposerSubmit } = await renderHarness('shift_enter')
    expect(textarea.getAttribute('enterkeyhint')).toBe('enter')

    await act(async () => {
      const enter = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      })
      textarea.dispatchEvent(enter)
      expect(enter.defaultPrevented).toBe(false)
    })
    expect(onComposerSubmit).not.toHaveBeenCalled()

    await act(async () => {
      const shiftEnter = new KeyboardEvent('keydown', {
        key: 'Enter',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      })
      textarea.dispatchEvent(shiftEnter)
      expect(shiftEnter.defaultPrevented).toBe(true)
    })
    expect(onComposerSubmit).toHaveBeenCalledTimes(1)
  })
})
