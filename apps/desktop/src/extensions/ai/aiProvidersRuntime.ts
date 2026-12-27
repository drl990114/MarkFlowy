import { createDeepSeek } from '@ai-sdk/deepseek'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { fetch as tauriFetch } from '@tauri-apps/plugin-http'
import { generateText, streamText } from 'ai'
import { createOllama } from 'ollama-ai-provider-v2'
import type {
  AIGenerateTextParams,
  AIProviderRuntimeHandler,
  AIProviders,
} from './aiProvidersService'
import { normalizeOllamaApiBaseUrl } from './aiProvidersService'

// Tauri's native client uses maxRedirections, independent of RequestInit.redirect.
// Do not forward credentials (including custom headers) to a redirect target.
const providerFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers)
  if (headers.get('Authorization')?.trim() === 'Bearer') headers.delete('Authorization')
  if (headers.get('x-goog-api-key') === '') headers.delete('x-goog-api-key')
  return tauriFetch(input, { ...init, headers, maxRedirections: 0 })
}

type Connection = Pick<
  AIGenerateTextParams,
  'sdkProvider' | 'url' | 'model' | 'apiKey' | 'headers' | 'apiStyle'
>

function createModel({ sdkProvider, url, apiKey, headers, model, apiStyle }: Connection) {
  // The SDK merges plain objects before constructing Headers. Use its casing so
  // a custom auth header overrides the SDK value instead of getting appended.
  const sdkHeaders = Object.fromEntries(
    Object.entries(headers ?? {}).map(([key, value]) => {
      if (key.toLowerCase() === 'authorization') return ['Authorization', value]
      if (key.toLowerCase() === 'x-goog-api-key') return ['x-goog-api-key', value]
      return [key, value]
    }),
  )
  const options = { baseURL: url || undefined, apiKey, headers: sdkHeaders, fetch: providerFetch }
  switch (sdkProvider) {
    case 'openai': {
      const openai = createOpenAI(options)
      return apiStyle === 'chat' ? openai.chat(model) : openai(model)
    }
    case 'deepseek':
      return createDeepSeek(options)(model)
    case 'google':
      return createGoogleGenerativeAI(options)(model)
    case 'ollama':
      return createOllama({
        baseURL: normalizeOllamaApiBaseUrl(url),
        headers,
        fetch: providerFetch,
      })(model)
  }
}

function splitSystem<T extends { messages?: AIGenerateTextParams['messages']; system?: unknown }>(
  request: T,
) {
  const first = request.messages?.[0]
  return !request.system && first?.role === 'system'
    ? { ...request, system: first.content, messages: request.messages!.slice(1) }
    : request
}

const runtime: AIProviderRuntimeHandler = {
  async generateText({ sdkProvider, url, apiKey, headers, model, apiStyle, ...request }) {
    const { text } = await generateText({
      ...splitSystem(request),
      model: createModel({ sdkProvider, url, apiKey, headers, model, apiStyle }),
    })
    return text
  },
  async streamText({ sdkProvider, url, apiKey, headers, model, apiStyle, ...request }) {
    return streamText({
      ...splitSystem(request),
      model: createModel({ sdkProvider, url, apiKey, headers, model, apiStyle }),
    })
  },
}

export const generateTextHandlerMap: Record<AIProviders, AIProviderRuntimeHandler> = {
  openai: runtime,
  deepseek: runtime,
  google: runtime,
  ollama: runtime,
}
