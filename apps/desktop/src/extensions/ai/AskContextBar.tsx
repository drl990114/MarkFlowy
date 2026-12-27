import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslation } from '@/i18n'
import { useAui, useAuiState } from '@assistant-ui/react'
import { ChevronDown, Pin, PinOff, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  freezeEditorContexts,
  MAX_EDITOR_CONTEXT_TOKENS,
  readContextMarkdown,
  type EditorContextErrorCode,
  type EditorContextReference,
  type FrozenEditorContext,
} from './editorContext'
import type { EditorContextAttachmentAdapter } from './editorContextAttachmentAdapter'
import type { markdownSections } from './markdownSections'

const attachmentErrorKeys: Record<EditorContextErrorCode, string> = {
  'section-missing': 'ai.section_missing',
  missing: 'ai.attachment_missing',
  unreadable: 'ai.attachment_unreadable',
  binary: 'ai.attachment_binary',
  'too-many-files': 'ai.attachment_too_many',
}

interface Props {
  adapter: EditorContextAttachmentAdapter
  disabled: boolean
  errors: Readonly<Record<string, EditorContextErrorCode>>
  onSectionChange: (attachmentId: string) => void
}

export function AskContextBar({ adapter, disabled, errors, onSectionChange }: Props) {
  const api = useAui()
  const { t } = useTranslation()
  const attachments = useAuiState((state) => state.composer.attachments)
  const [revision, refresh] = useState(0)
  const [preview, setPreview] = useState<FrozenEditorContext[]>([])
  const [missingSection, setMissingSection] = useState<string>()
  const [menu, setMenu] = useState<string>()
  const [sections, setSections] = useState<ReturnType<typeof markdownSections>>([])
  useEffect(() => {
    let active = true
    const references = attachments.flatMap(({ id }) => adapter.getReference(id) ?? [])
    setPreview([])
    setMissingSection(undefined)
    if (references.length) {
      void freezeEditorContexts(references)
        .then((result) => {
          if (!active) return
          if (result.ok) setPreview(result.contexts)
          else
            setMissingSection(
              result.failures.find((failure) => failure.code === 'section-missing')?.id,
            )
        })
        .catch(() => undefined)
    }
    return () => {
      active = false
    }
  }, [adapter, attachments, revision])

  useEffect(() => {
    let active = true
    setSections([])
    const reference = menu && adapter.getReference(menu)
    if (reference) {
      void Promise.all([import('./markdownSections'), readContextMarkdown(reference)])
        .then(([{ markdownSections }, text]) => {
          if (active && text) setSections(markdownSections(text))
        })
        .catch(() => undefined)
    }
    return () => {
      active = false
    }
  }, [adapter, menu])

  function change(
    id: string,
    patch: Pick<EditorContextReference, 'section' | 'pinned'>,
  ) {
    adapter.updateReference(id, patch)
    if ('section' in patch) onSectionChange(id)
    refresh((value) => value + 1)
    setMenu(undefined)
  }

  if (!attachments.length) return null
  const showPreview = preview.length > 0 && !attachments.some(({ id }) => errors[id])
  return (
    <div className='flex flex-wrap items-center gap-1 text-ui-caption'>
      {attachments.map(({ id, name }, index) => {
        const ref = adapter.getReference(id)
        const pinLabel = ref?.pinned ? t('ai.unpin') : t('ai.pin')
        const PinIcon = ref?.pinned ? PinOff : Pin
        const section = ref?.section
        const snapshot = showPreview ? preview[index] : undefined
        const error =
          errors[id] ?? (missingSection && missingSection === ref?.id ? 'section-missing' : undefined)
        return (
          <div
            key={id}
            className='inline-flex min-w-0 max-w-full flex-wrap items-center rounded-md bg-muted'
          >
            <Button
              type='button'
              size='icon-sm'
              variant='ghost'
              disabled={disabled}
              className='size-6 aria-pressed:text-primary'
              aria-label={pinLabel}
              title={pinLabel}
              aria-pressed={!!ref?.pinned}
              onClick={() => change(id, { pinned: !ref?.pinned })}
            >
              <PinIcon aria-hidden className='size-3.5' />
            </Button>
            <Popover open={menu === id} onOpenChange={(open) => setMenu(open ? id : undefined)}>
              <PopoverTrigger asChild>
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  className='h-6 min-w-0 max-w-44 gap-1 px-1 text-ui-caption'
                  disabled={disabled}
                  title={[
                    ref?.path ?? name,
                    section?.title,
                    snapshot &&
                      '≈ ' + snapshot.tokenCount + ' / ' + snapshot.originalTokenCount + ' tokens',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                >
                  <span className='truncate'>
                    {snapshot?.name ?? name}
                    {section ? ' › ' + section.title : ''}
                  </span>
                  <ChevronDown aria-hidden className='size-3' />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align='start'
                side='top'
                className='max-h-64 w-60 overflow-y-auto p-1'
              >
                <Button
                  variant='ghost'
                  size='sm'
                  className='w-full justify-start'
                  aria-pressed={!section}
                  onClick={() => change(id, { section: undefined })}
                >
                  {t('ai.entire_document')}
                </Button>
                {sections.map((item) => (
                  <Button
                    key={item.key}
                    variant='ghost'
                    size='sm'
                    className='w-full justify-start aria-pressed:bg-control-selected'
                    aria-pressed={!error && section?.key === item.key}
                    onClick={() => change(id, { section: item.select() })}
                  >
                    <span className='text-muted-foreground'>H{item.depth}</span>
                    <span className='truncate'>{item.title}</span>
                  </Button>
                ))}
              </PopoverContent>
            </Popover>
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              className='size-6'
              disabled={disabled}
              onClick={() => void api.composer().attachment({ id }).remove()}
              aria-label={t('ai.remove_attachment', { name })}
            >
              <X aria-hidden className='size-3' />
            </Button>
            {error && (
              <span role='alert' className='px-1 text-destructive'>
                {t(attachmentErrorKeys[error])}
              </span>
            )}
          </div>
        )
      })}
      {showPreview && (
        <span className='px-1 text-muted-foreground' role='status'>
          ≈ {preview.reduce((sum, file) => sum + file.tokenCount, 0)} / {MAX_EDITOR_CONTEXT_TOKENS}{' '}
          tokens
          {preview.some((file) => file.truncated) ? ' · ' + t('ai.attachment_truncated') : ''}
        </span>
      )}
    </div>
  )
}
