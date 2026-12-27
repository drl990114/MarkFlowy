import { invoke } from '@tauri-apps/api/core'
import {
  aiProviderRegistry,
  connectionSettings,
  isConnectionId,
  parseAIModelKey,
  type AIConnectionId,
  getCredentialInfo,
  normalizeRequestHeaders,
  resolveAIModelConfig,
  type AIProviderId,
  type AIResolvedModelConfig,
} from './aiProvidersService'

export type ProviderCredentials = { apiKey: string; headers: Record<string, string> }

export interface ProviderUpdate {
  provider: AIProviderId
  connectionId?: AIConnectionId
  connectionName?: string
  expectedName?: string
  remove?: boolean
  expectedBase: string
  expectedRevision?: string
  expectedModels: string
  expectedApiStyle?: string
  apiBase: string
  apiStyle?: 'responses' | 'chat'
  apiKey: string | null
  headers: Record<string, string | null>
  models: string
}

/** Resolve only at the point of use. Never put this result in settings or query data. */
export async function resolveProviderCredentials(
  provider: AIProviderId,
  settings: Record<string, unknown>,
): Promise<ProviderCredentials> {
  const keys = aiProviderRegistry[provider].settingKeys
  const info = getCredentialInfo(provider, settings)
  if (!info) {
    return {
      apiKey: String(settings[keys.apikey ?? ''] ?? '').trim(),
      headers: normalizeRequestHeaders(settings[keys.requestHeaders]),
    }
  }
  return invoke<ProviderCredentials>('resolve_ai_credentials', {
    provider:
      provider === 'openai' && isConnectionId(settings.ai_connection_id)
        ? settings.ai_connection_id
        : provider,
    revision: info.revision,
    apiBase: String(settings[keys.apibase] ?? ''),
  })
}

export async function getModelRequestOptions(
  config: AIResolvedModelConfig,
  settings: Record<string, unknown>,
) {
  const { providerId, modelId, apiBase } = config
  const saved = resolveAIModelConfig(config.key, settings)
  if (saved.providerId !== providerId || saved.apiBase !== apiBase) {
    throw new Error('AI connection changed before the request')
  }
  const connectionId = parseAIModelKey(config.key)?.connectionId
  if (connectionId) settings = connectionSettings(settings, connectionId)
  return {
    sdkProvider: providerId,
    model: modelId,
    url: apiBase,
    ...(providerId === 'openai' && settings.extensions_chatgpt_api_style === 'chat'
      ? { apiStyle: 'chat' as const }
      : {}),
    ...(await resolveProviderCredentials(providerId, settings)),
  }
}
