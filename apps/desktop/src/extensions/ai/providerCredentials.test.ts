import useAppSettingStore from '@/stores/useAppSettingStore'
import { streamCompletion } from './copilot'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { connectionSettings, modelEndpoint, resolveAIModelConfig } from './aiProvidersService'
import { buildAIModelCatalog } from './aiModelCatalog'
import { aiGenerateTextRequest, streamAIText } from './api'
import { resolveCopilotModelConfig } from './copilotModelConfig'
import { getModelRequestOptions } from './providerCredentials'

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), fetch: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }))
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: mocks.fetch }))
vi.mock('@/helper', () => ({ filterObjectEmptyValues: (params: unknown) => params }))

const settings = {
  extensions_chatgpt_models: 'chat',
  extensions_chatgpt_apibase: 'https://gateway.example/v1',
  copilot_provider: 'DeepSeek',
  copilot_model: 'write',
  extensions_deepseek_models: 'write',
  ai_credentials: {
    openai: { hasKey: true, headerNames: [], revision: 'openai-revision' },
    deepseek: { hasKey: true, headerNames: [], revision: 'deepseek-revision' },
  },
}
const messages = [{ role: 'user' as const, content: 'test' }]

beforeEach(() => {
  vi.resetAllMocks()
  mocks.invoke.mockImplementation(async (_command, { provider }) => ({
    apiKey: provider + '-test-secret',
    headers: { 'X-Custom': provider + '-header' },
  }))
})

describe('provider secrets at the request boundary', () => {
  it('builds the catalog from metadata without unlocking and resolves only the Copilot provider', async () => {
    const catalog = buildAIModelCatalog({ ...settings, extensions_chatgpt_apibase: '' })
    expect(catalog.configuredProviderIds).toEqual(['openai', 'deepseek'])
    expect(mocks.invoke).not.toHaveBeenCalled()
    const config = resolveCopilotModelConfig(settings)
    expect(config.apiKey).toBe('')
    const options = await getModelRequestOptions(config, settings)
    expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith('resolve_ai_credentials', {
      provider: 'deepseek',
      apiBase: '',
      revision: 'deepseek-revision',
    })
    expect(options.apiKey).toBe('deepseek-test-secret')
    expect(JSON.stringify(settings)).not.toContain('test-secret')
  })

  it('does not unlock credentials for a previously resolved endpoint after a settings change', async () => {
    const config = resolveCopilotModelConfig(settings)
    const next = { ...settings, extensions_deepseek_apibase: 'https://other.example/v1' }
    await expect(getModelRequestOptions(config, next)).rejects.toThrow('connection changed')
    expect(mocks.invoke).not.toHaveBeenCalled()
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it.each([
    ['responses', '/responses'],
    ['chat', '/chat/completions'],
  ] as const)('uses the installed OpenAI adapter for %s when streaming', async (style, path) => {
    mocks.fetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'denied' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    )
    const result = await streamAIText({
      modelKey: 'openai:chat',
      settings: { ...settings, extensions_chatgpt_api_style: style },
      messages,
      onError: vi.fn(),
    })
    await result.consumeStream()
    expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith('resolve_ai_credentials', {
      provider: 'openai',
      apiBase: 'https://gateway.example/v1',
      revision: 'openai-revision',
    })
    const [url, init] = mocks.fetch.mock.calls[0]
    expect(url).toBe('https://gateway.example/v1' + path)
    expect(init.headers.get('authorization')).toBe('Bearer openai-test-secret')
    expect(init.headers.get('X-Custom')).toBe('openai-header')
    expect(init.maxRedirections).toBe(0)
    expect(init.body).not.toContain('test-secret')
  })

  it('calls a local compatible server without injecting a blank Authorization header', async () => {
    mocks.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'local',
          created: 1,
          model: 'test',
          choices: [
            { index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' },
          ],
        }),
        { headers: { 'content-type': 'application/json' } },
      ),
    )
    const local = {
      copilot_provider: 'ChatGPT',
      copilot_model: 'test',
      extensions_chatgpt_apibase: 'http://localhost:1234/v1',
      extensions_chatgpt_api_style: 'chat',
    }
    const request = await getModelRequestOptions(resolveCopilotModelConfig(local), local)
    const answer = await aiGenerateTextRequest({ ...request, messages })
    expect(answer).toBe('ok')
    expect(mocks.invoke).not.toHaveBeenCalled()
    expect(mocks.fetch.mock.calls[0][0]).toBe('http://localhost:1234/v1/chat/completions')
    expect(mocks.fetch.mock.calls[0][1].headers.get('authorization')).toBeNull()
  })

  it('fails closed when the native credential store cannot unlock', async () => {
    mocks.invoke.mockRejectedValueOnce('credentials')
    await expect(streamAIText({ settings, modelKey: 'openai:chat', messages })).rejects.toBe(
      'credentials',
    )
    expect(mocks.fetch).not.toHaveBeenCalled()
  })
})

it('isolates same-name models across compatible connections, including the Copilot selection', async () => {
  const profiles = {
    ...settings,
    copilot_provider: 'openai@second',
    copilot_model: 'chat',
    ai_connections: {
      'openai@first': {
        name: 'local',
        apiBase: 'http://localhost:1234/v1',
        apiStyle: 'chat',
        models: 'chat',
      },
      'openai@second': {
        name: 'remote',
        apiBase: 'https://other.example/v1',
        apiStyle: 'responses',
        models: 'chat',
      },
    },
    ai_credentials: {
      ...settings.ai_credentials,
      'openai@second': { revision: 'two', hasKey: true, headerNames: [] },
    },
  }
  expect(buildAIModelCatalog(profiles).modelsByProvider.openai.map((item) => item.key)).toEqual([
    'openai:chat',
    'openai@first:chat',
    'openai@second:chat',
  ])
  const local = resolveAIModelConfig('openai@first:chat', profiles)
  expect(modelEndpoint(local.key, profiles).local).toBe(true)
  expect(await getModelRequestOptions(local, profiles)).toEqual({
    sdkProvider: 'openai',
    apiStyle: 'chat',
    model: 'chat',
    url: 'http://localhost:1234/v1',
    apiKey: '',
    headers: {},
  })
  expect(mocks.invoke).not.toHaveBeenCalled()
  const remote = resolveCopilotModelConfig(profiles)
  expect(modelEndpoint(remote.key, profiles).local).toBe(false)
  expect((await getModelRequestOptions(remote, profiles)).apiKey).toBe('openai@second-test-secret')
  expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith('resolve_ai_credentials', {
    provider: 'openai@second',
    apiBase: 'https://other.example/v1',
    revision: 'two',
  })
  expect(() => resolveAIModelConfig('openai@deleted:chat', profiles)).toThrow()
  expect(connectionSettings(profiles, 'openai@new', true).extensions_chatgpt_apibase).toBe('')
})

it('sends Google a nonempty user message for editor completion through the installed SDK', async () => {
  useAppSettingStore.setState({
    settingData: {
      copilot_enabled: true,
      copilot_provider: 'Google',
      copilot_model: 'gemini-2.5-flash',
      extensions_google_apikey: 'test-only',
    },
  })
  mocks.fetch.mockResolvedValueOnce(
    new Response(
      'data: ' +
        JSON.stringify({
          candidates: [
            {
              content: { role: 'model', parts: [{ text: ' continuation' }] },
              finishReason: 'STOP',
              index: 0,
            },
          ],
        }) +
        '\n\n',
      { headers: { 'content-type': 'text/event-stream' } },
    ),
  )
  const chunks = await Array.fromAsync(
    streamCompletion({
      currentBlockBefore: 'an editor sentence',
      currentBlockAfter: '',
      previousBlock: '',
      nextBlock: '',
    }),
  )
  expect(mocks.fetch).toHaveBeenCalledOnce()
  const [url, init] = mocks.fetch.mock.calls[0]
  expect(url).toContain('gemini-2.5-flash:streamGenerateContent')
  const body = JSON.parse(init.body)
  expect(body.contents).toHaveLength(1)
  expect(body.contents[0].role).toBe('user')
  expect(body.contents[0].parts[0].text).toContain('an editor sentence')
  expect(JSON.stringify(body.systemInstruction)).not.toContain('an editor sentence')
  expect(chunks).toEqual([' continuation'])
})
