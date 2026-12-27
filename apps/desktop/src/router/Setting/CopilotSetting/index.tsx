import {
  aiProviderRegistry,
  getAIConnections,
  isConnectionId,
  normalizeAIProviderId,
  parseConfiguredModels,
} from '@/extensions/ai/aiProvidersService'
import { useOllamaModels } from '@/extensions/ai/useOllamaModels'
import { writeSettingPatch } from '@/services/app-setting'
import useAppSettingStore from '@/stores/useAppSettingStore'
import { useMemo } from 'react'
import { SettingGroupContainer } from '../component/SettingGroup/styles'
import SelectSettingItem from '../component/SettingItems/Select'
import SwitchSettingItem from '../component/SettingItems/Switch'
import { getSettingMap } from '../settingMap'

export const CopilotSetting = () => {
  const copilotConfig = getSettingMap().copilot
  const { settingData } = useAppSettingStore()

  const connections = getAIConnections(settingData)
  const selected = settingData.copilot_provider
  const providerId = isConnectionId(selected) ? selected : normalizeAIProviderId(selected)
  const ollama = useOllamaModels(settingData, providerId === 'ollama')
  const providerModels = isConnectionId(providerId)
    ? connections[providerId]?.models
    : providerId
      ? settingData[aiProviderRegistry[providerId].settingKeys.models]
      : undefined
  const currentProviderModels = useMemo(() => {
    if (!providerId) return []

    const ids = new Set(parseConfiguredModels(providerModels))
    if (providerId === 'ollama') {
      for (const model of ollama.data?.models ?? []) ids.add(model.modelId)
    }
    return [...ids].map((model) => ({
      value: model,
      title: model,
    }))
  }, [providerId, providerModels, ollama.data])

  return (
    <SettingGroupContainer>
      <div className='setting-group__items'>
        <SwitchSettingItem item={copilotConfig.enable} />

        <SelectSettingItem
          item={{
            ...copilotConfig.provider,
            options: [
              ...copilotConfig.provider.options,
              ...Object.entries(connections).map(([value, item]) => ({ value, title: item.name })),
            ],
          }}
          onValueChange={(value) => {
            if ((isConnectionId(value) ? value : normalizeAIProviderId(value)) === providerId)
              return
            void writeSettingPatch({ copilot_provider: value, copilot_model: '' })
          }}
        />

        <SelectSettingItem
          item={{
            ...copilotConfig.model,
            options: currentProviderModels,
          }}
        />
      </div>
    </SettingGroupContainer>
  )
}
