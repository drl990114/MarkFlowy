import { commandRegistry } from '@/commands'
import type { RightNavItem } from '@/components/SideBar/SideBarHeader'
import { EVENT } from '@/constants'
import { useTranslation } from '@/i18n'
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
  TauriAskThreadHistoryAdapter,
  deleteHistoryMessages,
  exportAskHistoryMarkdown,
  migrateLegacyAskStorage,
  type AskSessionDocument,
  type AskSessionSummary,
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
import { getPreferredAIReasoningEffort, setPreferredAIModelKey } from './aiModelPreference'
import { useAskModelCatalog } from './useAskModelCatalog'

export interface AskRuntimeSession {
  aui: AssistantClient
  runtime: AssistantRuntime
  attachmentAdapter: EditorContextAttachmentAdapter
  modelState: ReturnType<typeof useAskModelCatalog>
  isPreparing: boolean
  isMutatingHistory: boolean
  attachmentErrors: Record<string, string>
  readyToSend: boolean
  sessions: AskSessionSummary[]
  activeSessionId: string
  activeSession?: AskSessionSummary
  pendingNewChatDocs: EditorContextReference[] | null
  closeNewChatPicker: () => void
  confirmNewChatForDocument: (doc?: EditorContextReference) => Promise<void>
  switchSession: (sessionId: string) => Promise<void>
  deleteSession: (sessionId: string) => Promise<void>
  renameSession: (sessionId: string, title: string) => Promise<void>
  moveSessionToDocument: (sessionId: string, document?: AskSessionDocument) => Promise<void>
  clearDocumentGroupSessions: (documentKey?: string) => Promise<void>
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
    deleteSessionsByDocumentKey: async (documentKey?: string) => {
      await ensureMigration()
      return adapter.deleteSessionsByDocumentKey(documentKey)
    },
    subscribe: (listener: () => void) => adapter.subscribe(listener),
    append: (item) => adapter.append(item),
    delete: (items) => adapter.delete(items),
    clear: () => adapter.clear(),
    setHead: (headId: string | null | undefined) => adapter.setHead(headId),
  } satisfies ThreadHistoryAdapter & {
    listSessions: TauriAskThreadHistoryAdapter['listSessions']
    createSession: TauriAskThreadHistoryAdapter['createSession']
    switchSession: TauriAskThreadHistoryAdapter['switchSession']
    deleteSession: TauriAskThreadHistoryAdapter['deleteSession']
    assignSessionDocument: TauriAskThreadHistoryAdapter['assignSessionDocument']
    renameSession: TauriAskThreadHistoryAdapter['renameSession']
    deleteSessionsByDocumentKey: TauriAskThreadHistoryAdapter['deleteSessionsByDocumentKey']
    subscribe: TauriAskThreadHistoryAdapter['subscribe']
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
  const [attachmentErrors, setAttachmentErrors] = useState<Record<string, string>>({})
  const [sessions, setSessions] = useState<AskSessionSummary[]>([])
  const [activeSessionId, setActiveSessionId] = useState('')
  const [pendingNewChatDocs, setPendingNewChatDocs] = useState<EditorContextReference[] | null>(
    null,
  )
  const preparingRef = useRef(false)
  const historyMutationRef = useRef(false)
  const mountedRef = useRef(false)
  const submissionEpochRef = useRef(0)
  const readyToSend = modelState.selectedModel?.status === 'ready'

  const refreshSessions = useCallback(async () => {
    try {
      const snapshot = await history.listSessions()
      if (!mountedRef.current) return
      setSessions(snapshot.sessions)
      setActiveSessionId(snapshot.activeSessionId)
    } catch {
      // Ignore transient storage errors during teardown.
    }
  }, [history])

  useEffect(() => {
    mountedRef.current = true
    void refreshSessions()
    const unsubscribe = history.subscribe(() => {
      void refreshSessions()
    })
    return () => {
      mountedRef.current = false
      unsubscribe()
      submissionEpochRef.current += 1
      preparingRef.current = false
      historyMutationRef.current = false
      attachmentAdapter.reset()
      runtime.thread.cancelRun()
    }
  }, [attachmentAdapter, history, refreshSessions, runtime.thread])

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
      setAttachmentErrors({})
      const composer = api.composer()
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
                  failure.attachmentId
                    ? [[failure.attachmentId, getAttachmentError(t, failure.code)]]
                    : [],
                ),
              ),
            )
            return
          }

          const activeDoc = getActiveEditorContextReference()
          const currentSession = sessions.find((item) => item.id === activeSessionId)
          if (
            activeSessionId &&
            currentSession &&
            !currentSession.document &&
            currentSession.messageCount === 0 &&
            activeDoc
          ) {
            void history.assignSessionDocument(activeSessionId, toSessionDocument(activeDoc))
          }

          composer.setRunConfig({
            custom: {
              modelKey: modelState.selectedModelKey,
              reasoningEffort: getPreferredAIReasoningEffort(),
            },
          })
          composer.send()
          setAttachmentErrors({})
        })
        .finally(() => {
          if (!mountedRef.current || submissionEpochRef.current !== submissionEpoch) return
          preparingRef.current = false
          setIsPreparing(false)
        })
    },
    [
      activeSessionId,
      api,
      attachmentAdapter,
      history,
      modelState.selectedModelKey,
      readyToSend,
      sessions,
      t,
    ],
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

  const confirmNewChatForDocument = useCallback(
    async (doc?: EditorContextReference) => {
      setPendingNewChatDocs(null)
      if (historyMutationRef.current) return

      const resetEpoch = ++submissionEpochRef.current
      preparingRef.current = false
      historyMutationRef.current = true
      setIsPreparing(false)
      setIsMutatingHistory(true)
      try {
        runtime.thread.cancelRun()
        await waitForThreadIdle(runtime)
        if (!mountedRef.current || submissionEpochRef.current !== resetEpoch) return
        await history.createSession(toSessionDocument(doc))
        if (!mountedRef.current || submissionEpochRef.current !== resetEpoch) return
        api.composer().reset()
        attachmentAdapter.reset()
        runtime.thread.reset()
        setAttachmentErrors({})
        await refreshSessions()
      } catch {
        return
      } finally {
        historyMutationRef.current = false
        if (mountedRef.current) setIsMutatingHistory(false)
      }
    },
    [api, attachmentAdapter, history, refreshSessions, runtime],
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
    async (sessionId: string) => {
      if (historyMutationRef.current || sessionId === activeSessionId) return
      const switchEpoch = ++submissionEpochRef.current
      preparingRef.current = false
      historyMutationRef.current = true
      setIsPreparing(false)
      setIsMutatingHistory(true)
      try {
        runtime.thread.cancelRun()
        await waitForThreadIdle(runtime)
        if (!mountedRef.current || submissionEpochRef.current !== switchEpoch) return
        const switched = await history.switchSession(sessionId)
        if (!switched || !mountedRef.current || submissionEpochRef.current !== switchEpoch) return
        api.composer().reset()
        attachmentAdapter.reset()
        setAttachmentErrors({})
        if (switched.repository.messages.length > 0) {
          runtime.thread.import(switched.repository)
        } else {
          runtime.thread.reset()
        }
        await refreshSessions()
      } catch {
        return
      } finally {
        historyMutationRef.current = false
        if (mountedRef.current) setIsMutatingHistory(false)
      }
    },
    [activeSessionId, api, attachmentAdapter, history, refreshSessions, runtime],
  )

  const deleteSession = useCallback(
    async (sessionId: string) => {
      if (historyMutationRef.current) return
      const deleteEpoch = ++submissionEpochRef.current
      preparingRef.current = false
      historyMutationRef.current = true
      setIsPreparing(false)
      setIsMutatingHistory(true)
      try {
        if (sessionId === activeSessionId) {
          runtime.thread.cancelRun()
          await waitForThreadIdle(runtime)
          if (!mountedRef.current || submissionEpochRef.current !== deleteEpoch) return
        }
        const result = await history.deleteSession(sessionId)
        if (!mountedRef.current || submissionEpochRef.current !== deleteEpoch) return
        setSessions(result.sessions)
        setActiveSessionId(result.activeSessionId)
        if (result.switchedActive) {
          api.composer().reset()
          attachmentAdapter.reset()
          setAttachmentErrors({})
          if (result.repository.messages.length > 0) {
            runtime.thread.import(result.repository)
          } else {
            runtime.thread.reset()
          }
        }
      } catch {
        return
      } finally {
        historyMutationRef.current = false
        if (mountedRef.current) setIsMutatingHistory(false)
      }
    },
    [activeSessionId, api, attachmentAdapter, history, runtime],
  )

  const renameSession = useCallback(
    async (sessionId: string, title: string) => {
      if (historyMutationRef.current) return
      await history.renameSession(sessionId, title)
      await refreshSessions()
    },
    [history, refreshSessions],
  )

  const moveSessionToDocument = useCallback(
    async (sessionId: string, document?: AskSessionDocument) => {
      if (historyMutationRef.current) return
      await history.assignSessionDocument(sessionId, document)
      await refreshSessions()
    },
    [history, refreshSessions],
  )

  const clearDocumentGroupSessions = useCallback(
    async (documentKey?: string) => {
      if (historyMutationRef.current) return
      const clearEpoch = ++submissionEpochRef.current
      preparingRef.current = false
      historyMutationRef.current = true
      setIsPreparing(false)
      setIsMutatingHistory(true)
      try {
        const activeBelongsToGroup = sessions.some(
          (item) =>
            item.id === activeSessionId &&
            (documentKey ? item.document?.key === documentKey : !item.document),
        )
        if (activeBelongsToGroup) {
          runtime.thread.cancelRun()
          await waitForThreadIdle(runtime)
          if (!mountedRef.current || submissionEpochRef.current !== clearEpoch) return
        }
        const result = await history.deleteSessionsByDocumentKey(documentKey)
        if (!mountedRef.current || submissionEpochRef.current !== clearEpoch) return
        setSessions(result.sessions)
        setActiveSessionId(result.activeSessionId)
        if (result.switchedActive) {
          api.composer().reset()
          attachmentAdapter.reset()
          setAttachmentErrors({})
          if (result.repository.messages.length > 0) {
            runtime.thread.import(result.repository)
          } else {
            runtime.thread.reset()
          }
        }
      } catch {
        return
      } finally {
        historyMutationRef.current = false
        if (mountedRef.current) setIsMutatingHistory(false)
      }
    },
    [activeSessionId, api, attachmentAdapter, history, runtime, sessions],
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

  const activeSession = useMemo(
    () => sessions.find((item) => item.id === activeSessionId),
    [activeSessionId, sessions],
  )

  const session = useMemo<AskRuntimeSession>(() => ({
    aui: api,
    runtime,
    attachmentAdapter,
    modelState,
    isPreparing,
    isMutatingHistory,
    attachmentErrors,
    readyToSend,
    sessions,
    activeSessionId,
    activeSession,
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
    readyToSend,
    sessions,
    activeSessionId,
    activeSession,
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

function getAttachmentError(
  t: ReturnType<typeof useTranslation>['t'],
  code: EditorContextErrorCode,
) {
  const keys: Record<EditorContextErrorCode, string> = {
    missing: 'ai.attachment_missing',
    unreadable: 'ai.attachment_unreadable',
    binary: 'ai.attachment_binary',
    'too-many-files': 'ai.attachment_too_many',
  }
  return t(keys[code])
}

