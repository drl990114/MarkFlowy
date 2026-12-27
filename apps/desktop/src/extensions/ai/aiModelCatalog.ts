import {
  aiProviderRegistry,
  aiProviders,
  createAIModelKey,
  getAIConnections,
  isConnectionId,
  isAIProviderConfigured,
  parseAIModelKey,
  parseConfiguredModels,
} from './aiProvidersService'
import type { AIModelDescriptor, AIModelKey, AIProviderId } from './aiProvidersService'
import type { OllamaDiscoveredModel, OllamaDiscoveryStatus } from './ollamaDiscovery'

export type AIModelCatalog = {
  models: AIModelDescriptor[]
  modelsByProvider: Record<AIProviderId, AIModelDescriptor[]>
  configuredProviderIds: AIProviderId[]
}

export type BuildAIModelCatalogOptions = {
  ollamaModels?: OllamaDiscoveredModel[]
  ollamaStatus?: OllamaDiscoveryStatus
  selectedModelKey?: AIModelKey
}

function createEmptyModelsByProvider(): Record<AIProviderId, AIModelDescriptor[]> {
  return {
    openai: [],
    deepseek: [],
    google: [],
    ollama: [],
  }
}

/**
 * Builds the selector catalog directly from app settings and query data. It is
 * intentionally pure: unrelated settings changes cannot rewrite preference.
 */
export function buildAIModelCatalog(
  settings: Record<string, unknown>,
  options: BuildAIModelCatalogOptions = {},
): AIModelCatalog {
  const modelsByProvider = createEmptyModelsByProvider()

  for (const providerId of aiProviders) {
    if (providerId === 'ollama') {
      const configuredModelIds = parseConfiguredModels(
        settings[aiProviderRegistry.ollama.settingKeys.models],
      )
      const configuredModelIdSet = new Set(configuredModelIds)
      modelsByProvider.ollama = configuredModelIds.map((modelId) => ({
        key: createAIModelKey('ollama', modelId),
        providerId: 'ollama',
        modelId,
        source: 'configured',
        status: 'ready',
      }))

      if (options.ollamaStatus === 'success') {
        modelsByProvider.ollama.push(
          ...(options.ollamaModels ?? [])
            .filter((model) => !configuredModelIdSet.has(model.modelId))
            .map((model) => ({
              key: createAIModelKey('ollama', model.modelId),
              providerId: 'ollama' as const,
              modelId: model.modelId,
              source: 'discovered' as const,
              status: 'ready' as const,
            })),
        )
      }
      continue
    }

    if (!isAIProviderConfigured(providerId, settings)) continue

    const registration = aiProviderRegistry[providerId]
    modelsByProvider[providerId] = parseConfiguredModels(
      settings[registration.settingKeys.models],
    ).map((modelId) => ({
      key: createAIModelKey(providerId, modelId),
      providerId,
      modelId,
      source: 'configured',
      status: 'ready',
    }))
  }

  for (const [id, connection] of Object.entries(getAIConnections(settings))) {
    if (!isConnectionId(id) || !connection.apiBase) continue
    for (const modelId of parseConfiguredModels(connection.models)) {
      modelsByProvider.openai.push({
        key: createAIModelKey(id, modelId),
        providerId: 'openai',
        connectionName: connection.name,
        modelId,
        source: 'configured',
        status: 'ready',
      })
    }
  }

  // When Ollama is offline/loading, preserve the selected local model and make
  // its unavailable state explicit instead of silently switching providers.
  const selected = parseAIModelKey(options.selectedModelKey)
  if (
    selected?.providerId === 'ollama' &&
    options.ollamaStatus !== 'success' &&
    !modelsByProvider.ollama.some((model) => model.key === options.selectedModelKey)
  ) {
    modelsByProvider.ollama.push({
      key: createAIModelKey('ollama', selected.modelId),
      providerId: 'ollama',
      modelId: selected.modelId,
      source: 'discovered',
      status: 'unavailable',
    })
  }

  const models = aiProviders.flatMap((providerId) => modelsByProvider[providerId])
  const configuredProviderIds = aiProviders.filter((providerId) =>
    modelsByProvider[providerId].some((model) => model.status === 'ready'),
  )

  return { models, modelsByProvider, configuredProviderIds }
}

export function findAIModel(
  catalog: AIModelCatalog,
  modelKey: AIModelKey | string | undefined,
): AIModelDescriptor | undefined {
  return modelKey ? catalog.models.find((model) => model.key === modelKey) : undefined
}

export function getFirstReadyAIModel(catalog: AIModelCatalog): AIModelDescriptor | undefined {
  // catalog.models already follows the documented fallback order.
  return catalog.models.find((model) => model.status === 'ready')
}

// Only choose a default on first use. A deleted model must not silently redirect a conversation.
export function resolvePreferredAIModel(
  catalog: AIModelCatalog,
  preferredKey: AIModelKey | undefined,
): AIModelKey | undefined {
  return preferredKey ?? getFirstReadyAIModel(catalog)?.key
}
