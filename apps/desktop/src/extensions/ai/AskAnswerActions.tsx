import { Button } from '@/components/ui/button'
import {
  DropdownMenuRoot,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItemPrimitive,
} from '@/components/ui/dropdown-menu'
import { useTranslation } from '@/i18n'
import { dialog } from '@/services/dialog'
import { addNewMarkdownFileEdit } from '@/services/editor-file'
import { useAuiState } from '@assistant-ui/react'
import { FileOutput } from 'lucide-react'
import { quoteTextToAi } from './aiQuoteBridge'
import { captureAiEditorTarget } from '@/components/EditorArea/aiEditorTarget'

export function AskAnswerActions() {
  const { t } = useTranslation()
  const content = useAuiState((state) => state.message.content)
  const text = content
    .flatMap((part) => (part.type === 'text' ? [part.text] : []))
    .join('')
    .trim()
  if (!text) return null
  async function write(kind: 'caret' | 'append' | 'draft' | 'quote') {
    try {
      if (kind === 'quote') return quoteTextToAi({ text })
      if (kind === 'draft')
        return await addNewMarkdownFileEdit({ fileName: 'ai-answer.md', content: text })
      const target = await captureAiEditorTarget(false)
      if (await target?.apply(kind, text)) return
    } catch {
      // Leave the answer available for copying if the editor is no longer writable.
    }
    void dialog.info({ title: t('ai.edit_conflict') })
  }
  return (
    <DropdownMenuRoot>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          size='icon-sm'
          variant='ghost'
          className='size-6'
          title={t('ai.use_answer')}
          aria-label={t('ai.use_answer')}
        >
          <FileOutput aria-hidden className='size-3.5' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='start'>
        {(['caret', 'append', 'draft', 'quote'] as const).map((action) => (
          <DropdownMenuItemPrimitive key={action} onSelect={() => void write(action)}>
            {t('ai.answer_' + action)}
          </DropdownMenuItemPrimitive>
        ))}
      </DropdownMenuContent>
    </DropdownMenuRoot>
  )
}
