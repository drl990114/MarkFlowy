import {
  aiProviderRegistry,
  normalizeOllamaApiBaseUrl,
  type AIProviderId,
} from './aiProvidersService'
import {
  discoveryAbort,
  DiscoveryError,
  discoveryFetch,
  readDiscoveryJson,
  sensitiveHeaderValues,
  validModelId,
  validateDiscoveryBase,
} from './discoveryHttp'
import { discoverOllamaModels } from './ollamaDiscovery'
import type { ProviderCredentials } from './providerCredentials'

type DiscoveryOptions = ProviderCredentials & {
  provider: AIProviderId
  apiBase: string
  signal?: AbortSignal
  fetchFn?: typeof fetch
  timeoutMs?: number
}

function parsePage(payload: unknown, google: boolean, secrets: string[]) {
  const data = payload as { models?: unknown; data?: unknown; nextPageToken?: unknown } | null
  const entries = google ? data?.models : Array.isArray(payload) ? payload : data?.data
  if (!Array.isArray(entries)) throw new DiscoveryError('unsupported')
  if (entries.length > 10_000) throw new DiscoveryError('tooLarge')
  const ids: string[] = []
  let excluded = false
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue
    const raw = google ? entry.name : entry.id
    if (typeof raw !== 'string') continue
    if (
      google &&
      Array.isArray(entry.supportedGenerationMethods) &&
      !entry.supportedGenerationMethods.includes('generateContent')
    ) {
      excluded = true
      continue
    }
    const id = google ? raw.trim().replace(/^models\//, '') : raw.trim()
    if (validModelId(id, secrets)) ids.push(id)
  }
  if (entries.length && !excluded && !ids.length) throw new DiscoveryError('unsupported')
  const cursor = google ? data?.nextPageToken : undefined
  if (
    cursor &&
    (typeof cursor !== 'string' ||
      cursor.length > 4096 ||
      secrets.some((s) => s && cursor.includes(s)))
  ) {
    throw new DiscoveryError('unsupported')
  }
  return { ids, cursor: typeof cursor === 'string' ? cursor : '' }
}

export async function discoverProviderModels(options: DiscoveryOptions): Promise<string[]> {
  const { provider, apiKey, headers, fetchFn = discoveryFetch } = options
  const base =
    options.apiBase.trim().replace(/\/+$/, '') || aiProviderRegistry[provider].defaultBaseUrl
  if (provider === 'ollama') {
    const result = await discoverOllamaModels({
      apiBaseUrl: normalizeOllamaApiBaseUrl(base),
      headers,
      fetchFn,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    })
    return result.models.map(({ modelId }) => modelId)
  }

  validateDiscoveryBase(base)
  const google = provider === 'google'
  const auth = google ? 'x-goog-api-key' : 'Authorization'
  const requestHeaders = new Headers(headers)
  if (apiKey && !requestHeaders.has(auth))
    requestHeaders.set(auth, google ? apiKey : `Bearer ${apiKey}`)
  if (
    /\s/.test(apiKey) ||
    (base === aiProviderRegistry[provider].defaultBaseUrl && !requestHeaders.has(auth))
  ) {
    throw new DiscoveryError('auth')
  }
  const url = new URL(`${base}/models`)
  if (google) url.searchParams.set('pageSize', '1000')
  const { signal, dispose } = discoveryAbort(options.signal, options.timeoutMs ?? 15_000)
  const budget = { bytes: 8 * 1024 * 1024 }
  const ids = new Set<string>()
  const cursors = new Set<string>()
  const secrets = [apiKey, ...sensitiveHeaderValues(headers)]
  try {
    for (let page = 0; page < 20; page++) {
      const response = await fetchFn(url.href, {
        headers: requestHeaders,
        signal,
        redirect: 'error',
      })
      const { ids: rows, cursor } = parsePage(
        await readDiscoveryJson(response, budget),
        google,
        secrets,
      )
      for (const id of rows) ids.add(id)
      if (ids.size > 10_000) throw new DiscoveryError('tooLarge')
      if (!cursor) return [...ids]
      if (cursors.has(cursor)) throw new DiscoveryError('unsupported')
      cursors.add(cursor)
      url.searchParams.set('pageToken', cursor)
    }
    throw new DiscoveryError('tooLarge')
  } catch (error) {
    // Neither raw response bodies nor exceptions from a gateway belong in settings.
    if (signal.aborted) throw new DiscoveryError('timeout')
    if (error instanceof DiscoveryError) throw error
    throw new DiscoveryError('unavailable')
  } finally {
    dispose()
  }
}
