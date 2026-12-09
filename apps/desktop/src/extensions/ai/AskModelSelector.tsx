import { commandRegistry } from '@/commands'
import { EVENT } from '@/constants'
import { useTranslation } from '@/i18n'
import { ArrowRightIcon, BrainIcon, Settings2Icon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { cn } from '@/lib/cn'
import { DotMatrix } from './components/assistant-ui/dot-matrix'
import { Button } from '@/components/ui/button'
import { ModelSelector, type ModelOption } from './components/assistant-ui/model-selector'
import { useAIModelPreference } from './aiModelPreference'
import { aiProviderRegistry, parseAIModelKey } from './aiProvidersService'
import type { AIModelDescriptor, AIModelKey, AIProviderId } from './aiProvidersService'
import {
  getSupportedReasoningEfforts,
  resolveReasoningEffortForModel,
  type AIReasoningEffort,
} from './aiReasoning'
import type { useAskModelCatalog } from './useAskModelCatalog'

export type AskModelCatalogState = ReturnType<typeof useAskModelCatalog>

const openProviderSettings = (providerId?: AIProviderId) => {
  commandRegistry.execute(EVENT.app_openSetting, { category: 'ai', providerId })
}

const REASONING_EFFORT_LABEL_KEYS: Record<AIReasoningEffort, string> = {
  default: 'ai.reasoning_default',
  minimal: 'ai.reasoning_minimal',
  low: 'ai.reasoning_low',
  medium: 'ai.reasoning_medium',
  high: 'ai.reasoning_high',
  max: 'ai.reasoning_max',
}

export function AskModelSelector({
  disabled,
  modelState,
}: {
  disabled: boolean
  modelState: AskModelCatalogState
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const reasoningEffort = useAIModelPreference((state) => state.reasoningEffort)
  const setReasoningEffort = useAIModelPreference((state) => state.setReasoningEffort)
  const {
    catalog,
    selectedModel,
    selectedModelKey,
    selectModel,
    isRefreshingOllama,
    handleSelectorOpenChange,
  } = modelState

  const supportedEfforts = useMemo<readonly AIReasoningEffort[]>(
    () =>
      selectedModel
        ? getSupportedReasoningEfforts(selectedModel.providerId, selectedModel.modelId)
        : [],
    [selectedModel],
  )
  const showReasoningSelector = supportedEfforts.length > 1
  const activeReasoningEffort = useMemo(
    () =>
      selectedModel
        ? resolveReasoningEffortForModel(
            selectedModel.providerId,
            selectedModel.modelId,
            reasoningEffort,
          )
        : 'default',
    [reasoningEffort, selectedModel],
  )

  useEffect(() => {
    if (selectedModel && activeReasoningEffort !== reasoningEffort) {
      setReasoningEffort(activeReasoningEffort)
    }
  }, [activeReasoningEffort, reasoningEffort, selectedModel, setReasoningEffort])

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  const options = useMemo<ModelOption[]>(
    () =>
      catalog.models.flatMap((model) =>
        model.status === 'ready'
          ? [
              {
                id: model.key,
                name: model.modelId,
                keywords: [model.providerId, aiProviderRegistry[model.providerId].displayName],
              },
            ]
          : [],
      ),
    [catalog.models],
  )

  return (
    <ModelSelector.Root
      models={options}
      onOpenChange={(nextOpen) => {
        if (disabled) return
        setOpen(nextOpen)
        handleSelectorOpenChange(nextOpen)
      }}
      onValueChange={(value) => {
        if (disabled) return
        const parsed = parseAIModelKey(value)
        if (!parsed) return
        selectModel(value as AIModelKey)
        const matchedEffort = resolveReasoningEffortForModel(
          parsed.providerId,
          parsed.modelId,
          reasoningEffort,
        )
        if (matchedEffort !== reasoningEffort) setReasoningEffort(matchedEffort)
      }}
      open={open}
      value={selectedModelKey}
    >
      <ModelSelector.Trigger className='h-7 max-w-56' disabled={disabled} size='sm' variant='ghost'>
        <span className='flex min-w-0 items-center gap-1.5'>
          <ModelSelector.Value placeholder={t('ai.select_model')} />
          {showReasoningSelector && activeReasoningEffort !== 'default' ? (
            <span
              className='inline-flex shrink-0 items-center gap-0.5 rounded-sm bg-muted px-1 py-0.5 text-[10px] leading-none font-medium text-muted-foreground'
              title={`${t('ai.reasoning_effort')}: ${t(REASONING_EFFORT_LABEL_KEYS[activeReasoningEffort])}`}
            >
              <BrainIcon aria-hidden='true' className='size-2.5' />
              {t(REASONING_EFFORT_LABEL_KEYS[activeReasoningEffort])}
            </span>
          ) : null}
        </span>
      </ModelSelector.Trigger>
      <ModelSelector.Content align='start' className='w-[17.5rem] max-w-[calc(100vw-1rem)]'>
        <ModelSelector.Search
          placeholder={t('ai.search_models')}
          wrapperClassName={options.length > 6 ? undefined : 'sr-only'}
        />
        <ModelSelector.List>
          <ModelSelector.Empty>
            <div className='flex items-center justify-center gap-2'>
              {isRefreshingOllama ? (
                <DotMatrix
                  className='size-3.5 text-primary'
                  label={t('ai.ollama_connecting')}
                  state='loading'
                />
              ) : null}
              <span>
                {options.length === 0 ? t('ai.no_models_configured') : t('ai.no_models_found')}
              </span>
            </div>
          </ModelSelector.Empty>
          {catalog.configuredProviderIds.map((providerId, index) => (
            <ProviderModelGroup
              key={providerId}
              disabled={disabled}
              models={catalog.modelsByProvider[providerId].filter(
                (model) => model.status === 'ready',
              )}
              providerId={providerId}
              showSeparator={index > 0}
            />
          ))}
        </ModelSelector.List>
        {showReasoningSelector ? (
          <div className='border-t border-border px-2 py-1.5'>
            <div className='mb-1 flex items-center gap-1 text-ui-caption text-muted-foreground'>
              <BrainIcon aria-hidden='true' className='size-3 shrink-0' />
              <span>{t('ai.reasoning_effort')}</span>
            </div>
            <div
              aria-label={t('ai.reasoning_effort')}
              className='flex flex-wrap gap-1'
              role='radiogroup'
            >
              {supportedEfforts.map((effort) => {
                const selected = activeReasoningEffort === effort
                return (
                  <button
                    key={effort}
                    aria-checked={selected}
                    className={cn(
                      'h-6 flex-1 rounded-sm px-1.5 text-ui-caption font-medium transition-colors outline-none focus-visible:ring-1 focus-visible:ring-control-focus',
                      selected
                        ? 'bg-control-selected text-foreground'
                        : 'text-muted-foreground hover:bg-control-ghost-hover hover:text-foreground',
                    )}
                    disabled={disabled}
                    onClick={() => setReasoningEffort(effort)}
                    role='radio'
                    type='button'
                  >
                    {t(REASONING_EFFORT_LABEL_KEYS[effort])}
                  </button>
                )
              })}
            </div>
          </div>
        ) : null}
        <ModelSelector.Footer>
          <Button
            className='h-7 w-full justify-between px-2 text-ui-control font-normal'
            disabled={disabled}
            onClick={() => {
              setOpen(false)
              openProviderSettings()
            }}
            type='button'
            variant='ghost'
          >
            <Settings2Icon className='size-3.5' />
            <span className='min-w-0 flex-1 truncate text-start'>{t('ai.manage_providers')}</span>
            <ArrowRightIcon className='size-3 text-muted-foreground' />
          </Button>
        </ModelSelector.Footer>
      </ModelSelector.Content>
    </ModelSelector.Root>
  )
}

function ProviderModelGroup({
  disabled,
  providerId,
  models,
  showSeparator,
}: {
  disabled: boolean
  providerId: AIProviderId
  models: AIModelDescriptor[]
  showSeparator: boolean
}) {
  const provider = aiProviderRegistry[providerId]

  return (
    <>
      {showSeparator ? <ModelSelector.Separator /> : null}
      <ModelSelector.Group heading={provider.displayName}>
        {models.map((model) => (
          <ModelSelector.Item
            key={model.key}
            model={{
              id: model.key,
              name: model.modelId,
              disabled,
              keywords: [providerId, provider.displayName],
            }}
          />
        ))}
      </ModelSelector.Group>
    </>
  )
}
