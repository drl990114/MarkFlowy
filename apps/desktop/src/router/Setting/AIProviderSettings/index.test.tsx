import type * as TauriCore from '@tauri-apps/api/core'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import useAppSettingStore from '@/stores/useAppSettingStore'
import { getSettingMap } from '../settingMap'
import type { SettingLeaveGuard } from '../types'
import { AIProviderSettings } from '.'

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  emit: vi.fn(),
  fetch: vi.fn(),
  confirm: vi.fn(),
}))
vi.mock('@tauri-apps/api/core', async (original) => ({
  ...(await original<typeof TauriCore>()),
  invoke: mocks.invoke,
}))
vi.mock('@tauri-apps/api/event', () => ({ emit: mocks.emit }))
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: mocks.fetch }))
vi.mock('@/services/dialog', () => ({ dialog: { confirm: mocks.confirm } }))
vi.mock('@/services/windows', () => ({ currentWebview: { setZoom: vi.fn() } }))
vi.mock('@/startup/sentry', () => ({ syncErrorReportingPreference: vi.fn() }))
vi.mock('@/i18n', () => {
  const t = (key: string) => key
  return { useTranslation: () => ({ t }), i18n: { t }, locales: { en: 'English' } }
})

const prefix = 'settings.ai.provider.'
const group = getSettingMap().ai.model.children[0]
const saved = {
  extensions_chatgpt_models: 'kept',
  extensions_chatgpt_api_style: 'responses',
  ai_credentials: { openai: { revision: 'one', hasKey: true, headerNames: ['X-Test'] } },
}
let guard: SettingLeaveGuard
function mount(settings: Record<string, unknown> = {}) {
  useAppSettingStore.setState({ settingData: settings })
  return render(
    <AIProviderSettings
      group={group}
      registerLeaveGuard={(fn) => {
        guard = fn
        return () => {}
      }}
    />,
  )
}
const keyInput = () => screen.getByLabelText<HTMLInputElement>('settings.ai.ChatGPT.api_key.label')
const click = (key: string) => fireEvent.click(screen.getByText(prefix + key))
const models = (...ids: string[]) =>
  new Response(JSON.stringify({ data: ids.map((id) => ({ id })) }))

beforeEach(() => {
  mocks.emit.mockResolvedValue(undefined)
  mocks.invoke.mockResolvedValue({ apiKey: 'saved-key', headers: { 'X-Test': 'saved-token' } })
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('provider settings', () => {
  it('keeps credentials hidden, fetches only on demand and lets users search and append models', async () => {
    mount(saved)
    expect(keyInput().type).toBe('password')
    expect(keyInput().value).toBe('')
    expect(screen.getByLabelText<HTMLInputElement>('common.value 1').type).toBe('password')
    expect(mocks.invoke).not.toHaveBeenCalled()
    expect(mocks.fetch).not.toHaveBeenCalled()
    mocks.fetch.mockResolvedValueOnce(models('kept', 'alpha', 'beta'))
    click('fetch')
    await screen.findByText(prefix + 'found')
    expect(mocks.invoke).toHaveBeenCalledWith('resolve_ai_credentials', {
      provider: 'openai',
      apiBase: '',
      revision: 'one',
    })
    const init = mocks.fetch.mock.calls[0][1]
    expect(init.headers.get('X-Test')).toBe('saved-token')
    expect(init.maxRedirections).toBe(0)
    expect(document.body.textContent).not.toContain('saved-token')
    const input = screen.getByRole('combobox', { name: 'settings.ai.ChatGPT.models.label' })
    expect(document.activeElement).toBe(input)
    fireEvent.change(input, { target: { value: 'bet' } })
    expect(screen.queryByText('alpha')).toBeNull()
    fireEvent.click(await screen.findByText('beta'))
    expect(screen.getByText('kept')).toBeDefined()
    expect(useAppSettingStore.getState().settingData).toEqual(saved)
    mocks.invoke.mockResolvedValueOnce({ ...saved, extensions_chatgpt_models: 'kept,beta' })
    click('save')
    await waitFor(() => expect(mocks.emit).toHaveBeenCalledWith('app_conf_change'))
    expect(mocks.invoke).toHaveBeenLastCalledWith('save_ai_provider', {
      data: expect.objectContaining({
        models: 'kept,beta',
        apiKey: null,
        headers: { 'X-Test': null },
        expectedRevision: 'one',
        expectedApiStyle: 'responses',
      }),
    })
  })

  it('fetches with a draft and never publishes raw credentials on failed save', async () => {
    mount()
    fireEvent.change(keyInput(), { target: { value: 'draft-secret' } })
    mocks.fetch.mockResolvedValueOnce(models())
    click('fetch')
    await screen.findByText(prefix + 'empty')
    expect(mocks.fetch.mock.calls[0][1].headers.get('authorization')).toBe('Bearer draft-secret')
    expect(mocks.invoke).not.toHaveBeenCalled()
    mocks.invoke.mockRejectedValueOnce('credentials')
    click('save')
    expect(await screen.findByText(prefix + 'credentials')).toBeDefined()
    expect(useAppSettingStore.getState().settingData).toEqual({})
    expect(keyInput().value).toBe('draft-secret')
    expect(mocks.emit).not.toHaveBeenCalled()
  })

  it('aborts stale discovery after a preset change and sends no older key or header to localhost', async () => {
    mount(saved)
    let release!: (response: Response) => void
    mocks.fetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve
        }),
    )
    click('fetch')
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledOnce())
    fireEvent.keyDown(screen.getByText(prefix + 'presets'), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'LM Studio' }))
    expect(mocks.fetch.mock.calls[0][1].signal.aborted).toBe(true)
    await act(async () => release(models('stale-model')))
    expect(screen.queryByText(prefix + 'found')).toBeNull()
    expect(screen.getByText(prefix + 'changed')).toBeDefined()
    mocks.fetch.mockResolvedValueOnce(models())
    click('fetch')
    await screen.findByText(prefix + 'empty')
    const [url, init] = mocks.fetch.mock.calls[1]
    expect(url).toBe('http://localhost:1234/v1/models')
    expect([...init.headers.keys()]).toEqual([])
    expect(mocks.invoke).toHaveBeenCalledOnce()
    mocks.invoke.mockResolvedValueOnce({
      extensions_chatgpt_apibase: 'http://localhost:1234/v1',
      extensions_chatgpt_api_style: 'chat',
    })
    click('save')
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenLastCalledWith('save_ai_provider', {
        data: expect.objectContaining({
          apiStyle: 'chat',
          apiKey: '',
          headers: {},
        }),
      }),
    )
  })

  it('supports manual comma-separated entry after an error and allows leaving only after confirmation', async () => {
    mount()
    click('fetch')
    expect(await screen.findByText(prefix + 'auth')).toBeDefined()
    const input = screen.getByRole('combobox', { name: 'settings.ai.ChatGPT.models.label' })
    fireEvent.change(input, { target: { value: 'custom:tag,other,other' } })
    fireEvent.click(await screen.findByText(/custom:tag,other,other/))
    expect(screen.getByText('custom:tag')).toBeDefined()
    expect(screen.getAllByText('other')).toHaveLength(1)
    mocks.confirm.mockResolvedValueOnce('cancel').mockResolvedValueOnce('discard')
    await act(async () => {
      expect(await guard()).toBe(false)
    })
    await act(async () => {
      expect(await guard()).toBe(true)
    })
    expect(screen.queryByText('custom:tag')).toBeNull()
    expect(mocks.invoke).not.toHaveBeenCalled()
  })

  it('allows removing the stored key and credentials with a deliberate save', async () => {
    mount(saved)
    fireEvent.click(screen.getByText('common.delete'))
    fireEvent.click(screen.getByLabelText('settings.delete_item X-Test'))
    expect(mocks.invoke).not.toHaveBeenCalled()
    mocks.invoke.mockResolvedValueOnce({})
    click('save')
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith('save_ai_provider', {
        data: expect.objectContaining({ apiKey: '', headers: {} }),
      }),
    )
  })

  it('preserves unsaved input but blocks a stale form when another window changes this endpoint', () => {
    mount(saved)
    fireEvent.change(keyInput(), { target: { value: 'draft-only' } })
    act(() => useAppSettingStore.getState().setSettingData({ ...saved, language: 'ru' }))
    expect(keyInput().value).toBe('draft-only')
    act(() =>
      useAppSettingStore
        .getState()
        .setSettingData({ extensions_chatgpt_apibase: 'https://other.example/v1' }),
    )
    expect(screen.getByText(prefix + 'stale')).toBeDefined()
    expect(keyInput().value).toBe('draft-only')
    click('save')
    click('fetch')
    expect(mocks.invoke).not.toHaveBeenCalled()
    expect(mocks.fetch).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('common.cancel'))
    expect(keyInput().value).toBe('')
    expect(screen.queryByText(prefix + 'stale')).toBeNull()
  })

  it('reports pending migration and offers to retry without retyping a legacy secret', async () => {
    mount({ ai_credentials: { openai: { hasKey: true, revision: 'legacy', headerNames: [] } } })
    expect(keyInput().value).toBe('')
    expect(screen.getByText(prefix + 'migration')).toBeDefined()
    mocks.invoke.mockResolvedValueOnce(saved)
    click('save')
    await waitFor(() =>
      expect(mocks.invoke).toHaveBeenCalledWith('save_ai_provider', {
        data: expect.objectContaining({ expectedRevision: 'legacy', apiKey: null }),
      }),
    )
    expect(screen.queryByText(prefix + 'migration')).toBeNull()
    expect(keyInput().placeholder).toBe(prefix + 'encrypted')
  })

  it('keeps long lists searchable beyond the first hundred matches', async () => {
    mount(saved)
    mocks.fetch.mockResolvedValueOnce(
      models(...Array.from({ length: 230 }, (_, index) => 'model-' + index)),
    )
    click('fetch')
    await screen.findByText(/settings.ai.provider.limit/)
    expect(screen.queryByText('model-221')).toBeNull()
    fireEvent.change(screen.getByRole('combobox', { name: 'settings.ai.ChatGPT.models.label' }), {
      target: { value: '221' },
    })
    expect(await screen.findByText('model-221')).toBeDefined()
    expect(mocks.fetch).toHaveBeenCalledOnce()
  })
})

it('tests one selected draft model using an explicit short inference without saving it', async () => {
  mount({
    extensions_chatgpt_models: 'kept',
    extensions_chatgpt_apibase: 'http://localhost:1234/v1',
    extensions_chatgpt_api_style: 'chat',
  })
  expect(mocks.fetch).not.toHaveBeenCalled()
  mocks.fetch.mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        id: 'probe',
        created: 1,
        model: 'kept',
        choices: [
          { index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' },
        ],
      }),
      { headers: { 'content-type': 'application/json' } },
    ),
  )
  fireEvent.click(screen.getByRole('button', { name: 'ai.test_model' }))
  expect(await screen.findByText('ai.test_success')).toBeDefined()
  const [url, init] = mocks.fetch.mock.calls[0]
  expect(url).toBe('http://localhost:1234/v1/chat/completions')
  expect(JSON.parse(init.body)).toMatchObject({
    model: 'kept',
    messages: [{ role: 'user', content: 'Reply with OK.' }],
  })
  expect(mocks.invoke).not.toHaveBeenCalled()
})

it('starts a new compatible connection without copying the default key, headers or models', async () => {
  mount(saved)
  fireEvent.click(screen.getByRole('button', { name: 'ai.new_connection' }))
  expect(screen.queryByText('kept')).toBeNull()
  expect(screen.queryByLabelText('common.value 1')).toBeNull()
  fireEvent.change(screen.getByLabelText('ai.connection_name'), { target: { value: 'Studio' } })
  fireEvent.change(document.getElementById('setting-' + group.ApiBase.key)!, {
    target: { value: 'http://localhost:1234/v1' },
  })
  mocks.invoke.mockResolvedValueOnce(saved)
  click('save')
  await waitFor(() =>
    expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith('save_ai_provider', {
      data: expect.objectContaining({
        provider: 'openai',
        connectionId: expect.stringMatching(/^openai@/),
        connectionName: 'Studio',
        apiStyle: 'chat',
        apiKey: '',
        headers: {},
        models: '',
        expectedBase: '',
      }),
    }),
  )
})
