import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { AIProviderId } from '@/extensions/ai/aiProvidersService'
import { discoveryAbort } from '@/extensions/ai/discoveryHttp'
import { useTranslation } from '@/i18n'
import { useEffect, useRef, useState } from 'react'
import { failureKey, providerUpdate, testDraftModel, type ProviderDraft } from './draft'

interface Props {
  provider: AIProviderId
  draft: ProviderDraft
  settings: Record<string, unknown>
  disabled: boolean
}

export function ModelProbe({ provider, draft, settings, disabled }: Props) {
  const { t } = useTranslation()
  const [model, setModel] = useState(draft.models[0])
  const [result, setResult] = useState<string>()
  const [testing, setTesting] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  async function probe() {
    const controller = new AbortController()
    const timer = discoveryAbort(controller.signal, 20000)
    request.current = controller
    setTesting(true)
    setResult(undefined)
    try {
      await testDraftModel(providerUpdate(provider, settings, draft), settings, model, timer.signal)
      if (!controller.signal.aborted) setResult(t('ai.test_success'))
    } catch (reason) {
      if (!controller.signal.aborted) {
        const code = failureKey(timer.signal.aborted ? timer.signal.reason : reason)
        setResult(t(code === 'unavailable' ? 'ai.test_failed' : 'settings.ai.provider.' + code))
      }
    } finally {
      timer.dispose()
      if (request.current === controller) {
        setTesting(false)
        request.current = null
      }
    }
  }

  return (
    <div className='flex flex-col gap-1 py-2'>
      <div className='flex flex-wrap items-center gap-2'>
        <Select
          disabled={disabled || testing}
          value={model}
          onValueChange={(value) => {
            setModel(value)
            setResult(undefined)
          }}
        >
          <SelectTrigger size='sm' className='min-w-0 flex-1' aria-label={t('ai.test_model')}>
            <SelectValue>{t('ai.test_model') + ' · ' + model}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {draft.models.map((id) => (
              <SelectItem key={id} value={id}>
                {id}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant='outline'
          size='sm'
          disabled={disabled && !testing}
          onClick={() => (testing ? request.current?.abort() : void probe())}
        >
          {t(testing ? 'ai.stop' : 'ai.test_model')}
        </Button>
      </div>
      <span role='status' className='text-ui-caption text-muted-foreground'>
        {result || t('ai.test_hint')}
      </span>
    </div>
  )
}
