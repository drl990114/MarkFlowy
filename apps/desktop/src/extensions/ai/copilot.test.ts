import { beforeEach, expect, it, vi } from 'vitest'
import useAppSettingStore from '@/stores/useAppSettingStore'
import { MAX_COMPLETION, requestCompletion, streamCompletion, useCopilotPause } from './copilot'

const stream = vi.hoisted(() => vi.fn())
vi.mock('./api', () => ({ streamAIText: stream }))

const settings = { copilot_enabled: true, copilot_provider: 'Google', copilot_model: 'writer' }
const context = {
  previousBlock: 'before',
  currentBlockBefore: 'Some text',
  currentBlockAfter: '',
  nextBlock: 'next',
}

beforeEach(() => {
  useAppSettingStore.setState({ settingData: settings })
  useCopilotPause.setState({ paused: false, failed: false })
  stream.mockReset().mockResolvedValue({
    fullStream: [
      { type: 'text-delta', text: ' suggestion' },
      { type: 'text-delta', text: ' one\nunexpected' },
    ],
  })
})

it('separates system instructions and bounded user context for Google', async () => {
  const output = await Array.fromAsync(
    streamCompletion({ ...context, previousBlock: 'a'.repeat(4000) }),
  )
  expect(output).toEqual([' suggestion', ' one'])
  const options = stream.mock.calls[0][0]
  expect(options.modelKey).toBe('google:writer')
  expect(options.system).not.toContain(context.currentBlockBefore)
  expect(options.messages[0].role).toBe('user')
  expect(JSON.parse(options.messages[0].content).previous.length).toBe(200)
  expect(options.maxOutputTokens).toBe(96)
})

it('stops reading when the editor cancels and closes the request', async () => {
  const controller = new AbortController()
  const iterator = streamCompletion({ ...context, signal: controller.signal })
  expect((await iterator.next()).value).toBe(' suggestion')
  const signal = stream.mock.calls[0][0].abortSignal
  expect(signal.aborted).toBe(false)
  controller.abort()
  expect(signal.aborted).toBe(true)
  expect((await iterator.next()).done).toBe(true)
})

it('applies live preferences, including manual completion during an automatic pause', async () => {
  useAppSettingStore.setState({ settingData: { ...settings, copilot_enabled: false } })
  expect(requestCompletion(context)).toBeNull()
  useAppSettingStore.setState({ settingData: settings })
  expect(
    await Array.fromAsync(streamCompletion({ ...context, currentBlockAfter: 'exists' })),
  ).toEqual([])
  useCopilotPause.setState({ paused: true })
  expect(requestCompletion(context)).toBeNull()
  expect(stream).not.toHaveBeenCalled()
  expect(
    await Array.fromAsync(requestCompletion({ ...context, triggerKind: 'explicit' })!),
  ).toHaveLength(2)
})

it('bounds long suggestions and does not propagate network errors to the editor', async () => {
  stream.mockResolvedValueOnce({ fullStream: [{ type: 'text-delta', text: 'x'.repeat(800) }] })
  expect((await Array.fromAsync(streamCompletion(context)))[0]).toHaveLength(MAX_COMPLETION)
  stream.mockRejectedValueOnce(new Error('network'))
  expect(await Array.fromAsync(streamCompletion(context))).toEqual([])
  expect(useCopilotPause.getState().failed).toBe(true)
})
