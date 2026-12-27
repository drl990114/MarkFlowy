import useAppSettingStore from '@/stores/useAppSettingStore'
import { useCallback, useEffect, useMemo } from 'react'
import { buildAIModelCatalog, findAIModel, resolvePreferredAIModel } from './aiModelCatalog'
import { useAIModelPreference } from './aiModelPreference'
import type { OllamaDiscoveryStatus } from './ollamaDiscovery'
import { useOllamaModels } from './useOllamaModels'

export function useAskModelCatalog() {
  const settings = useAppSettingStore((state) => state.settingData)
  const selectedModelKey = useAIModelPreference((state) => state.selectedModelKey)
  const setSelectedModelKey = useAIModelPreference((state) => state.setSelectedModelKey)
  const ollamaQuery = useOllamaModels(settings)
  const ollamaStatus: OllamaDiscoveryStatus = ollamaQuery.isPending
    ? 'loading'
    : ollamaQuery.isError
      ? 'error'
      : 'success'
  const catalog = useMemo(
    () =>
      buildAIModelCatalog(settings, {
        ollamaModels: ollamaQuery.data?.models,
        ollamaStatus,
        selectedModelKey,
      }),
    [ollamaQuery.data?.models, ollamaStatus, selectedModelKey, settings],
  )

  useEffect(() => {
    const resolved = resolvePreferredAIModel(catalog, selectedModelKey)
    if (resolved !== selectedModelKey) setSelectedModelKey(resolved)
  }, [catalog, selectedModelKey, setSelectedModelKey])

  const handleSelectorOpenChange = useCallback(
    (open: boolean) => {
      if (open && ollamaQuery.isStale && !ollamaQuery.isFetching) {
        void ollamaQuery.refetch()
      }
    },
    [ollamaQuery],
  )

  return {
    catalog,
    selectedModelKey,
    selectedModel: findAIModel(catalog, selectedModelKey),
    selectModel: setSelectedModelKey,
    ollamaStatus,
    isRefreshingOllama: ollamaQuery.isFetching,
    refreshOllama: ollamaQuery.refetch,
    handleSelectorOpenChange,
  }
}
