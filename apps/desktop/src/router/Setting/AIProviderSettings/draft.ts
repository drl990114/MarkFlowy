import {
  aiProviderRegistry,
  getCredentialInfo,
  isConnectionId,
  normalizeOllamaApiBaseUrl,
  parseConfiguredModels,
  type AIProviderId,
} from '@/extensions/ai/aiProvidersService'
import {
  resolveProviderCredentials,
  type ProviderUpdate,
} from '@/extensions/ai/providerCredentials'
import { aiGenerateTextRequest } from '@/extensions/ai/api'
import { discoverProviderModels } from '@/extensions/ai/providerDiscovery'
import { DiscoveryError, validateDiscoveryBase } from '@/extensions/ai/discoveryHttp'

export type HeaderRow = { id: string; name: string; value: string | null }
export type ProviderDraft = {
  name?: string
  apiBase: string
  apiStyle: 'chat' | 'responses'
  apiKey: string | null
  headers: HeaderRow[]
  models: string[]
}

export function initialDraft(
  provider: AIProviderId,
  settings: Record<string, unknown>,
): ProviderDraft {
  const info = getCredentialInfo(provider, settings)
  const keys = aiProviderRegistry[provider].settingKeys
  return {
    ...(isConnectionId(settings.ai_connection_id)
      ? { name: String(settings.ai_connection_name ?? '') }
      : {}),
    apiBase: String(settings[keys.apibase] ?? ''),
    apiStyle:
      provider === 'openai' &&
      (settings.extensions_chatgpt_api_style === 'chat' ||
        (isConnectionId(settings.ai_connection_id) && !settings.extensions_chatgpt_api_style))
        ? 'chat'
        : 'responses',
    apiKey: info?.hasKey ? null : '',
    headers: (info?.headerNames ?? []).map((name) => ({ id: name, name, value: null })),
    models: parseConfiguredModels(settings[keys.models]),
  }
}

export const normalizeBase = (value: string) => value.trim().replace(/\/+$/, '')

export function providerUpdate(
  provider: AIProviderId,
  settings: Record<string, unknown>,
  draft: ProviderDraft,
): ProviderUpdate {
  const keys = aiProviderRegistry[provider].settingKeys
  const expectedBase = String(settings[keys.apibase] ?? '')
  const apiBase = normalizeBase(draft.apiBase)
  const sameTarget = apiBase === normalizeBase(expectedBase)
  const apiKey = draft.apiKey === null && sameTarget ? null : (draft.apiKey ?? '').trim()
  if (draft.apiKey && (!apiKey || /\s/.test(apiKey))) throw new DiscoveryError('auth')
  const names = new Set<string>()
  const headers: Record<string, string | null> = Object.create(null)
  for (const row of draft.headers) {
    const name = row.name.trim()
    const value = row.value === null ? null : row.value.trim()
    if (!name && !value) continue
    if (!name || names.has(name.toLowerCase()) || value === '' || (!sameTarget && value === null))
      throw new Error('headers')
    try {
      new Headers([[name, value ?? 'stored']])
    } catch {
      throw new Error('headers')
    }
    names.add(name.toLowerCase())
    headers[name] = value
  }
  if (!apiBase && isConnectionId(settings.ai_connection_id)) throw new DiscoveryError('address')
  if (apiBase) validateDiscoveryBase(apiBase, provider === 'ollama' && !names.size)
  return {
    provider,
    ...(isConnectionId(settings.ai_connection_id)
      ? {
          connectionId: settings.ai_connection_id,
          expectedName:
            typeof settings.ai_connection_name === 'string'
              ? settings.ai_connection_name
              : undefined,
          connectionName: draft.name?.trim(),
        }
      : {}),
    expectedBase,
    expectedRevision: getCredentialInfo(provider, settings)?.revision,
    expectedModels: String(settings[keys.models] ?? ''),
    expectedApiStyle:
      provider === 'openai' && typeof settings.extensions_chatgpt_api_style === 'string'
        ? settings.extensions_chatgpt_api_style
        : undefined,
    apiBase,
    apiStyle: draft.apiStyle,
    apiKey,
    headers,
    models: draft.models.join(','),
  }
}

async function draftRequest(
  update: ProviderUpdate,
  settings: Record<string, unknown>,
  signal: AbortSignal,
) {
  const { provider, apiBase, expectedBase, apiKey, headers } = update
  const reuse = apiKey === null || Object.values(headers).includes(null)
  const keys = aiProviderRegistry[provider].settingKeys
  if (
    reuse &&
    (apiBase !== normalizeBase(expectedBase) ||
      expectedBase !== String(settings[keys.apibase] ?? ''))
  )
    throw new DiscoveryError('address')
  const stored = reuse ? await resolveProviderCredentials(provider, settings) : undefined
  if (signal.aborted) throw new DiscoveryError('timeout')
  return {
    provider,
    apiBase,
    signal,
    apiKey: apiKey ?? stored?.apiKey ?? '',
    headers: Object.fromEntries(
      Object.entries(headers).map(([name, value]) => [name, value ?? stored?.headers[name] ?? '']),
    ),
  }
}

export async function fetchDraftModels(
  update: ProviderUpdate,
  settings: Record<string, unknown>,
  signal: AbortSignal,
) {
  return discoverProviderModels(await draftRequest(update, settings, signal))
}

/** Explicit opt-in. Never use document data or conversation history for a probe. */
export async function testDraftModel(
  update: ProviderUpdate,
  settings: Record<string, unknown>,
  model: string,
  signal: AbortSignal,
) {
  if (!parseConfiguredModels(update.models).includes(model)) throw new DiscoveryError('unsupported')
  const { provider, apiBase, apiKey, headers } = await draftRequest(update, settings, signal)
  const result = await aiGenerateTextRequest({
    sdkProvider: provider,
    apiKey,
    headers,
    model,
    apiStyle: update.apiStyle,
    url: provider === 'ollama' ? normalizeOllamaApiBaseUrl(apiBase) : apiBase,
    messages: [{ role: 'user', content: 'Reply with OK.' }],
    maxOutputTokens: 32,
    maxRetries: 0,
    abortSignal: signal,
  })
  if (!result.trim()) throw new DiscoveryError('unavailable')
}

export function failureKey(reason: unknown) {
  if (reason instanceof DiscoveryError) return reason.code
  if (reason instanceof Error && reason.message === 'headers') return 'headers'
  if (
    typeof reason === 'string' &&
    ['headers', 'auth', 'credentials', 'address', 'stale'].includes(reason)
  )
    return reason
  return 'unavailable'
}
