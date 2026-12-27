// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import useAppSettingStore from '@/stores/useAppSettingStore'
import { useAIModelPreference } from './aiModelPreference'
import AiRewriteDialog from './AiRewriteDialog'

const mocks = vi.hoisted(() => ({ stream: vi.fn(), confirm: vi.fn() }))
vi.mock('./api', () => ({ streamAIText: mocks.stream }))
vi.mock('./useOllamaModels', () => ({
  useOllamaModels: () => ({ data: { models: [] }, isStale: false }),
}))
vi.mock('@/services/dialog', () => ({ dialog: { confirm: mocks.confirm } }))
vi.mock('@/commands', () => ({ commandRegistry: { execute: vi.fn() } }))
vi.mock('@/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/components/LocalHistory/HistoryDiffPreview', () => ({
  HistoryDiffPreview: ({ before, after }: { before: string; after: string }) => (
    <div>
      {before} → {after}
    </div>
  ),
}))

const client = new QueryClient()
const close = vi.fn()
const apply = vi.fn()
const show = () =>
  render(
    <QueryClientProvider client={client}>
      <AiRewriteDialog target={{ markdown: 'original', apply }} close={close} />
    </QueryClientProvider>,
  )
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  if (!HTMLElement.prototype.scrollIntoView)
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    })
  useAppSettingStore.setState({
    settingData: {
      extensions_ollama_models: 'local-writer',
      extensions_chatgpt_apibase: 'https://example.com/v1',
      extensions_chatgpt_models: 'remote-writer',
    },
  })
  useAIModelPreference.setState({ selectedModelKey: 'ollama:local-writer' })
  mocks.stream.mockResolvedValue({
    fullStream: [
      { type: 'text-delta', text: 'edited' },
      { type: 'finish', finishReason: 'stop' },
    ],
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  client.clear()
})

it('previews changes outside the chat panel and only applies them on explicit confirmation', async () => {
  show()
  expect(mocks.stream).not.toHaveBeenCalled()
  click('ai.generate')
  expect(await screen.findByText('original → edited')).toBeDefined()
  expect(apply).not.toHaveBeenCalled()
  apply.mockResolvedValueOnce(true)
  click('ai.replace_selection')
  await waitFor(() => expect(close).toHaveBeenCalledOnce())
  expect(apply).toHaveBeenCalledExactlyOnceWith('replace', 'edited')
})

it('keeps the original model on cancel and uses the chosen service on confirmation', async () => {
  show()
  mocks.confirm.mockResolvedValueOnce('cancel').mockResolvedValueOnce('switch')
  for (const count of [1, 2]) {
    fireEvent.click(screen.getByText('local-writer'))
    fireEvent.click(await screen.findByText('remote-writer'))
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(count))
    if (count === 1)
      expect(useAIModelPreference.getState().selectedModelKey).toBe('ollama:local-writer')
  }
  await waitFor(() =>
    expect(useAIModelPreference.getState().selectedModelKey).toBe('openai:remote-writer'),
  )
  click('ai.generate')
  await screen.findByText('original → edited')
  expect(mocks.stream).toHaveBeenCalledWith(
    expect.objectContaining({ modelKey: 'openai:remote-writer' }),
  )
})

it('blocks writes after the editor rejects a stale selection', async () => {
  show()
  click('ai.generate')
  await screen.findByText('original → edited')
  apply.mockResolvedValueOnce(false)
  click('ai.insert_below')
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'ai.edit_conflict')
  expect(close).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'ai.replace_selection' })).toHaveProperty(
    'disabled',
    true,
  )
})
