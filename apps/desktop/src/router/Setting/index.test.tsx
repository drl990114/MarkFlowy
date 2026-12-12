import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useEffect } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as zens from 'zens'
import { AppNotifications } from '@/components/AppNotifications'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Popover } from '@/components/ui/popover'
import { Select } from '@/components/ui/select'
import type { OpenSettingTarget } from '@/extensions/ai/aiProvidersService'
import { installUpdate } from '@/helper/updater'
import { dialog as dialogService } from '@/services/dialog'
import useLayoutStore from '@/stores/useLayoutStore'
import useUpdaterStore from '@/stores/useUpdaterStore'
import { invoke } from '@tauri-apps/api/core'
import type { Update } from '@tauri-apps/plugin-updater'
import Setting from '.'
import FileExcludePatterns from './component/SettingItems/FileExcludePatterns'
import { SettingRouteController, type SettingRouteState } from './component/SettingRouteController'
import { WorkspaceRouteSurface } from './component/WorkspaceRouteSurface'

const state = vi.hoisted(() => ({
  handler: undefined as ((target?: OpenSettingTarget) => void) | undefined,
  checkUpdate: vi.fn().mockResolvedValue(null),
  writeSettingData: vi.fn(),
  mounted: vi.fn(),
  cleanedUp: vi.fn(),
  leaveSnippets: vi.fn().mockResolvedValue(true),
}))

vi.mock('@/commands', () => ({
  commandRegistry: {
    registerCommand: ({ handler }: { handler: typeof state.handler }) => {
      state.handler = handler
      return { dispose: vi.fn() }
    },
  },
}))
vi.mock('@/i18n', () => ({
  useTranslation: () => ({
    t: (key: string) =>
      ({ 'settings.delete_item': 'Delete item', 'settings.edit_item': 'Edit item' })[key] ?? key,
  }),
}))
vi.mock('@/helper/updater', () => ({
  fetchUpdate: state.checkUpdate,
  installUpdate: vi.fn(),
}))
vi.mock('@/services/dialog', () => ({ dialog: { confirm: vi.fn() } }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@/services/app-setting', () => ({
  appSettingStoreSetup: vi.fn(),
  default: { writeSettingData: state.writeSettingData },
}))
vi.mock('@/stores/useAppInfoStore', () => ({
  default: () => ({ appInfo: { name: 'MarkFlowy', version: '1.0.0' } }),
}))
vi.mock('@/stores/useAppSettingStore', async () => {
  const { create } = await import('zustand')
  return { default: create(() => ({ settingData: { file_exclude_patterns: '**/node_modules/**' } })) }
})
vi.mock('zens', async (importOriginal) => {
  const original = await importOriginal<typeof zens>()
  return { ...original, toast: { ...original.toast, success: vi.fn(), error: vi.fn() } }
})
vi.mock('./CopilotSetting', () => ({ CopilotSetting: () => null }))
vi.mock('./ExportSetting', () => ({ ExportSetting: () => null }))
vi.mock('./ImageSetting', () => ({ ImageSetting: () => null }))
vi.mock('./KeyboardTable', () => ({ KeyboardTable: () => null }))
vi.mock('./Support', () => ({ Support: () => null }))
vi.mock('./ThemeSetting', () => ({
  ThemeSetting: ({ onBrowse }: { onBrowse: (mode?: 'light' | 'dark') => void }) => (
    <>
      <div data-setting-key='dark_theme'>
        <Button onClick={() => onBrowse('dark')}>Change dark theme</Button>
      </div>
      <div data-setting-key='theme_library'>
        <Button onClick={() => onBrowse()}>Browse themes</Button>
      </div>
    </>
  ),
}))
vi.mock('./ThemeStore', () => ({
  ThemeStore: ({
    mode,
    onBack,
    onSelected,
  }: {
    mode?: string
    onBack?: () => void
    onSelected?: () => void
  }) => (
    <>
      <h2 id='setting-group-themestore-themelibrary' tabIndex={-1}>
        Theme library {mode}
      </h2>
      {onBack && <Button onClick={onBack}>Back to appearance</Button>}
      <Button onClick={onSelected}>Select theme</Button>
    </>
  ),
}))
vi.mock('./ThemeStore/ThemeCustomization', () => ({
  ThemeCustomization: () => (
    <label>
      Typography & CSS
      <textarea aria-label='CSS draft' />
    </label>
  ),
}))
vi.mock('./SnippetSetting', () => ({
  SnippetSetting: ({
    initialKind,
    registerLeaveGuard,
  }: {
    initialKind?: string
    registerLeaveGuard: (guard: () => Promise<boolean>) => () => void
  }) => {
    useEffect(() => registerLeaveGuard(state.leaveSnippets), [registerLeaveGuard])
    return <output aria-label='Snippet category'>{initialKind ?? 'math'}</output>
  },
}))
vi.mock('./settingMap', () => ({
  getSettingMap: () => ({
    general: { i18nKey: 'General', desc: { i18nKey: 'General settings' }, misc: {} },
    display: { i18nKey: 'Appearance', desc: { i18nKey: 'Appearance settings' }, Theme: {} },
    themeStore: { i18nKey: 'Theme Store', desc: { i18nKey: 'Browse and install themes' } },
    editor: { i18nKey: 'Editor', desc: { i18nKey: 'Editor settings' }, behavior: {} },
    ai: { i18nKey: 'AI', desc: { i18nKey: 'AI settings' }, model: {} },
    snippets: { i18nKey: 'Snippets', desc: { i18nKey: 'Snippet library' } },
  }),
}))
vi.mock('./component/SettingGroup', () => ({
  default: ({ categoryKey, activeChildId }: { categoryKey: string; activeChildId?: string }) =>
    categoryKey === 'general' ? (
      <SettingControls />
    ) : (
      <output aria-label='Selected provider'>{activeChildId}</output>
    ),
}))

function SettingControls() {
  return (
    <>
      <Dialog.Root>
        <Dialog.Trigger asChild>
          <Button>Open nested dialog</Button>
        </Dialog.Trigger>
        <Dialog.Content aria-describedby={undefined}>
          <Dialog.Title>Nested dialog</Dialog.Title>
          <Button>Nested action</Button>
        </Dialog.Content>
      </Dialog.Root>
      <Popover.Root>
        <Popover.Trigger asChild>
          <Button>Open popover</Button>
        </Popover.Trigger>
        <Popover.Content>
          <Button>Popover action</Button>
        </Popover.Content>
      </Popover.Root>
      <Select.Root defaultValue='light'>
        <Select.Trigger aria-label='Theme'>
          <Select.Value />
        </Select.Trigger>
        <Select.Content>
          <Select.Item value='light'>Light</Select.Item>
          <Select.Item value='dark'>Dark</Select.Item>
        </Select.Content>
      </Select.Root>
      <FileExcludePatterns
        item={{
          key: 'file_exclude_patterns',
          type: 'file-exclude-patterns',
          title: { i18nKey: 'Ignored paths' },
          placeholder: 'Ignore pattern',
        }}
      />
    </>
  )
}

function EditorProbe() {
  useEffect(() => {
    state.mounted()
    return () => state.cleanedUp()
  }, [])

  return (
    <div data-editor-active='true'>
      <textarea aria-label='Draft' defaultValue='Unsaved draft' />
      <Button onClick={() => state.handler?.()}>Open settings</Button>
    </div>
  )
}

function AppProbe() {
  const location = useLocation()
  const routeState = location.state as SettingRouteState | null
  return (
    <AppNotifications>
      <SettingRouteController />
      <WorkspaceRouteSurface inactive={location.pathname === '/settings'}>
        <EditorProbe />
      </WorkspaceRouteSurface>
      <Routes>
        <Route path='/' element={null} />
        <Route
          path='/settings'
          element={<Setting navigationRequest={routeState?.navigationRequest} />}
        />
      </Routes>
    </AppNotifications>
  )
}

let narrowViewport = false

beforeEach(() => {
  vi.clearAllMocks()
  useUpdaterStore.setState({ update: null, isInstalling: false, installedVersion: null })
  state.leaveSnippets.mockResolvedValue(true)
  narrowViewport = false
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    matches: narrowViewport,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: () => true,
  }))
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function openSettings() {
  fireEvent.click(screen.getByRole('button', { name: 'Open settings' }))
  return screen.findByRole('dialog', { name: 'settings.label' })
}

function pressEscape(target: Element = document.activeElement ?? document.body) {
  const event = createEvent.keyDown(target, { key: 'Escape', bubbles: true, cancelable: true })
  fireEvent(target, event)
  return event
}

describe('Settings dialog integration', () => {
  it('opens the separate Theme Store from appearance and restores focus and drafts on return', async () => {
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const settings = await openSettings()
    const themeStore = within(settings).getByRole('button', { name: 'Theme Store' })
    const appearance = within(settings).getByRole('button', { name: 'Appearance' })
    fireEvent.click(appearance)
    expect(screen.getByText('Typography & CSS')).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: 'CSS draft' }), {
      target: { value: 'body { font-size: 18px; }' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Change dark theme' }))
    expect(screen.getByRole('heading', { name: 'Theme library dark' })).toBeTruthy()
    expect(themeStore.getAttribute('aria-current')).toBe('page')
    expect(appearance.getAttribute('aria-current')).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: 'Theme Store' })).toBeTruthy()
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { name: 'Theme library dark' }),
      ),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Select theme' }))
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Change dark theme' }),
      ),
    )
    expect((screen.getByRole('textbox', { name: 'CSS draft' }) as HTMLTextAreaElement).value).toBe(
      'body { font-size: 18px; }',
    )
    expect(appearance.getAttribute('aria-current')).toBe('page')
    fireEvent.click(screen.getByRole('button', { name: 'Browse themes' }))
    expect(screen.getByRole('heading', { name: 'Theme library' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back to appearance' }))
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Browse themes' })),
    )
  })

  it('opens all themes directly from the sidebar and clears a previous appearance filter', async () => {
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const settings = await openSettings()
    const themeStore = within(settings).getByRole('button', { name: 'Theme Store' })
    fireEvent.click(themeStore)
    expect(screen.getByRole('heading', { name: 'Theme library' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Back to appearance' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Select theme' }))
    expect(themeStore.getAttribute('aria-current')).toBe('page')

    fireEvent.click(within(settings).getByRole('button', { name: 'Appearance' }))
    fireEvent.click(screen.getByRole('button', { name: 'Change dark theme' }))
    expect(screen.getByRole('heading', { name: 'Theme library dark' })).toBeTruthy()
    fireEvent.click(themeStore)
    expect(screen.getByRole('heading', { name: 'Theme library' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Back to appearance' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Select theme' }))
    expect(themeStore.getAttribute('aria-current')).toBe('page')
  })

  it('returns from the theme library when search reveals an appearance setting', async () => {
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const settings = await openSettings()
    fireEvent.click(within(settings).getByRole('button', { name: 'Appearance' }))
    fireEvent.click(screen.getByRole('button', { name: 'Browse themes' }))
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'settings.display.theme.dark_theme.label' },
    })
    const result = await screen.findByRole('button', {
      name: /settings.display.theme.dark_theme.label/,
    })
    fireEvent.click(result)
    expect(screen.queryByRole('heading', { name: 'Theme library' })).toBeNull()
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Change dark theme' }),
      ),
    )
  })

  it('shares update availability and installation state with the title bar', async () => {
    const update = { version: '1.2.3' } as Update
    useUpdaterStore.setState({ update })
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const settings = await openSettings()
    const button = within(settings).getByRole('button', { name: 'about.install' })
    fireEvent.click(button)
    expect(installUpdate).toHaveBeenCalledExactlyOnceWith(update)
    expect(useUpdaterStore.getState().update).toBe(update)

    act(() => useUpdaterStore.setState({ isInstalling: true }))
    expect(button.hasAttribute('disabled')).toBe(true)
    act(() => useUpdaterStore.setState({ isInstalling: false }))
    expect(button.hasAttribute('disabled')).toBe(false)

    act(() => useUpdaterStore.setState({ update: null, installedVersion: '1.2.3' }))
    expect(within(settings).queryByRole('button', { name: 'about.install' })).toBeNull()
  })

  it('keeps an existing update notification actionable while settings are open', async () => {
    const user = userEvent.setup()
    const install = vi.fn()
    render(
      <StrictMode>
        <MemoryRouter>
          <AppProbe />
        </MemoryRouter>
      </StrictMode>,
    )
    act(() => {
      zens.toast.info('New version', {
        id: 'settings-update-notice',
        duration: Infinity,
        action: <Button onClick={install}>Download and install</Button>,
      })
    })
    const action = await screen.findByRole('button', { name: 'Download and install' })
    const settings = await openSettings()

    await user.click(action)
    expect(install).toHaveBeenCalledOnce()
    expect(screen.getByRole('dialog', { name: 'settings.label' })).toBe(settings)
    expect(within(settings).getByRole('button', { name: 'Download and install' })).toBe(action)
    expect(document.activeElement).toBe(action)
    await user.keyboard('{Enter}')
    expect(install).toHaveBeenCalledTimes(2)

    await user.click(within(settings).getByRole('button', { name: 'Open nested dialog' }))
    const nested = await screen.findByRole('dialog', { name: 'Nested dialog' })
    await expect(user.click(action)).rejects.toThrow('pointer-events: none')
    pressEscape(nested)
    await waitFor(() => expect(nested.isConnected).toBe(false))

    await user.click(within(settings).getByRole('button', { name: 'common.close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: 'Download and install' })).toBe(action)
  })

  it('guards closing, switching settings and targeted snippet navigation', async () => {
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const settings = await openSettings()
    fireEvent.click(within(settings).getByRole('button', { name: 'Snippets' }))
    await screen.findByLabelText('Snippet category')
    state.leaveSnippets.mockResolvedValue(false)
    fireEvent.click(within(settings).getByRole('button', { name: 'Editor' }))
    await waitFor(() => expect(state.leaveSnippets).toHaveBeenCalledTimes(1))
    expect(screen.getByLabelText('Snippet category').textContent).toBe('math')
    fireEvent.click(within(settings).getByRole('button', { name: 'common.close' }))
    await waitFor(() => expect(state.leaveSnippets).toHaveBeenCalledTimes(2))
    expect(screen.getByRole('dialog')).toBe(settings)
    await act(async () => state.handler?.({ category: 'snippets', snippetKind: 'code' }))
    expect(screen.getByLabelText('Snippet category').textContent).toBe('math')
    state.leaveSnippets.mockResolvedValue(true)
    await act(async () => state.handler?.({ category: 'snippets', snippetKind: 'mermaid' }))
    expect(screen.getByLabelText('Snippet category').textContent).toBe('mermaid')
    pressEscape(settings)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
  it('resets startup preferences after resetting app configuration without moving the current panels', async () => {
    useLayoutStore.setState({ leftStartup: 'search', rightStartup: 'ai' })
    const leftBar = useLayoutStore.getState().leftBar
    const rightBar = useLayoutStore.getState().rightBar
    vi.mocked(dialogService.confirm).mockResolvedValue('confirm')
    vi.mocked(invoke).mockResolvedValue(undefined)
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const settings = await openSettings()
    fireEvent.click(within(settings).getByRole('button', { name: 'settings.resetAppConf.label' }))
    await waitFor(() =>
      expect(useLayoutStore.getState()).toMatchObject({
        leftStartup: 'restore',
        rightStartup: 'restore',
        leftBar,
        rightBar,
      }),
    )
    expect(invoke).toHaveBeenCalledWith('reset_app_conf')
  })

  it('keeps the workspace and unsaved draft alive, then restores editor focus on close', async () => {
    const { container } = render(
      <StrictMode>
        <MemoryRouter>
          <AppProbe />
        </MemoryRouter>
      </StrictMode>,
    )
    const draft = screen.getByRole('textbox', { name: 'Draft' }) as HTMLTextAreaElement
    fireEvent.change(draft, { target: { value: 'Keep this unsaved edit' } })
    act(() => {
      draft.focus()
      draft.setSelectionRange(5, 14, 'backward')
    })
    const mountsBefore = state.mounted.mock.calls.length
    const cleanupsBefore = state.cleanedUp.mock.calls.length
    const dialog = await openSettings()

    expect(container.contains(dialog)).toBe(false)
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(document.activeElement).toBe(screen.getByRole('searchbox'))
    expect(state.mounted).toHaveBeenCalledTimes(mountsBefore)
    expect(state.cleanedUp).toHaveBeenCalledTimes(cleanupsBefore)
    expect(container.querySelector('[data-mf-workspace-surface]')?.hasAttribute('inert')).toBe(true)

    fireEvent.click(within(dialog).getByRole('button', { name: 'common.close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(draft))
    expect(draft.value).toBe('Keep this unsaved edit')
    expect([draft.selectionStart, draft.selectionEnd, draft.selectionDirection]).toEqual([
      5,
      14,
      'backward',
    ])
    expect(state.cleanedUp).toHaveBeenCalledTimes(cleanupsBefore)
    expect(container.querySelector('[data-mf-workspace-surface]')?.hasAttribute('inert')).toBe(
      false,
    )
  })

  it('uses CSS capitalization for category labels', async () => {
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const dialog = await openSettings()
    const category = within(dialog).getByRole('button', { name: 'General' })

    expect(category.querySelector('span')?.classList.contains('capitalize')).toBe(true)
  })

  it('consumes Escape when closing settings and restores editor focus', async () => {
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const draft = screen.getByRole('textbox', { name: 'Draft' })
    await openSettings()

    expect(pressEscape(screen.getByRole('searchbox')).defaultPrevented).toBe(true)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(draft))
    expect(pressEscape(draft).defaultPrevented).toBe(false)
  })

  it('closes a nested dialog before settings and restores focus to its trigger', async () => {
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const settings = await openSettings()
    const trigger = screen.getByRole('button', { name: 'Open nested dialog' })
    act(() => trigger.focus())
    fireEvent.click(trigger)
    const nested = await screen.findByRole('dialog', { name: 'Nested dialog' })

    expect(pressEscape(nested).defaultPrevented).toBe(true)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nested dialog' })).toBeNull())
    expect(screen.getByRole('dialog', { name: 'settings.label' })).toBe(settings)
    await waitFor(() => expect(document.activeElement).toBe(trigger))

    expect(pressEscape().defaultPrevented).toBe(true)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('lets a popover consume Escape without closing settings', async () => {
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const settings = await openSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Open popover' }))
    const action = await screen.findByRole('button', { name: 'Popover action' })
    expect(pressEscape(action).defaultPrevented).toBe(true)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Popover action' })).toBeNull())
    expect(screen.getByRole('dialog', { name: 'settings.label' })).toBe(settings)
  })

  it('lets a Select consume Escape before closing settings', async () => {
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const settings = await openSettings()
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Theme' }), { key: 'Enter' })
    const options = await screen.findByRole('listbox')
    expect(pressEscape(options).defaultPrevented).toBe(true)
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
    expect(screen.getByRole('dialog', { name: 'settings.label' })).toBe(settings)
  })

  it.each(['edit', 'add'])('cancels an inline %s before closing settings', async (mode) => {
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const settings = await openSettings()
    fireEvent.click(
      screen.getByRole('button', { name: mode === 'edit' ? 'Edit item' : 'common.addPattern' }),
    )
    const input = screen.getByPlaceholderText('Ignore pattern')
    fireEvent.change(input, { target: { value: 'Do not save this pattern' } })
    pressEscape(input)

    expect(screen.queryByPlaceholderText('Ignore pattern')).toBeNull()
    expect(screen.getByText('**/node_modules/**')).not.toBeNull()
    expect(state.writeSettingData).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'settings.label' })).toBe(settings)

    pressEscape(settings)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it.each([false, true])(
    'closes with one Escape after selecting a category (narrow: %s)',
    async (narrow) => {
      narrowViewport = narrow
      render(
        <MemoryRouter>
          <AppProbe />
        </MemoryRouter>,
      )
      const draft = screen.getByRole('textbox', { name: 'Draft' })
      const settings = await openSettings()
      const category = screen.getByRole('button', { name: 'Editor' })
      act(() => category.focus())
      fireEvent.click(category)

      expect(within(settings).getByRole('heading', { name: 'Editor' })).not.toBeNull()
      expect(Boolean(within(settings).queryByRole('navigation'))).toBe(!narrow)
      const back = within(settings).queryByRole('button', { name: 'settings.back_to_settings' })
      expect(Boolean(back)).toBe(narrow)

      pressEscape(back ?? category)
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      await waitFor(() => expect(document.activeElement).toBe(draft))
    },
  )

  it('preserves the settings query and restores result focus when returning in a narrow window', async () => {
    narrowViewport = true
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const settings = await openSettings()
    expect(within(settings).queryByRole('main')).toBeNull()
    const query = 'settings.display.theme.dark_theme.label'
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: query } })
    const result = await screen.findByRole('button', { name: /settings.display.theme.dark_theme.label/ })
    fireEvent.click(result)
    await waitFor(() => expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Change dark theme' }),
    ))
    expect(within(settings).queryByRole('navigation')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'settings.back_to_settings' }))
    await waitFor(() => expect(document.activeElement).toBe(result))
    expect(screen.getByDisplayValue(query)).toBeTruthy()
  })

  it('honors snippet leave guards on back and shows a targeted detail directly in a narrow window', async () => {
    narrowViewport = true
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const settings = await openSettings()
    const snippets = within(settings).getByRole('button', { name: 'Snippets' })
    fireEvent.click(snippets)
    const back = screen.getByRole('button', { name: 'settings.back_to_settings' })
    state.leaveSnippets.mockResolvedValueOnce(false)
    await act(async () => { back.click() })
    expect(screen.getByLabelText('Snippet category')).toBeTruthy()
    expect(state.leaveSnippets).toHaveBeenCalledOnce()
    await act(async () => { back.click() })
    await waitFor(() => expect(document.activeElement).toBe(snippets))
    await act(async () => state.handler?.({ category: 'snippets', snippetKind: 'code' }))
    expect(screen.getByLabelText('Snippet category').textContent).toBe('code')
    expect(within(settings).queryByRole('navigation')).toBeNull()
  })

  it('updates targeted navigation without remounting the dialog or repeating the update check', async () => {
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const settings = await openSettings()
    const checksBefore = state.checkUpdate.mock.calls.length
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Editor' } })

    act(() => state.handler?.({ category: 'ai', providerId: 'google' }))
    await waitFor(() =>
      expect(screen.getByLabelText('Selected provider').textContent).toBe('google'),
    )
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('')
    act(() => state.handler?.({ category: 'ai', providerId: 'ollama' }))
    await waitFor(() =>
      expect(screen.getByLabelText('Selected provider').textContent).toBe('ollama'),
    )

    expect(screen.getByRole('dialog', { name: 'settings.label' })).toBe(settings)
    expect(state.checkUpdate).toHaveBeenCalledTimes(checksBefore)
  })

  it('keeps focus inside the modal and ignores composing or repeated Escape', async () => {
    render(
      <MemoryRouter>
        <AppProbe />
      </MemoryRouter>,
    )
    const settings = await openSettings()
    const close = screen.getByRole('button', { name: 'common.close' })
    act(() => close.focus())
    fireEvent.keyDown(close, { key: 'Tab' })
    expect(document.activeElement).toBe(screen.getByRole('searchbox'))
    fireEvent.keyDown(settings, { key: 'Escape', isComposing: true })
    fireEvent.keyDown(settings, { key: 'Escape', repeat: true })
    expect(screen.getByRole('dialog', { name: 'settings.label' })).toBe(settings)

    pressEscape(settings)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
