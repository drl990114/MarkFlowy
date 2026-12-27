import type { AiEditorTarget } from '@/components/EditorArea/aiEditorTarget'
import { HistoryDiffPreview } from '@/components/LocalHistory/HistoryDiffPreview'
import { Button } from '@/components/ui/button'
import {
  DialogRoot,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useTranslation } from '@/i18n'
import useAppSettingStore from '@/stores/useAppSettingStore'
import { useEffect, useRef, useState } from 'react'
import { AskModelSelector } from './AskModelSelector'
import { getPreferredAIReasoningEffort } from './aiModelPreference'
import { rewriteSelection, rewrites, type RewriteKind } from './rewrite'
import { useAskModelCatalog } from './useAskModelCatalog'

export default function AiRewriteDialog({
  target,
  close,
}: {
  target: AiEditorTarget
  close: () => void
}) {
  const { t } = useTranslation()
  const modelState = useAskModelCatalog()
  const [kind, setKind] = useState<RewriteKind>('polish')
  const [instruction, setInstruction] = useState('')
  const [preview, setPreview] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [applying, setApplying] = useState(false)
  const request = useRef<AbortController | null>(null)
  const busy = pending || applying
  const input = kind === 'translate' || kind === 'custom'
  const ready = !busy && !!preview && !error && preview !== target.markdown
  useEffect(() => () => request.current?.abort(), [])
  function clear() {
    setPreview('')
    setError('')
  }
  function cancel() {
    request.current?.abort()
    request.current = null
    setPending(false)
    clear()
  }
  async function generate() {
    const model = modelState.selectedModel
    if (busy || !model || model.status !== 'ready') return
    const controller = new AbortController()
    request.current = controller
    clear()
    setPending(true)
    try {
      const output = await rewriteSelection({
        kind,
        instruction,
        markdown: target.markdown,
        signal: controller.signal,
        settings: useAppSettingStore.getState().settingData,
        modelKey: model.key,
        reasoningEffort: getPreferredAIReasoningEffort(),
        onText: setPreview,
      })
      if (!controller.signal.aborted) setPreview(output)
    } catch {
      if (!controller.signal.aborted) setError(t('ai.rewrite_failed'))
    } finally {
      if (request.current === controller) {
        request.current = null
        setPending(false)
      }
    }
  }
  async function apply(action: 'replace' | 'below') {
    if (!ready) return
    setApplying(true)
    try {
      if (await target.apply(action, preview)) return close()
    } catch {
      // A disposed editor also counts as a conflict.
    }
    setError(t('ai.edit_conflict'))
    setApplying(false)
  }
  return (
    <DialogRoot
      open
      onOpenChange={(open) => {
        if (!open && !applying) {
          cancel()
          close()
        }
      }}
    >
      <DialogContent size='xl'>
        <DialogHeader>
          <DialogTitle>{t('ai.rewrite')}</DialogTitle>
          <DialogDescription>{t('ai.rewrite_hint')}</DialogDescription>
        </DialogHeader>
        <div className='flex flex-wrap items-center gap-1'>
          {rewrites.map((item) => (
            <Button
              size='sm'
              key={item}
              variant={kind === item ? 'secondary' : 'ghost'}
              aria-pressed={kind === item}
              disabled={busy}
              onClick={() => {
                if (kind !== item) {
                  setKind(item)
                  setInstruction('')
                  clear()
                }
              }}
            >
              {t('ai.rewrite_' + item)}
            </Button>
          ))}
        </div>
        {input && (
          <Input
            value={instruction}
            disabled={busy}
            placeholder={t(kind === 'translate' ? 'ai.target_language' : 'ai.instruction')}
            aria-label={t(kind === 'translate' ? 'ai.target_language' : 'ai.instruction')}
            onChange={(event) => {
              setInstruction(event.target.value)
              clear()
            }}
          />
        )}
        <div className='flex h-[40vh] min-h-0 flex-col overflow-hidden rounded-md border border-border'>
          {preview && !pending ? (
            <HistoryDiffPreview before={target.markdown} after={preview} />
          ) : (
            <div className='overflow-auto whitespace-pre-wrap wrap-anywhere p-3 text-ui-control'>
              {preview || target.markdown}
            </div>
          )}
        </div>
        {error && (
          <div role='alert' className='text-ui-caption text-destructive'>
            {error}
          </div>
        )}
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <AskModelSelector disabled={busy} modelState={modelState} />
          {pending ? (
            <Button variant='outline' onClick={cancel}>
              {t('ai.stop')}
            </Button>
          ) : (
            <Button
              variant='outline'
              disabled={
                busy ||
                modelState.selectedModel?.status !== 'ready' ||
                (input && !instruction.trim())
              }
              onClick={() => void generate()}
            >
              {t(preview ? 'ai.regenerate' : 'ai.generate')}
            </Button>
          )}
        </div>
        <DialogFooter>
          <Button
            variant='ghost'
            disabled={applying}
            onClick={() => {
              cancel()
              close()
            }}
          >
            {t('ai.cancel_edit')}
          </Button>
          <Button variant='outline' disabled={!ready} onClick={() => void apply('below')}>
            {t('ai.insert_below')}
          </Button>
          <Button disabled={!ready} onClick={() => void apply('replace')}>
            {t('ai.replace_selection')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  )
}
