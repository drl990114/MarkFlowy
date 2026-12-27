import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import useAppSettingStore from '@/stores/useAppSettingStore'
import { CopilotSetting } from '.'

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), invoke: vi.fn(), write: vi.fn() }))
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: mocks.fetch }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }))
vi.mock('@/services/windows', () => ({ currentWebview: { setZoom: vi.fn() } }))
vi.mock('@/services/app-setting', () => ({ default: {}, writeSettingPatch: mocks.write }))
vi.mock('@/i18n', () => {
  const t = (key: string) => key
  return { useTranslation: () => ({ t }), i18n: { t }, locales: { en: 'English' } }
})

const client = new QueryClient()
function show(settings: Record<string, unknown>) {
  useAppSettingStore.setState({ settingData: settings })
  render(
    <QueryClientProvider client={client}>
      <CopilotSetting />
    </QueryClientProvider>,
  )
}

afterEach(() => {
  cleanup()
  client.clear()
  vi.resetAllMocks()
})

describe('Copilot providers', () => {
  it('combines persisted and discovered Ollama models without caching decrypted headers', async () => {
    mocks.invoke.mockResolvedValue({
      headers: { Authorization: 'Bearer session-secret' },
      apiKey: '',
    })
    mocks.fetch.mockImplementation(
      async (url: string) =>
        new Response(
          JSON.stringify(
            url.endsWith('/tags')
              ? { models: [{ name: 'manual' }, { name: 'new:tag' }] }
              : { capabilities: ['completion'] },
          ),
        ),
    )
    show({
      copilot_provider: 'Ollama',
      extensions_ollama_models: 'manual',
      ai_credentials: {
        ollama: { revision: 'current', hasKey: false, headerNames: ['Authorization'] },
      },
    })
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(3))
    expect(mocks.invoke).toHaveBeenCalledOnce()
    expect(mocks.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer session-secret')
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'settings.copilot.model.label' }), {
      key: 'Enter',
    })
    expect(await screen.findByRole('option', { name: 'new:tag' })).toBeDefined()
    expect(screen.getAllByRole('option', { name: 'manual' })).toHaveLength(1)
    expect(JSON.stringify(client.getQueriesData({}))).not.toContain('session-secret')
  })

  it('clears the previous provider model in the same write and never discovers cloud models implicitly', async () => {
    show({ copilot_provider: 'ChatGPT', copilot_model: 'old', extensions_chatgpt_models: 'old' })
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'settings.copilot.provider.label' }), {
      key: 'Enter',
    })
    fireEvent.click(await screen.findByRole('option', { name: 'DeepSeek' }))
    expect(mocks.write).toHaveBeenCalledExactlyOnceWith({
      copilot_provider: 'DeepSeek',
      copilot_model: '',
    })
    expect(mocks.invoke).not.toHaveBeenCalled()
    expect(mocks.fetch).not.toHaveBeenCalled()
  })
})

it('lists only the models saved for the selected compatible connection', async () => {
  show({
    copilot_provider: 'openai@local',
    extensions_chatgpt_models: 'default-only',
    ai_connections: {
      'openai@local': {
        name: 'Studio',
        models: 'local:writer',
        apiBase: 'http://localhost:1234/v1',
        apiStyle: 'chat',
      },
    },
  })
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'settings.copilot.model.label' }), {
    key: 'Enter',
  })
  expect(await screen.findByRole('option', { name: 'local:writer' })).toBeDefined()
  expect(screen.queryByRole('option', { name: 'default-only' })).toBeNull()
  expect(mocks.fetch).not.toHaveBeenCalled()
})
