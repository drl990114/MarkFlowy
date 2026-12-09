import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslation } from '@/i18n'
import { cn } from '@/lib/cn'
import useEditorStore from '@/stores/useEditorStore'
import {
  CheckIcon,
  ChevronDownIcon,
  FileTextIcon,
  HistoryIcon,
  MessageSquareIcon,
  Trash2Icon,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import type { AskSessionSummary } from './askHistory'
import type { AskRuntimeSession } from './AskWorkspaceRuntime'
import { getActiveEditorContextReference, getEditorContextIdentity } from './editorContext'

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
): SessionFileGroup[] {
  const map = new Map<string, SessionFileGroup>()

  for (const session of sessions) {
    const key = session.document?.key ?? GENERAL_GROUP_KEY
    const existing = map.get(key)
    if (existing) {
      existing.sessions.push(session)
      existing.latestUpdatedAt = Math.max(existing.latestUpdatedAt, session.updatedAt)
    } else {
      map.set(key, {
        key,
        label: session.document?.name ?? generalLabel,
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
  const activeEditorId = useEditorStore((state) => state.activeId)
  const activeDocKey = useMemo(() => {
    const activeDoc = activeEditorId ? getActiveEditorContextReference() : undefined
    return activeDoc ? getEditorContextIdentity(activeDoc) : undefined
  }, [activeEditorId])

  const groups = useMemo(
    () => groupSessionsByFile(session.sessions, t('ai.general_chats'), activeDocKey),
    [activeDocKey, session.sessions, t],
  )

  const currentDocName = session.activeSession?.document?.name ?? t('ai.general_chats')
  const currentTitle = session.activeSession?.title || t('ai.untitled_chat')

  return (
    <div className='flex shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-background px-3 py-1.5'>
      <Popover onOpenChange={setOpen} open={open}>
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
        <PopoverContent
          align='start'
          className='aui-popover-content w-72 max-w-[calc(100vw-1rem)] p-0'
        >
          <div className='border-b border-border px-2.5 py-2 text-ui-control font-medium text-foreground'>
            {t('ai.history')}
          </div>
          <div className='max-h-80 overflow-y-auto p-1.5'>
            {groups.length === 0 ? (
              <div className='px-2 py-4 text-center text-ui-caption text-muted-foreground'>
                {t('ai.no_history')}
              </div>
            ) : (
              groups.map((group, groupIndex) => (
                <div
                  key={group.key}
                  className={cn(groupIndex > 0 && 'mt-2 border-t border-border/60 pt-2')}
                >
                  <div
                    className='flex items-center gap-1.5 px-2 py-1 text-ui-caption font-medium text-muted-foreground'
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
                  </div>
                  <div className='flex flex-col gap-0.5'>
                    {group.sessions.map((item) => {
                      const isActive = item.id === session.activeSessionId
                      return (
                        <div
                          key={item.id}
                          className={cn(
                            'group/item flex items-center gap-1 rounded-sm px-1.5 py-1 transition-colors',
                            isActive
                              ? 'bg-control-selected text-foreground'
                              : 'text-foreground hover:bg-control-ghost-hover',
                          )}
                        >
                          <button
                            className='flex min-w-0 flex-1 items-center gap-1.5 text-start text-ui-control outline-none'
                            onClick={() => {
                              setOpen(false)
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
                          <Button
                            aria-label={t('ai.delete_session')}
                            className='size-6 shrink-0 opacity-0 transition-opacity group-hover/item:opacity-100 focus-visible:opacity-100'
                            onClick={(event) => {
                              event.stopPropagation()
                              void session.deleteSession(item.id)
                            }}
                            size='icon'
                            type='button'
                            variant='ghost'
                          >
                            <Trash2Icon aria-hidden='true' className='size-3 text-muted-foreground' />
                          </Button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}

export function NewChatDocumentDialog({ session }: { session: AskRuntimeSession }) {
  const { t } = useTranslation()
  const activeId = useEditorStore((state) => state.activeId)
  const docs = session.pendingNewChatDocs

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!nextOpen) session.closeNewChatPicker()
      }}
      open={docs !== null}
    >
      <DialogContent className='max-w-md'>
        <DialogHeader>
          <DialogTitle>{t('ai.new_chat_select_document_title')}</DialogTitle>
          <DialogDescription>{t('ai.new_chat_select_document_desc')}</DialogDescription>
        </DialogHeader>
        <div className='mt-2 flex flex-col gap-1.5'>
          {(docs ?? []).map((doc) => {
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
