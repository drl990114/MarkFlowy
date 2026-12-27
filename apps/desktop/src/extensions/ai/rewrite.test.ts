import { beforeEach, expect, it, vi } from 'vitest'
import { rewriteSelection, rewrites } from './rewrite'

const stream = vi.hoisted(() => vi.fn())
vi.mock('./api', () => ({ streamAIText: stream }))

beforeEach(() => stream.mockReset())

const request = () => ({
  modelKey: 'openai@second:writer' as const,
  markdown: ' **Some text**\n',
  kind: 'polish' as const,
  instruction: 'English',
  onText: vi.fn(),
  settings: {},
  signal: new AbortController().signal,
})

it.each(rewrites)(
  'uses the selected model for %s, keeping user data separate from the task',
  async (kind) => {
    const options = { ...request(), kind }
    stream.mockResolvedValue({
      fullStream: [
        { type: 'reasoning-delta', text: 'private' },
        { type: 'text-delta', text: '**new**' },
        { type: 'finish', finishReason: 'stop' },
      ],
    })
    expect(await rewriteSelection(options)).toBe(' **new**\n')
    expect(options.onText).toHaveBeenCalledExactlyOnceWith('**new**')
    expect(stream).toHaveBeenCalledWith(
      expect.objectContaining({
        modelKey: options.modelKey,
        abortSignal: options.signal,
        messages: [{ role: 'user', content: options.markdown }],
      }),
    )
    expect(stream.mock.calls[0][0].system).not.toContain(options.markdown)
  },
)

it.each(['length', 'content-filter', 'error'])(
  'blocks incomplete %s results',
  async (finishReason) => {
    stream.mockResolvedValue({
      fullStream: [
        { type: 'text-delta', text: 'partial' },
        { type: 'finish', finishReason },
      ],
    })
    await expect(rewriteSelection(request())).rejects.toThrow()
  },
)

it('ignores late chunks after cancel', async () => {
  const controller = new AbortController()
  const options = { ...request(), signal: controller.signal }
  stream.mockResolvedValue({ fullStream: [{ type: 'text-delta', text: 'late' }] })
  const pending = rewriteSelection(options)
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(options.onText).not.toHaveBeenCalled()
})
