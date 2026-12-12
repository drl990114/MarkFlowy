import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslation } from '@/i18n'
import { cn } from '@/lib/cn'
import useEditorStore from '@/stores/useEditorStore'
import {
  CheckIcon,
  ChevronDownIcon,
  FileTextIcon,
  FolderInputIcon,
  HistoryIcon,
  MessageSquareIcon,
  PencilIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react'
import { useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { AskSessionDocument, AskSessionSummary } from './askHistory'
import type { AskRuntimeSession } from './AskWorkspaceRuntime'
import {
  getActiveEditorContextReference,
  getEditorContextIdentity,
  getOpenedEditorContextReferences,
  type EditorContextReference,
} from './editorContext'

const GENERAL_GROUP_KEY = '__general__'

interface SessionFileGroup {
  key: string
  label: string
  path?: string
  sessions: AskSessionSummary[]
  latestUpdatedAt: number
}

function groupSessionsByFile(
  sessions: readonly AskSessionSummary[],
  generalLabel: string,
  activeDocKey?: string,
  searchQuery = '',
): SessionFileGroup[] {
  const normalizedQuery = searchQuery.trim().toLowerCase()
  const map = new Map<string, SessionFileGroup>()

  for (const session of sessions) {
    const key = session.document?.key ?? GENERAL_GROUP_KEY
    const label = session.document?.name ?? generalLabel
    if (normalizedQuery) {
      const titleMatch = session.title.toLowerCase().includes(normalizedQuery)
      const labelMatch = label.toLowerCase().includes(normalizedQuery)
      const pathMatch = session.document?.path?.toLowerCase().includes(normalizedQuery) ?? false
      if (!titleMatch && !labelMatch && !pathMatch) continue
    }

    const existing = map.get(key)
    if (existing) {
      existing.sessions.push(session)
      existing.latestUpdatedAt = Math.max(existing.latestUpdatedAt, session.updatedAt)
    } else {
      map.set(key, {
        key,
        label,
        path: session.document?.path,
        sessions: [session],
        latestUpdatedAt: session.updatedAt,
      })
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (activeDocKey) {
      if (a.key === activeDocKey && b.key !== activeDocKey) return -1
      if (b.key === activeDocKey && a.key !== activeDocKey) return 1
    }
    if (a.key === GENERAL_GROUP_KEY && b.key !== GENERAL_GROUP_KEY) return 1
    if (b.key === GENERAL_GROUP_KEY && a.key !== GENERAL_GROUP_KEY) return -1
    return b.latestUpdatedAt - a.latestUpdatedAt
  })
}

export function AskSessionHistoryBar({
  disabled,
  session,
}: {
  disabled: boolean
  session: AskRuntimeSession
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [movingSession, setMovingSession] = useState<AskSessionSummary | null>(null)
  const snapshot = useSyncExternalStore(session.subscribeSessions, session.getSessionsSnapshot)

  const activeSession = useMemo(
    () => snapshot.sessions.find((item) => item.id === snapshot.activeSessionId),
    [snapshot.activeSessionId, snapshot.sessions],
  )
  const currentDocName = activeSession?.document?.name ?? t('ai.general_chats')
  const currentTitle = activeSession?.title || t('ai.untitled_chat')

  return (
    <>
      <div className='flex shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-background px-3 py-1.5'>
        <Popover
          onOpenChange={(nextOpen) => {
            setOpen(nextOpen)
            if (nextOpen) void session.refreshSessions().catch(() => undefined)
          }}
          open={open}
        >
          <PopoverTrigger asChild>
            <Button
              className='h-6 max-w-full min-w-0 justify-start gap-1.5 px-1.5 text-ui-caption font-normal text-muted-foreground hover:text-foreground'
              disabled={disabled}
              size='sm'
              type='button'
              variant='ghost'
            >
              <HistoryIcon aria-hidden='true' className='size-3.5 shrink-0' />
              <span className='inline-flex shrink-0 items-center gap-1 rounded-sm bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground'>
                <FileTextIcon aria-hidden='true' className='size-3 shrink-0 text-muted-foreground' />
                <span className='max-w-28 truncate'>{currentDocName}</span>
              </span>
              <span className='min-w-0 truncate text-foreground'>{currentTitle}</span>
              <ChevronDownIcon aria-hidden='true' className='size-3 shrink-0 opacity-60' />
            </Button>
          </PopoverTrigger>
          {open ? (
            <AskSessionHistoryPopoverBody
              activeSessionId={snapshot.activeSessionId}
              onClose={() => setOpen(false)}
              onStartMove={(item) => {
                setOpen(false)
                setMovingSession(item)
              }}
              session={session}
              sessions={snapshot.sessions}
            />
          ) : null}
        </Popover>
      </div>
      {movingSession ? (
        <MoveSessionDocumentDialog
          onClose={() => setMovingSession(null)}
          session={session}
          sessions={snapshot.sessions}
          targetSession={movingSession}
        />
      ) : null}
    </>
  )
}

function AskSessionHistoryPopoverBody({
  activeSessionId,
  onClose,
  onStartMove,
  session,
  sessions,
}: {
  activeSessionId: string
  onClose: () => void
  onStartMove: (item: AskSessionSummary) => void
  session: AskRuntimeSession
  sessions: readonly AskSessionSummary[]
}) {
  const { t } = useTranslation()
  const [searchQuery, setSearchQuery] = useState('')
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')
  const composing = useRef(false)

  const activeEditorId = useEditorStore((state) => state.activeId)
  const activeDocKey = useMemo(() => {
    const activeDoc = activeEditorId ? getActiveEditorContextReference() : undefined
    return activeDoc ? getEditorContextIdentity(activeDoc) : undefined
  }, [activeEditorId])

  const groups = useMemo(
    () => groupSessionsByFile(sessions, t('ai.general_chats'), activeDocKey, searchQuery),
    [activeDocKey, searchQuery, sessions, t],
  )

  const startEditing = (item: AskSessionSummary) => {
    composing.current = false
    setEditingSessionId(item.id)
    setEditingTitle(item.title || '')
  }

  const cancelEditing = () => {
    composing.current = false
    setEditingSessionId(null)
    setEditingTitle('')
  }

  const commitEditing = async () => {
    if (!editingSessionId || composing.current) return
    const targetId = editingSessionId
    const nextTitle = editingTitle
    setEditingSessionId(null)
    setEditingTitle('')
    await session.renameSession(targetId, nextTitle)
  }

  const handleClearGroup = async (group: SessionFileGroup) => {
    // Search filters the list, not the scope of "Clear group". Freeze the exact
    // selection before opening the dialog so later additions are never deleted.
    const documentKey = group.key === GENERAL_GROUP_KEY ? undefined : group.key
    const ids = sessions.filter((item) => item.document?.key === documentKey).map((item) => item.id)
    await session.clearDocumentGroupSessions(documentKey, group.label, ids)
  }

  return (
    <PopoverContent
      align='start'
      className='aui-popover-content w-80 max-w-[calc(100vw-1rem)] p-0'
      onEscapeKeyDown={(event) => {
        if (composing.current || event.isComposing || event.keyCode === 229) {
          event.preventDefault()
          return
        }
        if (editingSessionId) {
          event.preventDefault()
          cancelEditing()
        }
      }}
    >
      <div className='border-b border-border px-2.5 py-2'>
        <div className='text-ui-control font-medium text-foreground'>{t('ai.history')}</div>
        <div className='relative mt-1.5'>
          <SearchIcon
            aria-hidden='true'
            className='pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground'
          />
          <Input
            aria-label={t('ai.search_history')}
            className='h-7 rounded-sm bg-background pl-7 text-ui-caption shadow-none'
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={t('ai.search_history')}
            type='search'
            value={searchQuery}
          />
        </div>
      </div>
      <div className='max-h-80 overflow-y-auto p-1.5'>
        {groups.length === 0 ? (
          <div className='px-2 py-4 text-center text-ui-caption text-muted-foreground'>
            {searchQuery.trim() ? t('ai.no_matching_history') : t('ai.no_history')}
          </div>
        ) : (
          groups.map((group, groupIndex) => (
            <div
              key={group.key}
              className={cn(groupIndex > 0 && 'mt-2 border-t border-border/60 pt-2')}
            >
              <div
                className='group/header flex items-center gap-1.5 px-2 py-1 text-ui-caption font-medium text-muted-foreground'
                title={group.path ?? group.label}
              >
                {group.key === GENERAL_GROUP_KEY ? (
                  <MessageSquareIcon aria-hidden='true' className='size-3 shrink-0' />
                ) : (
                  <FileTextIcon aria-hidden='true' className='size-3 shrink-0' />
                )}
                <span className='min-w-0 flex-1 truncate'>{group.label}</span>
                <span className='shrink-0 text-[10px] tabular-nums opacity-70'>
                  {group.sessions.length}
                </span>
                <Button
                  aria-label={t('ai.clear_group')}
                  className='size-5 shrink-0 opacity-0 transition-opacity group-hover/header:opacity-100 focus-visible:opacity-100'
                  onClick={() => void handleClearGroup(group)}
                  size='icon'
                  title={t('ai.clear_group')}
                  type='button'
                  variant='ghost'
                >
                  <Trash2Icon aria-hidden='true' className='size-3 text-muted-foreground' />
                </Button>
              </div>
              <div className='flex flex-col gap-0.5'>
                {group.sessions.map((item) => {
                  const isActive = item.id === activeSessionId
                  const isEditing = editingSessionId === item.id

                  if (isEditing) {
                    return (
                      <div
                        key={item.id}
                        className='flex items-center gap-1 rounded-sm bg-muted/60 px-1.5 py-1'
                      >
                        <Input
                          aria-label={t('ai.rename_session')}
                          autoFocus
                          className='h-6 flex-1 rounded-sm bg-background px-1.5 text-ui-caption shadow-none'
                          onChange={(event) => setEditingTitle(event.target.value)}
                          onCompositionStart={() => {
                            composing.current = true
                          }}
                          onCompositionEnd={() => {
                            composing.current = false
                          }}
                          onKeyDown={(event) => {
                            if (
                              event.key !== 'Enter' ||
                              composing.current ||
                              event.nativeEvent.isComposing ||
                              event.keyCode === 229 ||
                              event.repeat
                            ) return
                            event.preventDefault()
                            void commitEditing()
                          }}
                          placeholder={t('ai.untitled_chat')}
                          value={editingTitle}
                        />
                        <Button
                          aria-label={t('ai.save_edit')}
                          className='size-6 shrink-0'
                          onClick={() => void commitEditing()}
                          size='icon'
                          type='button'
                          variant='ghost'
                        >
                          <CheckIcon aria-hidden='true' className='size-3 text-primary' />
                        </Button>
                        <Button
                          aria-label={t('ai.cancel')}
                          className='size-6 shrink-0'
                          onClick={cancelEditing}
                          size='icon'
                          type='button'
                          variant='ghost'
                        >
                          <XIcon aria-hidden='true' className='size-3 text-muted-foreground' />
                        </Button>
                      </div>
                    )
                  }

                  return (
                    <div
                      key={item.id}
                      className={cn(
                        'group/item flex items-center gap-0.5 rounded-sm px-1.5 py-1 transition-colors',
                        isActive
                          ? 'bg-control-selected text-foreground'
                          : 'text-foreground hover:bg-control-ghost-hover',
                      )}
                    >
                      <button
                        aria-current={isActive ? 'true' : undefined}
                        className='flex min-w-0 flex-1 items-center gap-1.5 rounded-sm text-start text-ui-control focus-visible:outline-2 focus-visible:outline-ring'
                        onClick={() => {
                          onClose()
                          void session.switchSession(item.id)
                        }}
                        type='button'
                      >
                        <span className='min-w-0 flex-1 truncate'>
                          {item.title || t('ai.untitled_chat')}
                        </span>
                        {isActive ? (
                          <CheckIcon
                            aria-hidden='true'
                            className='size-3.5 shrink-0 text-primary'
                          />
                        ) : null}
                      </button>
                      <div className='flex shrink-0 items-center opacity-0 transition-opacity group-hover/item:opacity-100 focus-within:opacity-100'>
                        <Button
                          aria-label={t('ai.rename_session')}
                          className='size-6'
                          onClick={(event) => {
                            event.stopPropagation()
                            startEditing(item)
                          }}
                          size='icon'
                          title={t('ai.rename_session')}
                          type='button'
                          variant='ghost'
                        >
                          <PencilIcon aria-hidden='true' className='size-3 text-muted-foreground' />
                        </Button>
                        <Button
                          aria-label={t('ai.move_session')}
                          className='size-6'
                          onClick={(event) => {
                            event.stopPropagation()
                            onStartMove(item)
                          }}
                          size='icon'
                          title={t('ai.move_session')}
                          type='button'
                          variant='ghost'
                        >
                          <FolderInputIcon
                            aria-hidden='true'
                            className='size-3 text-muted-foreground'
                          />
                        </Button>
                        <Button
                          aria-label={t('ai.delete_session')}
                          className='size-6'
                          onClick={(event) => {
                            event.stopPropagation()
                            void session.deleteSession(item.id)
                          }}
                          size='icon'
                          title={t('ai.delete_session')}
                          type='button'
                          variant='ghost'
                        >
                          <Trash2Icon aria-hidden='true' className='size-3 text-muted-foreground' />
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </PopoverContent>
  )
}

function MoveSessionDocumentDialog({
  session,
  sessions,
  targetSession,
  onClose,
}: {
  session: AskRuntimeSession
  sessions: readonly AskSessionSummary[]
  targetSession: AskSessionSummary
  onClose: () => void
}) {
  const { t } = useTranslation()
  const activeId = useEditorStore((state) => state.activeId)
  const opened = useEditorStore((state) => state.opened)

  const candidates = useMemo<AskSessionDocument[]>(() => {
    const byKey = new Map<string, AskSessionDocument>()
    for (const ref of getOpenedEditorContextReferences()) {
      const key = getEditorContextIdentity(ref)
      byKey.set(key, { key, name: ref.name, ...(ref.path ? { path: ref.path } : {}) })
    }
    for (const item of sessions) {
      if (item.document && !byKey.has(item.document.key)) {
        byKey.set(item.document.key, item.document)
      }
    }
    return Array.from(byKey.values())
    // Recompute whenever opened tabs or sessions change while dialog is mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, sessions])

  const activeDocKey = useMemo(() => {
    const activeDoc = activeId ? getActiveEditorContextReference() : undefined
    return activeDoc ? getEditorContextIdentity(activeDoc) : undefined
  }, [activeId])

  const currentKey = targetSession.document?.key

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose()
      }}
      open
    >
      <DialogContent className='max-w-md'>
        <DialogHeader>
          <DialogTitle>{t('ai.move_session_title')}</DialogTitle>
          <DialogDescription>{t('ai.move_session_desc')}</DialogDescription>
        </DialogHeader>
        <div className='mt-2 flex flex-col gap-1.5'>
          {candidates.map((doc) => {
            const isSelected = currentKey === doc.key
            const isActiveDoc = activeDocKey === doc.key
            return (
              <Button
                key={doc.key}
                className={cn(
                  'h-auto w-full items-center justify-start gap-2 px-3 py-2 text-start font-normal',
                  isSelected && 'border-primary/50 bg-muted/50',
                )}
                onClick={() => {
                  void session.moveSessionToDocument(targetSession.id, doc)
                  onClose()
                }}
                type='button'
                variant='outline'
              >
                <FileTextIcon aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />
                <span className='flex min-w-0 flex-1 flex-col'>
                  <span className='flex items-center gap-1.5'>
                    <span className='truncate text-ui-body font-medium text-foreground'>
                      {doc.name}
                    </span>
                    {isActiveDoc ? (
                      <span className='shrink-0 rounded-sm bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary'>
                        {t('ai.current_badge')}
                      </span>
                    ) : null}
                  </span>
                  {doc.path ? (
                    <span className='truncate text-ui-caption text-muted-foreground'>
                      {doc.path}
                    </span>
                  ) : null}
                </span>
                {isSelected ? (
                  <CheckIcon aria-hidden='true' className='size-4 shrink-0 text-primary' />
                ) : null}
              </Button>
            )
          })}
          <Button
            className={cn(
              'mt-1 h-auto w-full items-center justify-start gap-2 px-3 py-2 text-start font-normal text-muted-foreground',
              !currentKey && 'bg-muted/50 text-foreground',
            )}
            onClick={() => {
              void session.moveSessionToDocument(targetSession.id, undefined)
              onClose()
            }}
            type='button'
            variant='ghost'
          >
            <MessageSquareIcon aria-hidden='true' className='size-4 shrink-0' />
            <span className='min-w-0 flex-1 truncate text-ui-control'>
              {t('ai.new_chat_general_option')}
            </span>
            {!currentKey ? (
              <CheckIcon aria-hidden='true' className='size-4 shrink-0 text-primary' />
            ) : null}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function NewChatDocumentDialog({ session }: { session: AskRuntimeSession }) {
  if (!session.pendingNewChatDocs) return null
  return <NewChatDocumentDialogContent docs={session.pendingNewChatDocs} session={session} />
}

function NewChatDocumentDialogContent({
  docs,
  session,
}: {
  docs: readonly EditorContextReference[]
  session: AskRuntimeSession
}) {
  const { t } = useTranslation()
  const activeId = useEditorStore((state) => state.activeId)

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!nextOpen) session.closeNewChatPicker()
      }}
      open
    >
      <DialogContent className='max-w-md'>
        <DialogHeader>
          <DialogTitle>{t('ai.new_chat_select_document_title')}</DialogTitle>
          <DialogDescription>{t('ai.new_chat_select_document_desc')}</DialogDescription>
        </DialogHeader>
        <div className='mt-2 flex flex-col gap-1.5'>
          {docs.map((doc) => {
            const isCurrent = doc.id === activeId
            return (
              <Button
                key={getEditorContextIdentity(doc)}
                className={cn(
                  'h-auto w-full items-center justify-start gap-2 px-3 py-2 text-start font-normal',
                  isCurrent && 'border-primary/50 bg-muted/50',
                )}
                onClick={() => void session.confirmNewChatForDocument(doc)}
                type='button'
                variant='outline'
              >
                <FileTextIcon aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />
                <span className='flex min-w-0 flex-1 flex-col'>
                  <span className='flex items-center gap-1.5'>
                    <span className='truncate text-ui-body font-medium text-foreground'>
                      {doc.name}
                    </span>
                    {isCurrent ? (
                      <span className='shrink-0 rounded-sm bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary'>
                        {t('ai.current_badge')}
                      </span>
                    ) : null}
                  </span>
                  {doc.path ? (
                    <span className='truncate text-ui-caption text-muted-foreground'>
                      {doc.path}
                    </span>
                  ) : null}
                </span>
              </Button>
            )
          })}
          <Button
            className='mt-1 h-auto w-full items-center justify-start gap-2 px-3 py-2 text-start font-normal text-muted-foreground'
            onClick={() => void session.confirmNewChatForDocument(undefined)}
            type='button'
            variant='ghost'
          >
            <MessageSquareIcon aria-hidden='true' className='size-4 shrink-0' />
            <span className='truncate text-ui-control'>{t('ai.new_chat_general_option')}</span>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
