import { ChevronDownIcon, XIcon } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useFileSystem, type IFile } from '@markflowy/interface'
import { createDocumentLocationActions } from '@/components/documentLocation'
import { EditorAreaActionButton } from '@/components/EditorArea/EditorAreaAction'
import { Button } from '@/components/ui/button'
import {
  DropdownMenuContent,
  DropdownMenuItemPrimitive,
  DropdownMenuLabel,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import useFileCacheStore from '@/helper/files'
import { useTranslation } from '@/i18n'
import { guardUnsavedFiles } from '@/services/checkUnsavedFiles'
import { renameDocument, RenameDocumentError } from '@/services/rename-document'
import useEditorStore from '@/stores/useEditorStore'
import useEditorStateStore from '@/stores/useEditorStateStore'

export function DocumentTitle() {
  const id = useEditorStore((state) => state.activeId)
  const file = useFileCacheStore((state) => (id ? state.entries[id] : undefined))
  const dirty = useEditorStateStore((state) =>
    Boolean(id && state.idStateMap.get(id)?.hasUnsavedChanges),
  )

  return file ? <DocumentTitleActions key={file.id} file={file} dirty={dirty} /> : null
}

type TitleHint = 'nameHint' | 'locationHint'

function DocumentTitleActions({ file, dirty }: { file: IFile; dirty: boolean }) {
  const { t } = useTranslation()
  const [renaming, setRenaming] = useState(false)
  const [popup, setPopup] = useState<TitleHint | 'menu' | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)
  const name =
    !file.path && file.name === `${t('file.untitled')}.md` ? t('file.untitled') : file.name

  useLayoutEffect(() => {
    if (!renaming && restoreFocus.current) {
      restoreFocus.current = false
      triggerRef.current?.focus({ preventScroll: true })
    }
  }, [renaming])

  const finishRename = (focus: boolean) => {
    restoreFocus.current = focus
    setRenaming(false)
  }

  const hintProps = (hint: TitleHint) => ({
    disableHoverableContent: true,
    open: popup === hint,
    onOpenChange: (open: boolean) => {
      // A delayed hover can finish after the location menu has opened.
      setPopup((current) => {
        if (current === 'menu') return current
        if (open) return hint
        return current === hint ? null : current
      })
    },
  })

  const openLocation = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!file.path) return
    event.preventDefault()
    event.stopPropagation()
    setPopup('menu')
  }

  // Balance the dirty indicator (8px), close button (22px), and two gaps (8px).
  return (
    <div
      role='group'
      aria-label={name}
      className='group/document-title flex min-w-0 items-center gap-1 pl-[38px] text-ui-control font-medium text-content-primary'
      data-slot='document-title'
    >
      {renaming ? (
        <DocumentNameInput file={file} onFinish={finishRename} />
      ) : (
        <Tooltip {...hintProps('nameHint')}>
          <TooltipTrigger asChild>
            <Button
              ref={triggerRef}
              aria-label={`${t('contextmenu.explorer.rename')}: ${name}`}
              className='h-6 min-w-0 shrink px-1.5'
              data-slot='document-rename-trigger'
              size='sm'
              variant='ghost'
              onClick={() => setRenaming(true)}
              onContextMenu={openLocation}
            >
              <span className='truncate'>{name}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent className='max-w-[min(32rem,90vw)] wrap-anywhere' side='bottom'>
            {file.path && <div dir='ltr' className='whitespace-pre-wrap'>{file.path}</div>}
            {t('contextmenu.explorer.rename')}
          </TooltipContent>
        </Tooltip>
      )}
      {!renaming && file.path && (
        <DropdownMenuRoot
          open={popup === 'menu'}
          onOpenChange={(open) => setPopup(open ? 'menu' : null)}
        >
          <DropdownMenuTrigger asChild>
            <EditorAreaActionButton
              icon={ChevronDownIcon}
              label={t('file.location')}
              onContextMenu={openLocation}
              tooltipProps={hintProps('locationHint')}
              tooltipSide='bottom'
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            aria-label={t('file.location')}
            className='max-w-[min(24rem,90vw)]'
            sideOffset={4}
          >
            <DropdownMenuLabel
              dir='ltr'
              className='max-h-[min(10rem,40vh)] overflow-y-auto select-text whitespace-pre-wrap wrap-anywhere'
            >
              {file.path}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {createDocumentLocationActions(file.path, t).map(
              ({ value, label, icon: Icon, handler }) => (
                <DropdownMenuItemPrimitive key={value} onSelect={handler}>
                  <Icon aria-hidden='true' size={14} strokeWidth={1.75} />
                  {label}
                </DropdownMenuItemPrimitive>
              ),
            )}
          </DropdownMenuContent>
        </DropdownMenuRoot>
      )}
      <span className='w-2 shrink-0 text-ui-caption text-warning'>{dirty ? '•' : null}</span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            aria-label={t('file.closeDocument')}
            data-slot='document-close-trigger'
            size='icon-chrome'
            variant='chrome'
            onClick={() => {
              const groupId = useEditorStore.getState().activeGroupId
              if (!groupId) return
              guardUnsavedFiles({
                fileIds: [file.id],
                onContinue: () => useEditorStore.getState().closeFileInGroup(groupId, file.id),
              })
            }}
          >
            <XIcon
              aria-hidden='true'
              className='opacity-0 group-hover/document-title:opacity-100 group-focus-within/document-title:opacity-100 [@media(hover:none)]:opacity-100'
              size={14}
              strokeWidth={1.75}
            />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t('file.closeDocument')}</TooltipContent>
      </Tooltip>
    </div>
  )
}

function DocumentNameInput({
  file,
  onFinish,
}: {
  file: IFile
  onFinish: (restoreFocus: boolean) => void
}) {
  const { t } = useTranslation()
  const fileSystem = useFileSystem()
  // Keep the identity captured when editing began, even if Save As changes it.
  const [target] = useState(() => ({ id: file.id, path: file.path, name: file.name }))
  const [value, setValue] = useState(file.name)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const submitting = useRef(false)
  const cancelled = useRef(false)
  const composing = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useLayoutEffect(() => {
    const input = inputRef.current
    input?.focus({ preventScroll: true })
    const extensionStart = target.name.lastIndexOf('.')
    input?.setSelectionRange(0, extensionStart > 0 ? extensionStart : target.name.length)
  }, [target.name])

  const submit = async (focus: boolean) => {
    if (submitting.current || cancelled.current || composing.current) return
    submitting.current = true
    setPending(true)
    setError('')
    try {
      await renameDocument(target, value, fileSystem)
      onFinish(focus && document.activeElement === inputRef.current)
    } catch (cause) {
      setError(
        cause instanceof RenameDocumentError
          ? t(`file.renameErrors.${cause.code}`)
          : cause instanceof Error
            ? cause.message
            : String(cause),
      )
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  return (
    <Tooltip open={Boolean(error)}>
      <TooltipTrigger asChild>
        <Input
          ref={inputRef}
          aria-label={t('contextmenu.explorer.rename')}
          aria-invalid={Boolean(error)}
          aria-busy={pending}
          className='h-6 max-w-full px-1.5'
          inputSize='sm'
          readOnly={pending}
          spellCheck={false}
          style={{ width: `${Math.min(36, Math.max(12, value.length + 2))}ch` }}
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            setError('')
          }}
          onCompositionStart={() => {
            composing.current = true
          }}
          onCompositionEnd={() => {
            composing.current = false
          }}
          onBlur={() => {
            void submit(false)
          }}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
            if (event.key === 'Escape' && !submitting.current) {
              event.preventDefault()
              cancelled.current = true
              onFinish(true)
            } else if (event.key === 'Enter') {
              event.preventDefault()
              void submit(true)
            }
          }}
        />
      </TooltipTrigger>
      <TooltipContent>
        <span role='alert'>{error}</span>
      </TooltipContent>
    </Tooltip>
  )
}
