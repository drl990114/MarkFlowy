import { describe, expect, it, vi } from 'vitest'
import { discoverProviderModels } from './providerDiscovery'
import { readDiscoveryJson } from './discoveryHttp'

const defaults = {
  provider: 'openai' as const,
  apiBase: '',
  apiKey: 'sk-only-for-test',
  headers: {},
}
const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), { status })

describe('provider model discovery', () => {
  it.each([
    ['openai', 'https://api.openai.com/v1/models'],
    ['deepseek', 'https://api.deepseek.com/models'],
  ] as const)('uses the same %s default and credentials as the SDK', async (provider, url) => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      json({
        data: [
          { id: ' a ' },
          { id: 'b:latest' },
          { id: 'a' },
          { id: 'a,b' },
          { id: 'echo-' + defaults.apiKey },
          { id: 42 },
        ],
      }),
    )
    const result = await discoverProviderModels({
      ...defaults,
      provider,
      headers: { 'X-Org': 'tenant' },
      fetchFn,
    })
    expect(result).toEqual(['a', 'b:latest'])
    const [address, init] = fetchFn.mock.calls[0]
    expect(address).toBe(url)
    expect(init?.redirect).toBe('error')
    const headers = new Headers(init?.headers)
    expect(headers.get('authorization')).toBe('Bearer ' + defaults.apiKey)
    expect(headers.get('x-org')).toBe('tenant')
  })

  it('supports keyless local OpenAI-compatible lists and custom header auth', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(json([{ id: 'local' }]))
      .mockResolvedValueOnce(json({ data: [] }))
    const options = { ...defaults, apiKey: '', apiBase: 'http://localhost:1234/v1/', fetchFn }
    expect(await discoverProviderModels(options)).toEqual(['local'])
    expect(fetchFn.mock.calls[0][0]).toBe('http://localhost:1234/v1/models')
    expect(fetchFn.mock.calls[0][1].headers.has('Authorization')).toBe(false)
    await discoverProviderModels({ ...defaults, headers: { authorization: 'custom' }, fetchFn })
    expect(fetchFn.mock.calls[1][1].headers.get('Authorization')).toBe('custom')
  })

  it('paginates Gemini on the same endpoint and keeps generative model IDs', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        json({
          models: [
            { name: 'models/chat', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/embedding', supportedGenerationMethods: ['embedContent'] },
          ],
          nextPageToken: 'page?token=1&next=2',
        }),
      )
      .mockResolvedValueOnce(json({ models: [{ name: 'models/chat' }, { name: 'models/next' }] }))
    const result = await discoverProviderModels({ ...defaults, provider: 'google', fetchFn })
    expect(result).toEqual(['chat', 'next'])
    const [url, init] = fetchFn.mock.calls[1]
    expect(new URL(url).pathname).toBe('/v1beta/models')
    expect(new URL(url).searchParams.get('pageToken')).toBe('page?token=1&next=2')
    expect(init.headers.get('x-goog-api-key')).toBe(defaults.apiKey)
    expect(url).not.toContain(defaults.apiKey)
  })

  it('stops a repeating cursor and cancels oversize streams without content length', async () => {
    const fetchFn = vi.fn(async () => json({ models: [], nextPageToken: 'same' }))
    await expect(
      discoverProviderModels({ ...defaults, provider: 'google', fetchFn }),
    ).rejects.toMatchObject({ code: 'unsupported' })
    expect(fetchFn).toHaveBeenCalledTimes(2)
    await expect(
      readDiscoveryJson(json({ content: 'a'.repeat(128) }), { bytes: 16 }),
    ).rejects.toMatchObject({ code: 'tooLarge' })
  })

  it.each([
    'http://remote.test/v1',
    'https://user:pwd@remote.test',
    'https://remote.test/v1?key=1',
    'https://remote.test/#frag',
    'file:///tmp',
    'http://127.0.0.1.remote.test',
  ])('rejects %s without sending credentials', async (apiBase) => {
    const fetchFn = vi.fn()
    await expect(discoverProviderModels({ ...defaults, apiBase, fetchFn })).rejects.toMatchObject({
      code: 'address',
    })
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it.each([
    [401, 'auth'],
    [403, 'auth'],
    [404, 'unsupported'],
    [429, 'rateLimit'],
    [500, 'unavailable'],
    [302, 'unavailable'],
  ] as const)('sanitizes HTTP %s', async (status, code) => {
    const fetchFn = vi.fn(async () => json({ error: defaults.apiKey }, status))
    await expect(discoverProviderModels({ ...defaults, fetchFn })).rejects.toMatchObject({
      code,
      message: code,
    })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('uses a bounded timeout and hides network errors', async () => {
    const fetchFn: typeof fetch = (_url, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error(defaults.apiKey)))
      })
    await expect(
      discoverProviderModels({ ...defaults, fetchFn, timeoutMs: 5 }),
    ).rejects.toMatchObject({ code: 'timeout', message: 'timeout' })
  })

  it('reuses Ollama discovery and filters embedding-only models', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(json({ models: [{ name: 'chat:7b' }, { name: 'embed' }] }))
      .mockResolvedValueOnce(json({ capabilities: ['completion'] }))
      .mockResolvedValueOnce(json({ capabilities: ['embedding'] }))
    expect(
      await discoverProviderModels({ ...defaults, provider: 'ollama', apiKey: '', fetchFn }),
    ).toEqual(['chat:7b'])
    expect(fetchFn.mock.calls[0][0]).toBe('http://127.0.0.1:11434/api/tags')
  })

  it('recognizes invalid Gemini keys without returning the echoed key', async () => {
    const fetchFn = vi.fn(async () =>
      json({ error: { details: [{ reason: 'API_KEY_INVALID' }], message: defaults.apiKey } }, 400),
    )
    await expect(
      discoverProviderModels({ ...defaults, provider: 'google', fetchFn }),
    ).rejects.toMatchObject({ code: 'auth', message: 'auth' })
  })

  it('never offers a gateway-echoed bearer token as a model id', async () => {
    const fetchFn = vi.fn(async () => json({ data: [{ id: 'secret-echo' }, { id: 'actual' }] }))
    await expect(
      discoverProviderModels({
        ...defaults,
        apiKey: '',
        headers: { Authorization: 'Bearer secret-echo' },
        fetchFn,
      }),
    ).resolves.toEqual(['actual'])
  })
})
