import { useQuery } from '@tanstack/react-query'
import { aiProviderRegistry, getCredentialInfo } from './aiProvidersService'
import {
  discoverOllamaModels,
  getOllamaDiscoveryQueryKey,
  OLLAMA_DISCOVERY_STALE_TIME_MS,
} from './ollamaDiscovery'
import { resolveProviderCredentials } from './providerCredentials'

export function useOllamaModels(settings: Record<string, unknown>, enabled = true) {
  const keys = aiProviderRegistry.ollama.settingKeys
  const apiBaseUrl = String(settings[keys.apibase] || '')
  const revision = getCredentialInfo('ollama', settings)?.revision
  const key = getOllamaDiscoveryQueryKey(apiBaseUrl, settings[keys.requestHeaders])
  return useQuery({
    enabled,
    queryKey: [...key, revision],
    queryFn: async ({ signal }) => {
      const { headers } = await resolveProviderCredentials('ollama', settings)
      return discoverOllamaModels({ apiBaseUrl, headers, signal })
    },
    staleTime: OLLAMA_DISCOVERY_STALE_TIME_MS,
    retry: false,
    refetchOnWindowFocus: false,
  })
}
