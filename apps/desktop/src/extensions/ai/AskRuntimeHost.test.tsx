import {
  AuiProvider,
  ComposerPrimitive,
  ExportedMessageRepository,
  ThreadPrimitive,
  type ChatModelRunOptions,
  type ChatModelRunResult,
} from '@assistant-ui/react'
import { changeLng, i18nInit } from '@/i18n'
import { PlusIcon } from 'lucide-react'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AskRuntimeHost, useAskRuntimeSession } from './AskRuntimeHost'
import { AskContextBar } from './AskContextBar'
import { AskSessionHistoryBar } from './AskSessionHistory'
import type { AskRuntimeSession } from './AskWorkspaceRuntime'
import {
  ASK_HISTORY_MAX_SESSIONS,
  AskSessionLimitError,
  TauriAskThreadHistoryAdapter,
} from './askHistory'

const mocks = vi.hoisted(() => ({
  workspace: '/workspace/a',
  markdown: 'v1',
  read: vi.fn(),
  createModel: vi.fn(),
  run: vi.fn<(options: ChatModelRunOptions) => AsyncGenerator<ChatModelRunResult>>(),
  confirm: vi.fn(),
  info: vi.fn(),
  store: new Map<string, unknown>(),
}))

vi.mock('@/stores/useEditorStore', () => ({
  default: Object.assign(
    (select: (state: { folderData: { path: string }[] }) => unknown) =>
      select({ folderData: [{ path: mocks.workspace }] }),
    { getState: () => ({ activeId: 'note-a', opened: ['note-a', 'note-b'] }) },
  ),
}))
vi.mock('@/commands', () => ({ commandRegistry: { execute: vi.fn() } }))
vi.mock('@/helper/files', () => ({
  getFileObject: (id: string) => ({
    id,
    kind: 'file',
    name: `${id}.md`,
    path: `${mocks.workspace}/${id}.md`,
  }),
}))
vi.mock('@/services/dialog', () => ({ dialog: { confirm: mocks.confirm, info: mocks.info } }))
vi.mock('@/services/editor-file', () => ({ addNewMarkdownFileEdit: vi.fn() }))
vi.mock('./aiModelPreference', () => ({
  setPreferredAIModelKey: vi.fn(),
  getPreferredAIReasoningEffort: () => 'default',
}))
vi.mock('./askModelAdapter', () => ({
  createAskModelAdapter: () => {
    mocks.createModel()
    return { run: mocks.run }
  },
}))
vi.mock('./useAskModelCatalog', () => ({
  useAskModelCatalog: () => ({
    selectedModelKey: 'openai:test',
    selectedModel: { key: 'openai:test', status: 'ready' },
  }),
}))
vi.mock('@tauri-apps/plugin-store', () => ({
  LazyStore: class {
    async get(key: string) {
      return mocks.store.get(key)
    }
  },
}))
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (
    command: string,
    {
      key,
      state,
      expectedRevision,
    }: {
      key: string
      state: object
      expectedRevision: number
    },
  ) => {
    if (command === 'get_file_content') {
      mocks.read()
      return { code: 'Success', content: mocks.markdown }
    }
    expect(command).toBe('save_ask_history')
    const saved = mocks.store.get(key) as { revision?: number } | undefined
    if ((saved?.revision ?? 0) !== expectedRevision) return false
    mocks.store.set(key, structuredClone({ ...state, revision: expectedRevision + 1 }))
    return true
  },
}))

const reactActEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }

beforeAll(async () => {
  reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true
  // Use key labels for the existing session tests and real bundles for language changes.
  await i18nInit({
    lng: 'en',
    resources: { en: { translation: { ai: { clear_group_confirm_desc: '{{count}}' } } } },
  })
})
afterAll(() => { delete reactActEnvironment.IS_REACT_ACT_ENVIRONMENT })

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

describe('Ask runtime ownership', () => {
  let root: Root
  let container: HTMLDivElement
  let session: AskRuntimeSession | undefined
  let siblingMounts: number
  let runSignal: AbortSignal | undefined
  let finishRun: ReturnType<typeof deferred<void>>

  function StableSibling() {
    useEffect(() => { siblingMounts += 1 }, [])
    return <div>editor</div>
  }

  function Panel() {
    const current = useAskRuntimeSession()
    session = current
    if (!current) return null
    return (
      <AuiProvider value={current.aui}>
        <AskSessionHistoryBar disabled={current.isMutatingHistory} session={current} />
        <ThreadPrimitive.ViewportProvider>
          <ComposerPrimitive.Root onSubmit={current.handleComposerSubmit}>
            <AskContextBar
              adapter={current.attachmentAdapter}
              onSectionChange={current.clearSectionError}
              disabled={current.isPreparing}
              errors={current.attachmentErrors}
            />
            <ComposerPrimitive.Input data-testid='draft' />
          </ComposerPrimitive.Root>
        </ThreadPrimitive.ViewportProvider>
      </AuiProvider>
    )
  }

  async function render(side?: 'left' | 'right') {
    await act(async () => {
      root.render(
        <AskRuntimeHost>
          <StableSibling />
          <section data-side='left'>{side === 'left' ? <Panel /> : null}</section>
          <section data-side='right'>{side === 'right' ? <Panel /> : null}</section>
        </AskRuntimeHost>,
      )
      if (side) await import('./AskWorkspaceRuntime')
    })
  }

  async function open() {
    await render('right')
    await vi.waitFor(async () => {
      await act(async () => { await Promise.resolve() })
      expect(session).toBeDefined()
      expect(session!.runtime.thread.getState().isLoading).toBe(false)
    })
    return session!
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.workspace = '/workspace/a'
    mocks.markdown = 'v1'
    mocks.store.clear()
    localStorage.clear()
    session = undefined
    siblingMounts = 0
    runSignal = undefined
    finishRun = deferred<void>()
    mocks.run.mockImplementation(async function* ({ abortSignal }) {
      runSignal = abortSignal
      yield { content: [{ type: 'text', text: 'partial' }] }
      await Promise.race([
        finishRun.promise,
        new Promise<void>((resolve) => abortSignal.addEventListener('abort', () => resolve(), { once: true })),
      ])
      if (!abortSignal.aborted) {
        yield { content: [{ type: 'text', text: 'complete' }], status: { type: 'complete', reason: 'stop' } }
      }
    })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.restoreAllMocks()
  })

  it('keeps an explicitly chosen general conversation unassigned after its first send', async () => {
    const first = await open()
    await act(async () => {
      first.handleRightNavItemClick({ key: 'newChat', icon: PlusIcon })
    })
    expect(session!.pendingNewChatDocs?.map(({ name }) => name)).toEqual(['note-a.md', 'note-b.md'])
    await act(async () => session!.confirmNewChatForDocument(undefined))
    const { activeSessionId } = session!.getSessionsSnapshot()
    await act(async () => {
      session!.runtime.thread.composer.setText('general question')
      container
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    await act(async () => finishRun.resolve())
    expect(mocks.run).toHaveBeenCalledOnce()
    const current = session!.getSessionsSnapshot().sessions.find(({ id }) => id === activeSessionId)
    expect(current?.title).toBe('general question')
    expect(current?.document).toBeUndefined()
  })

  const doc = { id: 'note-a', name: 'note-a.md', path: '/workspace/a/note-a.md' }

  it('reports the session limit without discarding a draft or cancelling a response', async () => {
    const first = await open()
    await act(async () =>
      first.runtime.thread.append({ role: 'user', content: [{ type: 'text', text: 'question' }] }),
    )
    const active = first.getSessionsSnapshot().activeSessionId
    const other = new TauriAskThreadHistoryAdapter(mocks.workspace)
    for (let index = 1; index < ASK_HISTORY_MAX_SESSIONS; index += 1) {
      await other.createSession()
      await other.append(ExportedMessageRepository.fromArray([
        { role: 'user', content: `message ${index}`, createdAt: new Date(Date.now() + 10) },
      ]).messages[0])
    }
    const { composer } = first.runtime.thread
    await act(async () => {
      composer.setText('keep this draft')
      await composer.addAttachment(first.attachmentAdapter.createFile(doc))
      await first.confirmNewChatForDocument(doc)
    })
    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(mocks.info).toHaveBeenCalledWith(expect.objectContaining({
      content: 'ai.session_limit_reached',
    }))
    expect(first.getSessionsSnapshot().activeSessionId).toBe(active)
    expect(composer.getState().text).toBe('keep this draft')
    expect(composer.getState().attachments).toHaveLength(1)
    expect(runSignal?.aborted).toBe(false)
    await act(async () => finishRun.resolve())
  })

  it('surfaces a full workspace even when the runtime does not await a user message save', async () => {
    const first = await open()
    vi.spyOn(TauriAskThreadHistoryAdapter.prototype, 'append').mockRejectedValueOnce(
      new AskSessionLimitError(),
    )
    finishRun.resolve()
    await act(async () =>
      first.runtime.thread.append({ role: 'user', content: [{ type: 'text', text: 'question' }] }),
    )
    expect(mocks.info).toHaveBeenCalledOnce()
    expect(mocks.info).toHaveBeenCalledWith(expect.objectContaining({
      content: 'ai.session_limit_reached',
    }))
  })

  async function openWithHistory() {
    const first = await open()
    finishRun.resolve()
    for (const title of ['alpha', 'beta']) {
      await act(async () => first.confirmNewChatForDocument(doc))
      await act(async () =>
        first.runtime.thread.append({
          role: 'user',
          content: [{ type: 'text', text: title }],
        }),
      )
    }
    const { sessions, activeSessionId } = first.getSessionsSnapshot()
    expect(sessions).toHaveLength(2)
    return { first, activeSessionId, otherId: sessions.find((s) => s.id !== activeSessionId)!.id }
  }

  it('allows pinning an existing reference without rereading on every keystroke', async () => {
    const first = await open()
    const { composer } = first.runtime.thread
    await act(async () => {
      await composer.addAttachment(first.attachmentAdapter.createFile(doc))
    })
    expect(container.textContent).toContain('8000 tokens')
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="ai.pin"]')!.click(),
    )
    expect(first.attachmentAdapter.getPinned()).toHaveLength(1)
    const reads = mocks.read.mock.calls.length
    await act(async () => {
      composer.setText('x')
    })
    expect(mocks.read).toHaveBeenCalledTimes(reads)
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="ai.unpin"]')!.click(),
    )
    expect(first.attachmentAdapter.getPinned()).toHaveLength(0)
  })

  async function chooseScope(label: string) {
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[title*="note-a.md"]')!.click()
      await import('./markdownSections')
    })
    const option = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent === label,
    )
    expect(option).toBeDefined()
    await act(async () => option!.click())
  }

  async function submitDraft() {
    await act(async () => {
      container.querySelector('form')!.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      )
    })
  }

  it.each(['Plan', 'Other'])(
    'shows the error over a stale preview when the selected heading is renamed before "%s"',
    async (nextTitle) => {
      const first = await open()
      const { composer } = first.runtime.thread
      mocks.markdown = '## Plan\nPUBLIC_A\n## ' + nextTitle + '\nPRIVATE_B'
      await act(async () => {
        composer.setText('question')
        await composer.addAttachment(first.attachmentAdapter.createFile({ ...doc, pinned: true }))
      })
      await chooseScope('H2Plan')
      expect(container.textContent).toContain('8000 tokens')
      mocks.markdown = mocks.markdown.replace('## Plan', '## Renamed')
      await submitDraft()
      expect(mocks.run).not.toHaveBeenCalled()
      expect(container.querySelector('[role="alert"]')?.textContent).toBe('ai.section_missing')
      expect(container.textContent).not.toContain('8000 tokens')
      expect(composer.getState().text).toBe('question')
      expect(composer.getState().attachments).toHaveLength(1)

      await chooseScope('H2Renamed')
      expect(container.querySelector('[role="alert"]')).toBeNull()
      expect(container.textContent).toContain('8000 tokens')
      mocks.markdown = mocks.markdown.replace('PUBLIC_A', 'PUBLIC_UPDATED')
      finishRun.resolve()
      await submitDraft()
      expect(mocks.run).toHaveBeenCalledOnce()
      const sent = JSON.stringify(mocks.run.mock.calls[0][0].messages)
      expect(sent).toContain('PUBLIC_UPDATED')
      expect(sent).not.toContain('PRIVATE_B')
      expect(first.attachmentAdapter.getPinned()).toMatchObject([{ section: { title: 'Renamed' } }])
    },
  )

  it('keeps the error through retry and pinning until the user chooses the whole file', async () => {
    const first = await open()
    const { composer } = first.runtime.thread
    mocks.markdown = '## Plan\nA\n## Other\nB'
    await act(async () => {
      composer.setText('question')
      await composer.addAttachment(first.attachmentAdapter.createFile(doc))
    })
    await chooseScope('H2Plan')
    mocks.markdown = '## Plan\nA\nB'
    await submitDraft()
    expect(mocks.run).not.toHaveBeenCalled()

    const retry = deferred<void>()
    const prepare = first.attachmentAdapter.prepare.bind(first.attachmentAdapter)
    vi.spyOn(first.attachmentAdapter, 'prepare').mockImplementationOnce(async (attachments) => {
      await retry.promise
      return prepare(attachments)
    })
    await submitDraft()
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('ai.section_missing')
    expect(container.textContent).not.toContain('8000 tokens')
    await act(async () => retry.resolve())
    expect(mocks.run).not.toHaveBeenCalled()
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="ai.pin"]')!.click())
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('ai.section_missing')
    await chooseScope('ai.entire_document')
    expect(container.querySelector('[role="alert"]')).toBeNull()
    finishRun.resolve()
    await submitDraft()
    expect(mocks.run).toHaveBeenCalledOnce()
    expect(JSON.stringify(mocks.run.mock.calls[0][0].messages)).toContain('## Plan\\nA\\nB')
    expect(first.attachmentAdapter.getPinned()[0].section).toBeUndefined()
  })

  it('refreshes pinned files while preserving sent snapshots and isolates them per chat', async () => {
    const { first, activeSessionId, otherId } = await openWithHistory()
    const { composer } = first.runtime.thread
    await act(async () => {
      await composer.addAttachment(first.attachmentAdapter.createFile({ ...doc, pinned: true }))
    })
    const form = container.querySelector('form')!
    for (const version of ['chapter v1', 'chapter v2']) {
      mocks.markdown = version
      await act(async () => {
        composer.setText('question')
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      })
      expect(composer.getState().text).toBe('')
      expect(composer.getState().attachments).toHaveLength(1)
    }
    const messages = first.runtime.thread.getState().messages.filter((item) => item.role === 'user')
    expect(JSON.stringify(messages.at(-2))).toContain('chapter v1')
    expect(JSON.stringify(messages.at(-1))).toContain('chapter v2')
    await act(async () => first.switchSession(otherId))
    expect(composer.getState().attachments).toHaveLength(0)
    await act(async () => first.switchSession(activeSessionId))
    expect(composer.getState().attachments).toHaveLength(1)
    expect(first.attachmentAdapter.getPinned()).toEqual([{ ...doc, pinned: true }])
  })

  it('keeps unsent text and files on cancel and only discards them after confirmation', async () => {
    const { first, activeSessionId, otherId } = await openWithHistory()
    const { composer } = first.runtime.thread
    await act(async () => {
      composer.setText('unsent')
      await composer.addAttachment(first.attachmentAdapter.createFile(doc))
    })
    mocks.confirm.mockResolvedValueOnce('cancel').mockResolvedValueOnce('cancel')
    await act(async () => first.switchSession(otherId))
    expect(composer.getState().text).toBe('unsent')
    expect(composer.getState().attachments).toHaveLength(1)
    await act(async () => composer.setText(''))
    await act(async () => first.confirmNewChatForDocument(doc))
    expect(mocks.confirm).toHaveBeenCalledTimes(2)
    expect(first.getSessionsSnapshot().activeSessionId).toBe(activeSessionId)
    expect(composer.getState().attachments).toHaveLength(1)

    mocks.confirm.mockResolvedValueOnce('confirm')
    await act(async () => first.switchSession(otherId))
    expect(first.getSessionsSnapshot().activeSessionId).toBe(otherId)
    expect(composer.getState().attachments).toHaveLength(0)
    await act(async () => first.switchSession(activeSessionId))
    expect(mocks.confirm).toHaveBeenCalledTimes(3)
    expect(first.getSessionsSnapshot().activeSessionId).toBe(activeSessionId)
  })

  it('ignores a delayed confirmation after the draft changes', async () => {
    const { first, activeSessionId, otherId } = await openWithHistory()
    const { composer } = first.runtime.thread
    const answer = deferred<string>()
    mocks.confirm.mockReturnValueOnce(answer.promise)
    await act(async () => {
      composer.setText('old')
      const pending = first.switchSession(otherId)
      composer.setText('new')
      answer.resolve('confirm')
      await pending
    })
    expect(mocks.confirm).toHaveBeenCalledOnce()
    expect(first.getSessionsSnapshot().activeSessionId).toBe(activeSessionId)
    expect(composer.getState().text).toBe('new')
  })

  it('confirms deletion once and preserves an unrelated draft', async () => {
    const { first, activeSessionId, otherId } = await openWithHistory()
    const { composer } = first.runtime.thread
    await act(async () => composer.setText('unsent'))
    mocks.confirm.mockResolvedValueOnce('cancel').mockResolvedValueOnce('confirm')
    await act(async () => first.deleteSession(activeSessionId))
    expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({
      content: 'ai.delete_session_description ai.discard_draft_description',
    }))
    expect(first.getSessionsSnapshot().sessions).toHaveLength(2)
    await act(async () => first.deleteSession(otherId))
    expect(mocks.confirm).toHaveBeenLastCalledWith(expect.objectContaining({
      content: 'ai.delete_session_description',
    }))
    expect(mocks.confirm).toHaveBeenCalledTimes(2)
    expect(first.getSessionsSnapshot().sessions).toHaveLength(1)
    expect(first.getSessionsSnapshot().activeSessionId).toBe(activeSessionId)
    expect(composer.getState().text).toBe('unsent')
  })

  it('keeps renaming while the IME consumes Enter or Escape', async () => {
    const { first } = await openWithHistory()
    await act(async () => container.querySelector('button')!.click())
    const rename = document.querySelector<HTMLButtonElement>('button[aria-label="ai.rename_session"]')!
    await act(async () => rename.click())
    const input = document.querySelector<HTMLInputElement>('input[aria-label="ai.rename_session"]')!
    const original = input.value
    await act(async () => {
      input.dispatchEvent(new Event('compositionstart', { bubbles: true }))
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '新标题')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const press = async (key: string, keyCode?: number) => {
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true }))
      })
    }
    await press('Enter')
    await press('Escape')
    await act(async () => {
      input.dispatchEvent(new Event('compositionend', { bubbles: true }))
    })
    await press('Enter', 229)
    expect(input.isConnected).toBe(true)
    expect(first.getSessionsSnapshot().sessions.some((s) => s.title === original)).toBe(true)
    await press('Enter')
    expect(first.getSessionsSnapshot().sessions.some((s) => s.title === '新标题')).toBe(true)
  })

  it('confirms the full group count even when search hides a session', async () => {
    const { first } = await openWithHistory()
    await act(async () => container.querySelector('button')!.click())
    const search = document.querySelector<HTMLInputElement>(
      'input[aria-label="ai.search_history"]',
    )!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        search,
        'alpha',
      )
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const results = document.querySelector('[data-slot=popover-content]')!
    expect(results.textContent).toContain('alpha')
    expect(results.textContent).not.toContain('beta')
    const clear = results.querySelector<HTMLButtonElement>('button[aria-label="ai.clear_group"]')!
    mocks.confirm.mockResolvedValueOnce('cancel').mockResolvedValueOnce('confirm')
    await act(async () => clear.click())
    expect(mocks.confirm).toHaveBeenCalledWith(expect.objectContaining({ content: '2' }))
    expect(first.getSessionsSnapshot().sessions).toHaveLength(2)
    await act(async () => clear.click())
    expect(first.getSessionsSnapshot().sessions.filter((item) => item.document)).toHaveLength(0)
  })

  it('starts lazily and retains the draft and editor attachments when the view moves or hides', async () => {
    await render()
    expect(mocks.createModel).not.toHaveBeenCalled()
    const first = await open()
    const reference = { id: 'note', name: 'note.md', path: '/workspace/a/note.md' }
    await act(async () => {
      first.runtime.thread.composer.setText('unfinished question')
      await first.runtime.thread.composer.addAttachment(first.attachmentAdapter.createFile(reference))
    })
    const attachmentId = first.runtime.thread.composer.getState().attachments[0].id

    await render('left')
    expect(session!.runtime).toBe(first.runtime)
    expect((container.querySelector('[data-testid=draft]') as HTMLTextAreaElement).value).toBe('unfinished question')
    await render()
    await render('right')
    expect(session!.runtime).toBe(first.runtime)
    expect(first.runtime.thread.composer.getState().attachments).toHaveLength(1)
    expect(session!.attachmentAdapter.getReference(attachmentId)).toEqual(reference)
    expect(mocks.createModel).toHaveBeenCalledTimes(1)
    expect(siblingMounts).toBe(1)
  })

  it('continues an active response while the view moves and while it is absent', async () => {
    const first = await open()
    await act(async () => first.runtime.thread.append({ role: 'user', content: [{ type: 'text', text: 'question' }] }))
    expect(runSignal?.aborted).toBe(false)
    await render('left')
    await render()
    expect(runSignal?.aborted).toBe(false)
    await act(async () => finishRun.resolve())
    await render('right')
    expect(session!.runtime).toBe(first.runtime)
    expect(session!.runtime.thread.getState().messages.at(-1)?.content).toEqual([{ type: 'text', text: 'complete' }])
    expect(mocks.run).toHaveBeenCalledTimes(1)
  })

  it('retranslates attachment errors in place without sending or losing the draft', async () => {
    await changeLng('tr')
    try {
      const first = await open()
      const { composer } = first.runtime.thread
      await act(async () => {
        composer.setText('unsent question')
        await composer.addAttachment(first.attachmentAdapter.createFile(doc))
      })
      const attachmentId = composer.getState().attachments[0].id
      const prepare = vi.spyOn(first.attachmentAdapter, 'prepare').mockResolvedValue({
        ok: false,
        failures: [{ ...doc, attachmentId, code: 'missing' }],
      })
      await act(async () => {
        container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      })
      const alert = container.querySelector('[role="alert"]')
      expect(alert?.textContent).toBe('Dosya artık mevcut değil')
      const reads = mocks.read.mock.calls.length
      await act(async () => { await changeLng('ar-EG') })
      expect(container.querySelector('[role="alert"]')).toBe(alert)
      expect(alert?.textContent).toBe('الملف لم يعد موجودًا')
      expect(composer.getState().text).toBe('unsent question')
      expect(composer.getState().attachments.map(({ id }) => id)).toEqual([attachmentId])
      expect(prepare).toHaveBeenCalledOnce()
      expect(mocks.read).toHaveBeenCalledTimes(reads)
      expect(mocks.run).not.toHaveBeenCalled()
    } finally {
      await act(async () => { await changeLng('en') })
    }
  })

  it('finishes attachment preparation after view remount without dropping or sending the draft twice', async () => {
    const first = await open()
    const prepared = deferred<{ ok: true }>()
    vi.spyOn(first.attachmentAdapter, 'prepare').mockReturnValue(prepared.promise)
    await act(async () => first.runtime.thread.composer.setText('send after preparing'))
    await act(async () => {
      container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(session!.isPreparing).toBe(true)
    await render('left')
    expect(session!.isPreparing).toBe(true)
    await render()
    await act(async () => prepared.resolve({ ok: true }))
    await render('right')
    expect(session!.isPreparing).toBe(false)
    expect(mocks.run).toHaveBeenCalledTimes(1)
    expect(session!.runtime.thread.getState().messages[0].content).toEqual([{ type: 'text', text: 'send after preparing' }])
    expect(session!.getSessionsSnapshot().sessions[0].document?.name).toBe('note-a.md')
  })

  it('finishes an in-flight history mutation after the view moves', async () => {
    const first = await open()
    await act(async () => {
      first.runtime.thread.import(ExportedMessageRepository.fromArray([
        { id: 'user', role: 'user', content: 'question' },
        { id: 'assistant', role: 'assistant', content: 'answer' },
      ]))
    })
    const deleted = deferred<void>()
    vi.spyOn(TauriAskThreadHistoryAdapter.prototype, 'delete').mockReturnValue(deleted.promise)
    await act(async () => first.handleDeleteTurn('assistant'))
    await render('left')
    expect(session!.isMutatingHistory).toBe(true)
    await act(async () => deleted.resolve())
    expect(session!.isMutatingHistory).toBe(false)
    expect(session!.runtime.thread.getState().messages).toEqual([])
  })

  it('cancels the old workspace run and creates a clean session when the workspace changes', async () => {
    const first = await open()
    await act(async () => first.runtime.thread.append({ role: 'user', content: [{ type: 'text', text: 'question' }] }))
    const previousSignal = runSignal
    await act(async () => first.runtime.thread.composer.setText('old workspace draft'))
    mocks.workspace = '/workspace/b'
    await render('right')
    expect(previousSignal?.aborted).toBe(true)
    expect(session!.runtime).not.toBe(first.runtime)
    expect(session!.runtime.thread.composer.getState().text).toBe('')
    expect(mocks.createModel).toHaveBeenCalledTimes(2)
  })

  it('invalidates pending preparation when the workspace host is destroyed', async () => {
    const first = await open()
    const prepared = deferred<{ ok: true }>()
    vi.spyOn(first.attachmentAdapter, 'prepare').mockReturnValue(prepared.promise)
    const reset = vi.spyOn(first.attachmentAdapter, 'reset')
    await act(async () => first.runtime.thread.composer.setText('do not send'))
    await act(async () => {
      container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    await act(async () => root.render(null))
    await act(async () => prepared.resolve({ ok: true }))
    expect(reset).toHaveBeenCalledOnce()
    expect(mocks.run).not.toHaveBeenCalled()
  })
})
