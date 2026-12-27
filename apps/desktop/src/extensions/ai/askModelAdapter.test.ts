import type { ChatModelRunResult, ThreadMessageLike } from '@assistant-ui/react'
import { ExportedMessageRepository } from '@assistant-ui/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/helper/files', () => ({ getFileObject: vi.fn() }))
vi.mock('@/stores/useEditorStore', () => ({
  default: { getState: () => ({ activeId: undefined, opened: [] }) },
}))
vi.mock('@/stores/useAppSettingStore', () => ({
  default: { getState: () => ({ settingData: {} }) },
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
const transport = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('@tauri-apps/plugin-http', () => transport)
vi.mock('./api', () => ({ streamAIText: vi.fn() }))
import { generateTextHandlerMap } from './aiProvidersRuntime'
import { buildReasoningProviderOptions } from './aiReasoning'
import { buildAskModelMessages, createAskModelAdapter } from './askModelAdapter'

function toMessages(messages: ThreadMessageLike[]) {
  return ExportedMessageRepository.fromArray(messages).messages.map(({ message }) => message)
}

async function collectResponse(adapter: ReturnType<typeof createAskModelAdapter>, runConfig = {}) {
  const run = adapter.run({
    messages: toMessages([{ role: 'user', content: 'question' }]),
    runConfig,
    abortSignal: new AbortController().signal,
    context: { tools: {}, system: '', callSettings: {} },
    unstable_getMessage: () => toMessages([{ role: 'assistant', content: '' }])[0],
  }) as AsyncGenerator<ChatModelRunResult>
  const output: ChatModelRunResult[] = []
  for await (const item of run) output.push(item)
  return output
}

describe('Ask ChatModelAdapter', () => {
  it('sends frozen bodies only for the current request and names for old attachments', () => {
    const messages = toMessages([
      {
        role: 'user',
        content: 'old question',
        attachments: [
          {
            id: 'old',
            type: 'document',
            name: 'old.md',
            status: { type: 'complete' },
            content: [{ type: 'text', text: 'OLD SECRET BODY' }],
          },
        ],
      },
      { role: 'assistant', content: 'old answer' },
      {
        role: 'user',
        content: 'new question',
        attachments: [
          {
            id: 'new',
            type: 'document',
            name: 'new.md',
            status: { type: 'complete' },
            content: [{ type: 'text', text: 'NEW FROZEN BODY' }],
          },
        ],
      },
    ])

    const result = buildAskModelMessages(messages)
    expect(result.map(({ content }) => String(content)).join('\n')).not.toContain('OLD SECRET BODY')
    expect(result.map(({ content }) => String(content)).join('\n')).toContain(
      '[Attached document: old.md]',
    )
    expect(result.at(-1)?.content).toContain('NEW FROZEN BODY')
  })

  it('yields cumulative text at the buffer threshold', async () => {
    const stream = vi.fn(async () => ({
      textStream: (async function* () {
        yield 'a'.repeat(200)
        yield 'b'.repeat(80)
      })(),
    }))
    const adapter = createAskModelAdapter({
      getModelKey: () => 'openai:gpt-test',
      getSettings: () => ({}),
      stream: stream as never,
      now: () => 1,
    })
    const abortController = new AbortController()
    const output: ChatModelRunResult[] = []
    const run = adapter.run({
      messages: toMessages([{ role: 'user', content: 'question' }]),
      runConfig: { custom: { modelKey: 'openai:gpt-test' } },
      abortSignal: abortController.signal,
      context: { tools: {}, system: '', callSettings: {} },
      unstable_getMessage: () => toMessages([{ role: 'assistant', content: '' }])[0],
    }) as AsyncGenerator<ChatModelRunResult>
    for await (const item of run) {
      output.push(item)
    }

    expect(stream).toHaveBeenCalledWith(
      expect.objectContaining({
        modelKey: 'openai:gpt-test',
        abortSignal: abortController.signal,
      }),
    )
    expect(output.at(-1)?.content).toEqual([
      { type: 'text', text: `${'a'.repeat(200)}${'b'.repeat(80)}` },
    ])
  })

  it('streams reasoning and text parts from fullStream and forwards reasoningEffort', async () => {
    const stream = vi.fn(async () => ({
      fullStream: (async function* () {
        yield { type: 'reasoning-delta', text: 'step 1' }
        yield { type: 'reasoning-delta', text: ' -> step 2' }
        yield { type: 'text-delta', text: 'final answer' }
      })(),
    }))
    const adapter = createAskModelAdapter({
      getModelKey: () => 'openai:o3',
      getReasoningEffort: () => 'high',
      getSettings: () => ({}),
      stream: stream as never,
      now: () => 1,
    })
    const abortController = new AbortController()
    const output: ChatModelRunResult[] = []
    const run = adapter.run({
      messages: toMessages([{ role: 'user', content: 'solve this' }]),
      runConfig: { custom: { modelKey: 'ollama:previous', reasoningEffort: 'default' } },
      abortSignal: abortController.signal,
      context: { tools: {}, system: '', callSettings: {} },
      unstable_getMessage: () => toMessages([{ role: 'assistant', content: '' }])[0],
    }) as AsyncGenerator<ChatModelRunResult>
    for await (const item of run) {
      output.push(item)
    }

    expect(stream).toHaveBeenCalledWith(
      expect.objectContaining({
        modelKey: 'openai:o3',
        reasoningEffort: 'high',
      }),
    )
    expect(output.at(-1)?.content).toEqual([
      { type: 'reasoning', text: 'step 1 -> step 2' },
      { type: 'text', text: 'final answer' },
    ])
  })

  it('serializes a Gemini 2.5 budget through the SDK and surfaces an HTTP error', async () => {
    transport.fetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: { message: 'Invalid request', status: 'INVALID_ARGUMENT', code: 400 },
        }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      ),
    )
    const model = 'gemini-2.5-pro'
    const adapter = createAskModelAdapter({
      getModelKey: () => 'google:gemini-2.5-pro',
      getReasoningEffort: () => 'high',
      stream: async ({ messages, reasoningEffort }) =>
        generateTextHandlerMap.google.streamText({
          sdkProvider: 'google',
          url: 'https://example.test/v1beta',
          apiKey: 'test-only',
          model,
          messages,
          providerOptions: buildReasoningProviderOptions('google', model, reasoningEffort),
          onError: vi.fn(),
        }),
    })
    const output = await collectResponse(adapter)
    const request = JSON.parse(transport.fetch.mock.calls[0][1].body)
    expect(request.generationConfig.thinkingConfig).toEqual({
      includeThoughts: true,
      thinkingBudget: 8192,
    })
    expect(output.at(-1)?.status).toMatchObject({ type: 'incomplete', reason: 'error' })
  })

  it.each([
    { type: 'error', error: new Error('provider rejected the request') },
    { type: 'finish', finishReason: 'error' },
    { type: 'finish-step', finishReason: 'error' },
  ])('keeps buffered text and reports a provider failure on $type', async (failure) => {
    const adapter = createAskModelAdapter({
      getModelKey: () => 'openai:gpt-test',
      stream: (async () => ({
        fullStream: (async function* () {
          yield { type: 'text-delta', text: 'partial' }
          yield failure
          yield { type: 'finish', finishReason: 'stop' }
        })(),
      })) as never,
      now: () => 1,
    })
    const output = await collectResponse(adapter)
    expect(output.at(-1)).toMatchObject({
      content: [{ type: 'text', text: 'partial' }],
      status: { type: 'incomplete', reason: 'error', error: expect.any(String) },
    })
    expect(output.some((item) => item.status?.type === 'complete')).toBe(false)
  })

  it.each(['length', 'content-filter'])('preserves a %s stop as an incomplete reply', async (finishReason) => {
    const adapter = createAskModelAdapter({
      getModelKey: () => 'openai:gpt-test',
      stream: (async () => ({
        fullStream: (async function* () {
          yield { type: 'finish', finishReason }
        })(),
      })) as never,
    })
    expect((await collectResponse(adapter)).at(-1)?.status).toEqual({
      type: 'incomplete', reason: finishReason,
    })
  })

  it('trims history by complete turns instead of retaining an orphan assistant answer', () => {
    const messages = toMessages([
      { role: 'user', content: 'x'.repeat(13_000) },
      { role: 'assistant', content: 'short old answer' },
      { role: 'user', content: 'current question' },
    ])

    const result = buildAskModelMessages(messages)
    expect(result.map(({ role }) => role)).toEqual(['system', 'user'])
    expect(result.at(-1)?.content).toBe('current question')
  })

  it('throws an AbortError without a final result after cancellation', async () => {
    const abortController = new AbortController()
    const adapter = createAskModelAdapter({
      getModelKey: () => 'openai:gpt-test',
      getSettings: () => ({}),
      stream: (async () => ({
        textStream: (async function* () {
          abortController.abort()
          yield 'ignored'
        })(),
      })) as never,
    })
    const output: ChatModelRunResult[] = []
    const run = adapter.run({
      messages: toMessages([{ role: 'user', content: 'question' }]),
      runConfig: {},
      abortSignal: abortController.signal,
      context: { tools: {}, system: '', callSettings: {} },
      unstable_getMessage: () => toMessages([{ role: 'assistant', content: '' }])[0],
    }) as AsyncGenerator<ChatModelRunResult>
    await expect(async () => {
      for await (const item of run) output.push(item)
    }).rejects.toMatchObject({ name: 'AbortError' })
    expect(output).toEqual([])
  })
})

it('resolves the latest preference when assistant-ui copies a stale run config', async () => {
  const stream = vi.fn(async () => ({ textStream: [] }))
  const adapter = createAskModelAdapter({
    getModelKey: () => 'ollama:local',
    getReasoningEffort: () => 'default',
    stream: stream as never,
  })
  await collectResponse(adapter, { custom: { modelKey: 'openai:o3', reasoningEffort: 'high' } })
  expect(stream).toHaveBeenCalledWith(
    expect.objectContaining({ modelKey: 'ollama:local', reasoningEffort: 'default' }),
  )
})

it('strips old attachment envelope paths without removing content', () => {
  const messages = toMessages([
    {
      role: 'user',
      content: 'new',
      attachments: [
        {
          type: 'document',
          name: 'a.md',
          id: 'old',
          status: { type: 'complete' },
          content: [
            {
              type: 'text',
              text: '<document_context name="a.md" path="/private/p/a.md" truncated="true">\nold text',
            },
          ],
        },
      ],
    },
  ])
  expect(buildAskModelMessages(messages).at(-1)?.content).toBe(
    'new\n\n<document_context name="a.md" truncated="true">\nold text',
  )
})

it('keeps URL and document sources in the final result without unsafe URLs or duplicates', async () => {
  const source = { type: 'source', sourceType: 'url', id: '1', url: 'https://example.test/doc' }
  const reply = await collectResponse(
    createAskModelAdapter({
      getModelKey: () => 'openai:test',
      stream: (async () => ({
        fullStream: [
          source,
          source,
          { ...source, url: 'file:///tmp/local' },
          {
            type: 'source',
            sourceType: 'document',
            id: '2',
            title: 'Note',
            mediaType: 'text/plain',
          },
          { type: 'text-delta', text: 'Answer' },
        ],
      })) as never,
    }),
  )
  expect(reply.at(-1)?.content).toEqual([
    { type: 'text', text: 'Answer' },
    source,
    expect.objectContaining({ title: 'Note' }),
  ])
})
