import { commandRegistry } from '@/commands'
import type { RightNavItem } from '@/components/SideBar/SideBarHeader'
import { EVENT } from '@/constants'
import { t as translate, useTranslation } from '@/i18n'
import { dialog } from '@/services/dialog'
import { addNewMarkdownFileEdit } from '@/services/editor-file'
import {
  AssistantRuntimeProvider,
  useAui,
  useAuiState,
  useLocalRuntime,
  type AssistantClient,
  type AssistantRuntime,
  type ThreadHistoryAdapter,
} from '@assistant-ui/react'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  ASK_HISTORY_MAX_SESSIONS,
  AskSessionLimitError,
  TauriAskThreadHistoryAdapter,
  deleteHistoryMessages,
  exportAskHistoryMarkdown,
  migrateLegacyAskStorage,
  type AskSessionDocument,
  type AskSessionsSnapshot,
} from './askHistory'
import { createAskModelAdapter } from './askModelAdapter'
import {
  getActiveEditorContextReference,
  getEditorContextIdentity,
  getOpenedEditorContextReferences,
  type EditorContextErrorCode,
  type EditorContextReference,
} from './editorContext'
import { EditorContextAttachmentAdapter } from './editorContextAttachmentAdapter'
import { createAIModelKey, normalizeAIProviderId } from './aiProvidersService'
import { setPreferredAIModelKey } from './aiModelPreference'
import { formatQuoteForAiComposer, useAIQuoteBridge } from './aiQuoteBridge'
import { useAskModelCatalog } from './useAskModelCatalog'

export interface AskRuntimeSession {
  aui: AssistantClient
  runtime: AssistantRuntime
  attachmentAdapter: EditorContextAttachmentAdapter
  modelState: ReturnType<typeof useAskModelCatalog>
  isPreparing: boolean
  isMutatingHistory: boolean
  attachmentErrors: Record<string, EditorContextErrorCode>
  clearSectionError: (attachmentId: string) => void
  readyToSend: boolean
  getSessionsSnapshot: () => AskSessionsSnapshot
  refreshSessions: () => Promise<AskSessionsSnapshot>
  subscribeSessions: (listener: () => void) => () => void
  pendingNewChatDocs: EditorContextReference[] | null
  closeNewChatPicker: () => void
  confirmNewChatForDocument: (doc?: EditorContextReference) => Promise<void>
  switchSession: (sessionId: string) => Promise<void>
  deleteSession: (sessionId: string) => Promise<void>
  renameSession: (sessionId: string, title: string) => Promise<void>
  moveSessionToDocument: (sessionId: string, document?: AskSessionDocument) => Promise<void>
  clearDocumentGroupSessions: (
    documentKey: string | undefined,
    label: string,
    ids: readonly string[],
  ) => Promise<void>
  handleComposerSubmit: (event: FormEvent<HTMLFormElement>) => void
  handleDeleteTurn: (messageId: string) => void
  handleRightNavItemClick: (item: RightNavItem) => void
}

interface AskWorkspaceRuntimeProps {
  workspaceKey: string
  onSessionChange: (session: AskRuntimeSession) => void
}

const AskWorkspaceRuntime = memo(function AskWorkspaceRuntime({
  workspaceKey,
  onSessionChange,
}: AskWorkspaceRuntimeProps) {
  const attachmentAdapter = useMemo(() => new EditorContextAttachmentAdapter(), [])
  const chatModel = useMemo(() => createAskModelAdapter(), [])
  const history = useMemo(() => createMigratingHistoryAdapter(workspaceKey), [workspaceKey])
  const runtime = useLocalRuntime(chatModel, {
    adapters: { attachments: attachmentAdapter, history },
  })

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <AskSessionController
        attachmentAdapter={attachmentAdapter}
        history={history}
        onSessionChange={onSessionChange}
        runtime={runtime}
      />
    </AssistantRuntimeProvider>
  )
})

export default AskWorkspaceRuntime

function reportHistoryError(error: unknown) {
  if (error instanceof AskSessionLimitError) {
    void dialog.info({
      title: translate('ai.history'),
      content: translate('ai.session_limit_reached', { limit: ASK_HISTORY_MAX_SESSIONS }),
    })
  } else {
    void dialog.info({ title: translate('ai.history_change_failed') })
  }
}

function createMigratingHistoryAdapter(workspaceKey: string) {
  const adapter = new TauriAskThreadHistoryAdapter(workspaceKey)
  let migration: Promise<void> | undefined
  const ensureMigration = () => {
    migration ??= migrateLegacyAskStorage({
      workspaceKey,
      setModelPreference: (provider, model) => {
        const providerId = normalizeAIProviderId(provider)
        if (providerId && model.trim()) {
          setPreferredAIModelKey(createAIModelKey(providerId, model))
        }
      },
    })
      .then(() => undefined)
      .catch(() => undefined)
    return migration
  }

  return {
    load: async () => {
      await ensureMigration()
      return adapter.load()
    },
    listSessions: async () => {
      await ensureMigration()
      return adapter.listSessions()
    },
    checkSessionCapacity: async () => {
      await ensureMigration()
      return adapter.checkSessionCapacity()
    },
    createSession: async (document?: AskSessionDocument) => {
      await ensureMigration()
      return adapter.createSession(document)
    },
    switchSession: async (sessionId: string) => {
      await ensureMigration()
      return adapter.switchSession(sessionId)
    },
    deleteSession: async (sessionId: string) => {
      await ensureMigration()
      return adapter.deleteSession(sessionId)
    },
    assignSessionDocument: async (sessionId: string, document?: AskSessionDocument) => {
      await ensureMigration()
      return adapter.assignSessionDocument(sessionId, document)
    },
    renameSession: async (sessionId: string, title: string) => {
      await ensureMigration()
      return adapter.renameSession(sessionId, title)
    },
    deleteSessionsByDocumentKey: async (
      documentKey: string | undefined,
      ids: readonly string[],
    ) => {
      await ensureMigration()
      return adapter.deleteSessionsByDocumentKey(documentKey, ids)
    },
    subscribe: (listener: () => void) => adapter.subscribe(listener),
    getSnapshot: () => adapter.getSnapshot(),
    // LocalRuntime doesn't await user-message persistence. A deleted session
    // may need a new slot if another window has since filled this workspace.
    append: (item) =>
      adapter
        .append(
          item,
          item.message.role === 'user'
            ? toSessionDocument(getActiveEditorContextReference())
            : undefined,
        )
        .catch(reportHistoryError),
    delete: (items) => adapter.delete(items),
    clear: () => adapter.clear(),
    setHead: (headId: string | null | undefined) => adapter.setHead(headId),
  } satisfies ThreadHistoryAdapter & {
    listSessions: TauriAskThreadHistoryAdapter['listSessions']
    checkSessionCapacity: TauriAskThreadHistoryAdapter['checkSessionCapacity']
    createSession: TauriAskThreadHistoryAdapter['createSession']
    switchSession: TauriAskThreadHistoryAdapter['switchSession']
    deleteSession: TauriAskThreadHistoryAdapter['deleteSession']
    assignSessionDocument: TauriAskThreadHistoryAdapter['assignSessionDocument']
    renameSession: TauriAskThreadHistoryAdapter['renameSession']
    deleteSessionsByDocumentKey: TauriAskThreadHistoryAdapter['deleteSessionsByDocumentKey']
    subscribe: TauriAskThreadHistoryAdapter['subscribe']
    getSnapshot: TauriAskThreadHistoryAdapter['getSnapshot']
    clear: () => Promise<void>
    setHead: (headId: string | null | undefined) => Promise<void>
  }
}

function toSessionDocument(reference?: EditorContextReference): AskSessionDocument | undefined {
  if (!reference) return undefined
  return {
    key: getEditorContextIdentity(reference),
    name: reference.name,
    ...(reference.path ? { path: reference.path } : {}),
  }
}

type AskHistory = ReturnType<typeof createMigratingHistoryAdapter>

type HistoryChange =
  | { type: 'new'; doc?: EditorContextReference }
  | { type: 'switch'; id: string }
  | { type: 'delete'; id: string }
  | { type: 'clear'; documentKey?: string; label: string; ids: readonly string[] }

function confirmHistoryChange(
  change: HistoryChange,
  snapshot: AskSessionsSnapshot,
  discardDraft: boolean,
  t: ReturnType<typeof useTranslation>['t'],
) {
  const deleting = change.type === 'delete' || change.type === 'clear'
  if (!deleting && !discardDraft) return
  const draftWarning = discardDraft ? t('ai.discard_draft_description') : ''
  let title = t('ai.discard_draft_title')
  let content = draftWarning
  if (change.type === 'clear') {
    title = t('ai.clear_group_confirm_title')
    content = t('ai.clear_group_confirm_desc', { name: change.label, count: change.ids.length })
  } else if (change.type === 'delete') {
    const target = snapshot.sessions.find((item) => item.id === change.id)
    title = t('ai.delete_session')
    content = t('ai.delete_session_description', { name: target?.title || t('ai.untitled_chat') })
  }
  return dialog.confirm({
    title,
    content: deleting && draftWarning ? `${content} ${draftWarning}` : content,
    actions: [
      { id: 'cancel', label: t('ai.cancel'), autoFocus: true },
      { id: 'confirm', label: deleting ? t('ai.delete') : t('ai.discard_draft'), danger: true },
    ],
  })
}

async function applyHistoryChange(history: AskHistory, change: HistoryChange) {
  switch (change.type) {
    case 'new':
      return history.createSession(toSessionDocument(change.doc))
    case 'switch':
      return history.switchSession(change.id)
    case 'delete':
      return history.deleteSession(change.id)
    case 'clear':
      return history.deleteSessionsByDocumentKey(change.documentKey, change.ids)
  }
}

function AskSessionController({
  attachmentAdapter,
  history,
  onSessionChange,
  runtime,
}: {
  attachmentAdapter: EditorContextAttachmentAdapter
  history: AskHistory
  onSessionChange: (session: AskRuntimeSession) => void
  runtime: AssistantRuntime
}) {
  const { t } = useTranslation()
  const api = useAui()
  const modelState = useAskModelCatalog()
  const composerAttachments = useAuiState((state) => state.composer.attachments)
  const [isPreparing, setIsPreparing] = useState(false)
  const [isMutatingHistory, setIsMutatingHistory] = useState(false)
  const [attachmentErrors, setAttachmentErrors] = useState<Record<string, EditorContextErrorCode>>({})
  const clearSectionError = useCallback((attachmentId: string) => {
    setAttachmentErrors((current) => {
      if (current[attachmentId] !== 'section-missing') return current
      const next = { ...current }
      delete next[attachmentId]
      return next
    })
  }, [])
  const [pendingNewChatDocs, setPendingNewChatDocs] = useState<EditorContextReference[] | null>(
    null,
  )
  const preparingRef = useRef(false)
  // Keep only references in memory. Never silently reactivate file access on restart.
  const sessionPins = useRef(new Map<string, EditorContextReference[]>())
  const restorePins = useCallback(
    async (pins: EditorContextReference[]) => {
      for (const pin of pins) {
        if (!mountedRef.current) return
        await runtime.thread.composer.addAttachment(attachmentAdapter.createFile(pin))
      }
    },
    [runtime, attachmentAdapter],
  )
  const historyMutationRef = useRef(false)
  const mountedRef = useRef(false)
  const submissionEpochRef = useRef(0)
  const readyToSend = modelState.selectedModel?.status === 'ready'
  const latestModel = useRef(modelState.selectedModelKey)
  useEffect(() => {
    latestModel.current = readyToSend ? modelState.selectedModelKey : undefined
  }, [readyToSend, modelState.selectedModelKey])
  const pendingQuote = useAIQuoteBridge((state) => state.pendingQuote)
  const consumeQuote = useAIQuoteBridge((state) => state.consumeQuote)

  useEffect(() => {
    if (!pendingQuote || isMutatingHistory) return
    const composer = api.composer()
    const nextText = formatQuoteForAiComposer(
      pendingQuote.text,
      composer.getState().text,
      pendingQuote.fileName,
    )
    composer.setText(nextText)
    consumeQuote(pendingQuote.id)
    requestAnimationFrame(() => {
      const textarea = document.querySelector<HTMLTextAreaElement>('.aui-thread-root textarea')
      if (!textarea) return
      textarea.focus()
      const end = textarea.value.length
      textarea.setSelectionRange(end, end)
    })
  }, [api, consumeQuote, isMutatingHistory, pendingQuote])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      submissionEpochRef.current += 1
      preparingRef.current = false
      historyMutationRef.current = false
      attachmentAdapter.reset()
      runtime.thread.cancelRun()
    }
  }, [attachmentAdapter, runtime.thread])

  useEffect(() => {
    const getHeadId = () => runtime.thread.getState().messages.at(-1)?.id
    let previousHeadId = getHeadId()
    return runtime.thread.subscribe(() => {
      const headId = getHeadId()
      if (headId === previousHeadId) return
      previousHeadId = headId
      void history.setHead(headId)
    })
  }, [history, runtime.thread])

  useEffect(() => {
    const activeIds = new Set(composerAttachments.map(({ id }) => id))
    setAttachmentErrors((current) => {
      const next = Object.fromEntries(
        Object.entries(current).filter(([attachmentId]) => activeIds.has(attachmentId)),
      )
      return Object.keys(next).length === Object.keys(current).length ? current : next
    })
  }, [composerAttachments])

  const handleComposerSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (
        preparingRef.current ||
        historyMutationRef.current ||
        !readyToSend ||
        !modelState.selectedModelKey
      ) {
        return
      }

      const submissionEpoch = ++submissionEpochRef.current
      preparingRef.current = true
      setIsPreparing(true)
      const composer = runtime.thread.composer
      const submittedState = composer.getState()
      const submittedText = submittedState.text
      const submittedAttachmentIds = submittedState.attachments.map(({ id }) => id)
      void attachmentAdapter
        .prepare(submittedState.attachments)
        .then((result) => {
          if (!mountedRef.current || submissionEpochRef.current !== submissionEpoch) return

          const currentState = composer.getState()
          if (
            currentState.text !== submittedText ||
            !sameStringArray(
              currentState.attachments.map(({ id }) => id),
              submittedAttachmentIds,
            )
          ) {
            return
          }

          if (!result.ok) {
            setAttachmentErrors(
              Object.fromEntries(
                result.failures.flatMap((failure) =>
                  failure.attachmentId ? [[failure.attachmentId, failure.code]] : [],
                ),
              ),
            )
            return
          }

          if (latestModel.current !== modelState.selectedModelKey) return
          if (!composer.getState().canSend) return
          const pins = attachmentAdapter.getPinned()
          composer.send()
          setAttachmentErrors({})
          return restorePins(pins)
        })
        .catch(() => {
          if (mountedRef.current && submissionEpochRef.current === submissionEpoch)
            void dialog.info({ title: t('ai.attachment_unreadable') })
        })
        .finally(() => {
          if (!mountedRef.current || submissionEpochRef.current !== submissionEpoch) return
          preparingRef.current = false
          setIsPreparing(false)
        })
    },
    [runtime, attachmentAdapter, modelState.selectedModelKey, readyToSend, restorePins, t],
  )

  const handleDeleteTurn = useCallback(
    (messageId: string) => {
      if (preparingRef.current || historyMutationRef.current) return
      const repository = runtime.thread.export()
      const current = repository.messages.find(({ message }) => message.id === messageId)
      if (!current) return
      const userId =
        current.message.role === 'user'
          ? current.message.id
          : repository.messages.find(({ message }) => message.id === current.parentId)?.message
                .role === 'user'
            ? current.parentId
            : undefined
      if (!userId) return

      const removedIds = new Set([userId])
      repository.messages.forEach((item) => {
        if (item.parentId === userId && item.message.role === 'assistant') {
          removedIds.add(item.message.id)
        }
      })
      const removedItems = repository.messages.filter(({ message }) => removedIds.has(message.id))
      const next = deleteHistoryMessages(repository, removedIds)
      historyMutationRef.current = true
      setIsMutatingHistory(true)
      void history
        .delete(removedItems)
        .then(() => {
          if (mountedRef.current) runtime.thread.import(next)
        })
        .catch(() => undefined)
        .finally(() => {
          historyMutationRef.current = false
          if (mountedRef.current) setIsMutatingHistory(false)
        })
    },
    [history, runtime.thread],
  )

  const changeHistory = useCallback(
    async (change: HistoryChange) => {
      if (!mountedRef.current || preparingRef.current || historyMutationRef.current) return
      const snapshot = history.getSnapshot()
      const active = snapshot.activeSessionId
      if (change.type === 'switch' && active === change.id) return
      if (
        (change.type === 'switch' || change.type === 'delete') &&
        !snapshot.sessions.some((item) => item.id === change.id)
      ) return
      const leavesActive =
        change.type === 'clear'
          ? change.ids.includes(active)
          : change.type !== 'delete' || change.id === active
      const composer = runtime.thread.composer
      const { text, attachments } = composer.getState()
      const ids = attachments.map(({ id }) => id)
      const epoch = ++submissionEpochRef.current
      const stillMounted = () => mountedRef.current && submissionEpochRef.current === epoch
      const stillCurrent = () => {
        if (history.getSnapshot().activeSessionId !== active) return false
        if (!leavesActive) return true
        const current = composer.getState()
        return (
          current.text === text &&
          sameStringArray(current.attachments.map(({ id }) => id), ids)
        )
      }

      historyMutationRef.current = true
      setIsMutatingHistory(true)
      try {
        const pins = attachmentAdapter.getPinned()
        const discardDraft = leavesActive && (text.length > 0 || ids.length > pins.length)
        if (
          change.type === 'new' &&
          (discardDraft ||
            runtime.thread.getState().isRunning ||
            snapshot.sessions.length >= ASK_HISTORY_MAX_SESSIONS)
        ) {
          // Check before asking to discard a draft or cancelling a response.
          // The write checks again in case a different window wins the slot.
          await history.checkSessionCapacity()
          if (!stillMounted() || !stillCurrent()) return
        }
        const confirm = confirmHistoryChange(change, snapshot, discardDraft, t)
        if (confirm && (await confirm) !== 'confirm') return
        // A delayed confirmation must not discard a newer draft or stop a different session.
        if (!stillMounted() || !stillCurrent()) return
        if (leavesActive) {
          runtime.thread.cancelRun()
          await waitForThreadIdle(runtime)
          if (!stillMounted() || !stillCurrent()) return
        }
        const result = await applyHistoryChange(history, change)
        if (!stillMounted() || !result) return
        if ('switchedActive' in result && !result.switchedActive) return
        if (pins.length) sessionPins.current.set(active, pins)
        else sessionPins.current.delete(active)
        const current = history.getSnapshot()
        for (const key of sessionPins.current.keys()) {
          if (!current.sessions.some((item) => item.id === key)) sessionPins.current.delete(key)
        }
        await composer.reset()
        attachmentAdapter.reset()
        setAttachmentErrors({})
        if (result.repository.messages.length > 0) runtime.thread.import(result.repository)
        else runtime.thread.reset()
        await restorePins(sessionPins.current.get(current.activeSessionId) ?? [])
      } catch (error) {
        if (stillMounted()) reportHistoryError(error)
      } finally {
        historyMutationRef.current = false
        if (mountedRef.current) setIsMutatingHistory(false)
      }
    },
    [attachmentAdapter, history, restorePins, runtime, t],
  )

  const confirmNewChatForDocument = useCallback(
    (doc?: EditorContextReference) => {
      setPendingNewChatDocs(null)
      return changeHistory({ type: 'new', doc })
    },
    [changeHistory],
  )

  const startNewConversation = useCallback(async () => {
    if (historyMutationRef.current) return
    const openedDocs = getOpenedEditorContextReferences()
    if (openedDocs.length >= 2) {
      setPendingNewChatDocs(openedDocs)
      return
    }
    await confirmNewChatForDocument(openedDocs[0])
  }, [confirmNewChatForDocument])

  const closeNewChatPicker = useCallback(() => {
    setPendingNewChatDocs(null)
  }, [])

  const switchSession = useCallback(
    (id: string) => changeHistory({ type: 'switch', id }),
    [changeHistory],
  )

  const deleteSession = useCallback(
    (id: string) => changeHistory({ type: 'delete', id }),
    [changeHistory],
  )

  const renameSession = useCallback(
    async (sessionId: string, title: string) => {
      if (historyMutationRef.current) return
      await history.renameSession(sessionId, title)
    },
    [history],
  )

  const moveSessionToDocument = useCallback(
    async (sessionId: string, document?: AskSessionDocument) => {
      if (historyMutationRef.current) return
      await history.assignSessionDocument(sessionId, document)
    },
    [history],
  )

  const clearDocumentGroupSessions = useCallback(
    (documentKey: string | undefined, label: string, ids: readonly string[]) =>
      changeHistory({ type: 'clear', documentKey, label, ids }),
    [changeHistory],
  )

  const exportConversation = useCallback(async () => {
    if (historyMutationRef.current) return
    const repository = runtime.thread.export()
    const markdown = exportAskHistoryMarkdown(repository)
    if (!markdown) {
      await dialog.info({ title: t('ai.export_conversation'), content: t('ai.export_empty') })
      return
    }
    await addNewMarkdownFileEdit({ fileName: 'ai-ask.md', content: markdown })
  }, [runtime.thread, t])

  const handleRightNavItemClick = useCallback(
    (item: RightNavItem) => {
      if (item.key === 'newChat') void startNewConversation()
      else if (item.key === 'exportChats') void exportConversation()
      else if (item.key === 'settings') {
        commandRegistry.execute(EVENT.app_openSetting, { category: 'ai' })
      }
    },
    [exportConversation, startNewConversation],
  )

  const session = useMemo<AskRuntimeSession>(() => ({
    aui: api,
    runtime,
    attachmentAdapter,
    modelState,
    isPreparing,
    isMutatingHistory,
    attachmentErrors,
    clearSectionError,
    readyToSend,
    getSessionsSnapshot: history.getSnapshot,
    refreshSessions: history.listSessions,
    subscribeSessions: history.subscribe,
    pendingNewChatDocs,
    closeNewChatPicker,
    confirmNewChatForDocument,
    switchSession,
    deleteSession,
    renameSession,
    moveSessionToDocument,
    clearDocumentGroupSessions,
    handleComposerSubmit,
    handleDeleteTurn,
    handleRightNavItemClick,
  }), [
    api,
    runtime,
    attachmentAdapter,
    modelState,
    isPreparing,
    isMutatingHistory,
    attachmentErrors,
    clearSectionError,
    readyToSend,
    history,
    pendingNewChatDocs,
    closeNewChatPicker,
    confirmNewChatForDocument,
    switchSession,
    deleteSession,
    renameSession,
    moveSessionToDocument,
    clearDocumentGroupSessions,
    handleComposerSubmit,
    handleDeleteTurn,
    handleRightNavItemClick,
  ])

  useEffect(() => onSessionChange(session), [onSessionChange, session])
  return null
}

function sameStringArray(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

async function waitForThreadIdle(runtime: AssistantRuntime): Promise<void> {
  if (!runtime.thread.getState().isRunning) return

  await new Promise<void>((resolve) => {
    let unsubscribe: () => void = () => undefined
    const finishIfIdle = () => {
      if (runtime.thread.getState().isRunning) return
      unsubscribe()
      resolve()
    }
    unsubscribe = runtime.thread.subscribe(finishIfIdle)
    finishIfIdle()
  })
}
