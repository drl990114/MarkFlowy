import { Button } from '@/components/ui/button'
import { TagCombobox } from '@/components/ui/tag-combobox'
import { parseConfiguredModels, type AIProviderId } from '@/extensions/ai/aiProvidersService'
import { useTranslation } from '@/i18n'
import { LoaderCircle, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { SettingItemContainer } from '../component/SettingItems/Container'
import { SettingLabel } from '../component/SettingItems/Label'
import { failureKey, fetchDraftModels, providerUpdate, type ProviderDraft } from './draft'

const messages = 'settings.ai.provider'
const optionLimit = 100

interface ModelPickerProps {
  item: Setting.BaseSettingItem
  provider: AIProviderId
  settings: Record<string, unknown>
  draft: ProviderDraft
  disabled: boolean
  onChange: (models: string[]) => void
}

export function ModelPicker({
  item,
  provider,
  settings,
  draft,
  disabled,
  onChange,
}: ModelPickerProps) {
  const { t } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<string[]>()
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(false)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  const load = async () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setResult(undefined)
    setError(undefined)
    try {
      const update = providerUpdate(provider, settings, draft)
      const ids = await fetchDraftModels(update, settings, controller.signal)
      if (controller.signal.aborted) return
      setResult(ids)
      if (ids.length)
        root.current?.querySelector<HTMLInputElement>('[data-slot="tag-combobox-input"]')?.focus()
    } catch (reason) {
      if (!controller.signal.aborted) setError(failureKey(reason))
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  const selected = new Set(draft.models.map((id) => id.toLowerCase()))
  const search = query.trim().toLowerCase()
  const matches =
    result?.filter((id) => !selected.has(id.toLowerCase()) && id.toLowerCase().includes(search)) ??
    []
  return (
    <SettingItemContainer ref={root} $direction='column' $settingKey={item.key}>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <SettingLabel item={item} />
        <Button
          size='sm'
          variant='outline'
          disabled={loading || disabled}
          onClick={() => void load()}
        >
          {loading ? (
            <LoaderCircle aria-hidden className='size-3.5 motion-safe:animate-spin' />
          ) : (
            <RefreshCw aria-hidden className='size-3.5' />
          )}
          {loading ? t('common.fetching') : t(`${messages}.fetch`)}
        </Button>
      </div>
      <TagCombobox
        aria-label={t(item.title.i18nKey)}
        disabled={disabled}
        values={draft.models}
        options={matches.slice(0, optionLimit).map((id) => ({ value: id, label: id }))}
        placeholder={t(`${messages}.search`)}
        emptyText={t(`${messages}.search`)}
        createLabel={t(`${messages}.add`)}
        removeLabel={(name) => `${t('settings.delete_item')} ${name}`}
        onSearchChange={setQuery}
        onValuesChange={(ids) =>
          onChange(parseConfiguredModels(ids.join(',').replace(/[，\r\n]/g, ',')))
        }
      />
      {error && (
        <span role='alert' className='text-ui-caption text-destructive'>
          {t(`${messages}.${error}`)}
        </span>
      )}
      {result && (
        <span role='status' className='text-ui-caption text-muted-foreground'>
          {result.length === 0
            ? t(`${messages}.empty`)
            : t(`${messages}.found`, { total: result.length })}
          {matches.length > optionLimit && ` ${t(`${messages}.limit`, { limit: optionLimit })}`}
        </span>
      )}
    </SettingItemContainer>
  )
}
