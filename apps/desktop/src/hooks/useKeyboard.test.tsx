import { createKeyboardEvent } from '../../tests/helpers/keyboard'
import { getDefaultKeybindings } from '@/commands/keybindingCatalog'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { commandRegistry } from '@/commands'
import useLayoutStore from '@/stores/useLayoutStore'
import { registerOutlineCommands } from '@/components/TableOfContent/outlineCommands'
import useGlobalKeyboard, { type KeyboardInfo, useEditorKeybindingStore } from './useKeyboard'

const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
beforeAll(() => {
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true
})
afterAll(() => {
  delete actEnvironment.IS_REACT_ACT_ENVIRONMENT
})

vi.mock('hox', () => ({ createGlobalStore: (hook: () => unknown) => [hook] }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => vi.fn()) }))
vi.mock('@/helper/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('@/components/EditorArea/capricornEditorRegistry', () => ({
  getCapricornEditor: () => undefined,
}))
vi.mock('@/components/EditorArea/editorSearchStore', () => ({ openDocumentSearch: vi.fn() }))
vi.mock('@/i18n', () => ({ t: (key: string) => key }))

describe('application shortcut scope and persistence', () => {
  let root: Root
  let input: HTMLInputElement
  let state: ReturnType<typeof useGlobalKeyboard>
  let stored: KeyboardInfo[]
  let revision: number
  const save = vi.fn()
  const toggle = vi.fn()
  function Host() {
    state = useGlobalKeyboard()
    return null
  }
  beforeEach(async () => {
    vi.clearAllMocks()
    revision = 0
    const initialKeys: Record<string, string[]> = {
      app_save: ['Ctrl', 's'],
      app_toggleEditorType: ['Ctrl', 'm'],
      editor_toggleStrong: ['Ctrl', 'b'],
    }
    stored = getDefaultKeybindings('linux')
      .filter((rule) => initialKeys[rule.command])
      .map((rule) => ({ ...rule, keys: initialKeys[rule.command] }))
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      if (command === 'get_keyboard_infos') return { rules: stored, revision: ++revision }
      if (command === 'update_keybinding') {
        const update = args as { ruleId: string; keys: string[] }
        stored = stored.map((item) =>
          item.id === update.ruleId ? { ...item, keys: update.keys } : item,
        )
        return { rules: stored, revision: ++revision }
      }
    })
    commandRegistry.registerCommand({ id: 'app_save', handler: save })
    commandRegistry.registerCommand({ id: 'app_toggleEditorType', handler: toggle })
    input = document.createElement('input')
    document.body.append(input)
    root = createRoot(document.createElement('div'))
    await act(async () => root.render(<Host />))
  })
  afterEach(() => {
    act(() => root.unmount())
    commandRegistry.unregisterCommand('app_save')
    commandRegistry.unregisterCommand('app_toggleEditorType')
    document.body.replaceChildren()
  })
  function press(key: string, extra: KeyboardEventInit = {}) {
    const event = createKeyboardEvent('keydown', {
      key,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
      ...extra,
    })
    input.dispatchEvent(event)
    return event
  }

  it('handles Ctrl+W without a scan code and respects a real code and rebinding', async () => {
    const close = vi.fn()
    const command = 'app_closeCurrentEditorTab'
    const registration = commandRegistry.registerCommand({ id: command, handler: close })
    try {
      const binding = getDefaultKeybindings('windows').find((rule) => rule.command === command)!
      stored.push(binding)
      await act(async () => state.reload())
      input.setAttribute('data-cap-input', '')
      expect(press('w', { code: '', keyCode: 87 }).defaultPrevented).toBe(true)
      expect(press('w', { code: 'KeyQ' }).defaultPrevented).toBe(false)
      expect(press('w', { code: '', keyCode: 229 }).defaultPrevented).toBe(false)
      expect(press('w', { code: '', isComposing: true }).defaultPrevented).toBe(false)
      expect(close).toHaveBeenCalledOnce()
      await act(async () => state.updateKeyBinding(binding.id, ['Ctrl', '[KeyJ]']))
      expect(press('w', { code: '' }).defaultPrevented).toBe(false)
      expect(press('j', { code: 'Unidentified' }).defaultPrevented).toBe(true)
      expect(close).toHaveBeenCalledTimes(2)
    } finally {
      registration.dispose()
    }
  })

  it('supplies missing bracket codes only to the runtime and leaves IME and AltGraph alone', () => {
    const options = { shiftKey: true, code: '', keyCode: 219 }
    expect(press('{', options).code).toBe('')
    input.setAttribute('data-cap-input', '')
    expect(press('{', options).code).toBe('BracketLeft')
    expect(press('}', { ...options, keyCode: 221 }).code).toBe('BracketRight')
    expect(press('{', { ...options, code: 'KeyQ' }).code).toBe('KeyQ')
    expect(press('{', { ...options, ctrlKey: false }).code).toBe('')
    expect(press('{', { ...options, isComposing: true }).code).toBe('')
    expect(press('{', { ...options, modifierAltGraph: true }).code).toBe('')
  })

  it('dispatches configurable block shortcuts only in the editor and applies rebinding immediately', async () => {
    const insert = vi.fn()
    const command = 'editor_insertCodeBlock'
    const registration = commandRegistry.registerCommand({ id: command, handler: insert })
    try {
      const binding = getDefaultKeybindings('linux').find((rule) => rule.command === command)!
      stored.push(binding)
      await act(async () => state.reload())
      expect(press('c', { altKey: true, code: 'KeyC' }).defaultPrevented).toBe(false)
      input.className = 'cm-editor'
      expect(press('c', { altKey: true, code: 'KeyC' }).defaultPrevented).toBe(true)
      expect(insert).toHaveBeenCalledOnce()
      await act(async () => state.updateKeyBinding(binding.id, ['Ctrl', 'Alt', '[KeyJ]']))
      expect(press('c', { altKey: true, code: 'KeyC' }).defaultPrevented).toBe(false)
      expect(press('j', { altKey: true, code: 'KeyJ' }).defaultPrevented).toBe(true)
      expect(insert).toHaveBeenCalledTimes(2)
    } finally {
      registration.dispose()
    }
  })

  it('dispatches zoom shortcuts from ordinary application inputs', async () => {
    const zoom = vi.fn()
    const registration = commandRegistry.registerCommand({ id: 'app_zoomIn', handler: zoom })
    try {
      stored.push(getDefaultKeybindings('linux').find((rule) => rule.command === 'app_zoomIn')!)
      await act(async () => state.reload())
      expect(press('=', { code: 'Equal' }).defaultPrevented).toBe(true)
      expect(zoom).toHaveBeenCalledOnce()
    } finally {
      registration.dispose()
    }
  })

  it.each(['mac', 'linux'] as const)(
    'dispatches physical zoom keys in the editor and settings on %s, preserving dialog isolation',
    async (platform) => {
      const platformSpy = vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform === 'mac' ? 'MacIntel' : 'Linux')
      const handlers = { app_zoomIn: vi.fn(), app_zoomOut: vi.fn(), app_zoomReset: vi.fn() }
      const registrations = Object.entries(handlers).map(([id, handler]) =>
        commandRegistry.registerCommand({ id, handler }),
      )
      try {
        stored.push(...getDefaultKeybindings(platform).filter((rule) => rule.command in handlers))
        await act(async () => state.reload())
        const modifiers = { ctrlKey: platform !== 'mac', metaKey: platform === 'mac' }
        input.setAttribute('data-cap-input', '')
        expect(press('=', { code: 'Equal', ...modifiers }).defaultPrevented).toBe(true)
        expect(press('-', { code: 'Minus', ...modifiers }).defaultPrevented).toBe(true)
        expect(press('0', { code: 'Digit0', ...modifiers }).defaultPrevented).toBe(true)

        input.removeAttribute('data-cap-input')
        const settings = document.createElement('div')
        settings.setAttribute('role', 'dialog')
        settings.setAttribute('data-mf-settings-surface', '')
        document.body.append(settings)
        settings.append(input)
        expect(press('=', { code: 'Equal', ...modifiers }).defaultPrevented).toBe(true)
        expect(press('-', { code: 'Minus', ...modifiers }).defaultPrevented).toBe(true)
        expect(press('0', { code: 'Digit0', ...modifiers }).defaultPrevented).toBe(true)
        for (const handler of Object.values(handlers)) expect(handler).toHaveBeenCalledTimes(2)
        expect(press('+', { code: 'Equal', shiftKey: true, ...modifiers }).defaultPrevented).toBe(true)
        expect(handlers.app_zoomIn).toHaveBeenCalledTimes(3)
        expect(press('s', { code: 'KeyS' }).defaultPrevented).toBe(false)
        expect(save).not.toHaveBeenCalled()

        // A shortcut recorder is a separate modal, even when rendered in settings.
        const recorder = document.createElement('div')
        recorder.setAttribute('role', 'dialog')
        settings.append(recorder)
        recorder.append(input)
        expect(press('=', { code: 'Equal', ...modifiers }).defaultPrevented).toBe(false)
        expect(handlers.app_zoomIn).toHaveBeenCalledTimes(3)
      } finally {
        registrations.forEach((registration) => registration.dispose())
        platformSpy.mockRestore()
      }
    },
  )

  it('removes the default Plus fallback after rebinding zoom and gives explicit commands priority', async () => {
    const zoom = vi.fn()
    const registration = commandRegistry.registerCommand({ id: 'app_zoomIn', handler: zoom })
    const binding = getDefaultKeybindings('linux').find((rule) => rule.command === 'app_zoomIn')!
    try {
      stored.push(binding)
      await act(async () => state.reload())
      input.className = 'cm-editor'
      expect(press('+', { code: 'Equal', shiftKey: true }).defaultPrevented).toBe(true)
      expect(zoom).toHaveBeenCalledOnce()
      await act(async () => state.updateKeyBinding(binding.id, ['Ctrl', '[KeyJ]']))
      expect(press('+', { code: 'Equal', shiftKey: true }).defaultPrevented).toBe(false)
      expect(press('j', { code: 'KeyJ' }).defaultPrevented).toBe(true)
      expect(zoom).toHaveBeenCalledTimes(2)
      await act(async () => state.updateKeyBinding(binding.id, binding.defaultKeys))
      const saveBinding = stored.find((rule) => rule.command === 'app_save')!
      await act(async () => state.updateKeyBinding(saveBinding.id, ['Ctrl', 'Shift', '+']))
      expect(press('+', { code: 'Equal', shiftKey: true }).defaultPrevented).toBe(true)
      expect(save).toHaveBeenCalledOnce()
      expect(zoom).toHaveBeenCalledTimes(2)
    } finally {
      registration.dispose()
    }
  })

  it('leaves unavailable outline shortcuts unconsumed and uses physical brackets when available', async () => {
    const initialLayout = useLayoutStore.getState()
    const collapseAll = vi.fn()
    let current = false
    const dispose = registerOutlineCommands({ isCurrent: () => current, collapseAll, expandAll: vi.fn() })
    try {
      useLayoutStore.setState({ zenModeActive: false, rightBar: { ...initialLayout.rightBar, visible: true, activePanelId: 'toc' } })
      stored.push(getDefaultKeybindings('linux').find((rule) => rule.command === 'app_outlineCollapseAll')!)
      await act(async () => state.reload())
      expect(press('å', { altKey: true, code: 'BracketLeft' }).defaultPrevented).toBe(false)
      current = true
      expect(press('å', { altKey: true, code: 'BracketLeft' }).defaultPrevented).toBe(true)
      expect(collapseAll).toHaveBeenCalledOnce()
      useLayoutStore.setState({ zenModeActive: true })
      expect(press('[', { altKey: true, code: 'BracketLeft' }).defaultPrevented).toBe(false)
      expect(collapseAll).toHaveBeenCalledOnce()
    } finally {
      dispose()
      useLayoutStore.setState(initialLayout)
    }
  })
  it('consumes a handled app command once and ignores repeat, IME and consumed events', () => {
    expect(press('s').defaultPrevented).toBe(true)
    press('s', { repeat: true })
    press('s', { isComposing: true })
    input.addEventListener('keydown', (event) => event.preventDefault(), { once: true })
    press('s')
    expect(save).toHaveBeenCalledOnce()
  })
  it('does not run editor commands from unrelated inputs or dialogs', () => {
    press('m')
    expect(toggle).not.toHaveBeenCalled()
    input.className = 'ProseMirror'
    press('m')
    expect(toggle).toHaveBeenCalledOnce()
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.append(dialog)
    dialog.append(input)
    press('m')
    press('s')
    expect(toggle).toHaveBeenCalledOnce()
    expect(save).not.toHaveBeenCalled()
  })
  it('dispatches multiple rules for the same app command and edits only the selected rule', async () => {
    stored.push({ ...stored[0], id: 'save.alternative', keys: ['Ctrl', 'a'] })
    await act(async () => state.reload())
    expect(press('s').defaultPrevented).toBe(true)
    expect(press('a').defaultPrevented).toBe(true)
    expect(save).toHaveBeenCalledTimes(2)
    await act(async () => state.updateKeyBinding('save.alternative', ['Ctrl', 'd']))
    expect(press('a').defaultPrevented).toBe(false)
    expect(press('s').defaultPrevented).toBe(true)
    expect(press('d').defaultPrevented).toBe(true)
    expect(save).toHaveBeenCalledTimes(4)
  })
  it('rejects copy edits before IPC and leaves native copy keydown unconsumed', async () => {
    stored.push(getDefaultKeybindings('linux').find((rule) => rule.command === 'editor_copy')!)
    await act(async () => state.reload())
    vi.mocked(invoke).mockClear()
    await expect(state.updateKeyBinding('editor_copy.default', ['Alt', 'c'])).rejects.toThrow(
      'reserved_binding',
    )
    await expect(state.updateKeyBinding('editor_copy.default', [])).rejects.toThrow(
      'reserved_binding',
    )
    input.className = 'ProseMirror'
    expect(press('c').defaultPrevented).toBe(false)
    expect(useEditorKeybindingStore.getState().editorKeybingMap.copy).toBeUndefined()
    expect(invoke).not.toHaveBeenCalled()
  })
  it('persists a valid update and publishes cleared editor keys without a reload of the document', async () => {
    await act(async () => {
      expect(await state.updateKeyBinding('editor_toggleStrong.default', [])).toBe(true)
    })
    expect(useEditorKeybindingStore.getState().editorKeybingMap.toggleStrong).toEqual([])
    expect(
      state.keyboardInfos.find((item) => item.command === 'editor_toggleStrong')?.keys,
    ).toEqual([])
  })
  it('lets a host command reclaim a disabled editor default without triggering both', async () => {
    await act(async () => {
      await state.updateKeyBinding('editor_toggleStrong.default', [])
      await state.updateKeyBinding('app_save.default', ['Ctrl', 'b'])
    })
    input.className = 'ProseMirror'
    const editorFallback = vi.fn((event: KeyboardEvent) => event.preventDefault())
    input.addEventListener('keydown', editorFallback)
    expect(press('b').defaultPrevented).toBe(true)
    expect(save).toHaveBeenCalledOnce()
    expect(editorFallback).not.toHaveBeenCalled()
  })
  it('rejects a conflict before IPC and accepts retaining the current binding', async () => {
    vi.mocked(invoke).mockClear()
    await expect(
      state.updateKeyBinding('editor_toggleStrong.default', ['Ctrl', 's']),
    ).rejects.toThrow('conflict_with')
    expect(await state.updateKeyBinding('app_save.default', ['Ctrl', 'S'])).toBe(true)
    expect(invoke).not.toHaveBeenCalled()
  })
  it('persists a restored portable default even when the physical modifier is equivalent', async () => {
    await act(async () => {
      await state.updateKeyBinding('app_save.default', ['CommandOrCtrl', '[KeyS]'])
    })
    expect(invoke).toHaveBeenCalledWith('update_keybinding', {
      ruleId: 'app_save.default',
      keys: ['CommandOrCtrl', '[KeyS]'],
    })
    expect(stored[0].keys).toEqual(['CommandOrCtrl', '[KeyS]'])
  })

  it('dispatches a physical default with a Cyrillic key once, while character overrides stay semantic', async () => {
    stored[0] = { ...stored[0], keys: stored[0].defaultKeys }
    await act(async () => state.reload())
    input.className = 'ProseMirror'
    expect(press('ы', { code: 'KeyS' }).defaultPrevented).toBe(true)
    expect(save).toHaveBeenCalledOnce()
    expect(press('ы', { code: 'KeyS', isComposing: true }).defaultPrevented).toBe(false)
    expect(save).toHaveBeenCalledOnce()
    await act(async () => state.updateKeyBinding('app_save.default', ['Ctrl', 's']))
    expect(press('ы', { code: 'KeyS' }).defaultPrevented).toBe(false)
    expect(press('s', { code: 'KeyO' }).defaultPrevented).toBe(true)
    expect(save).toHaveBeenCalledTimes(2)
  })
  it('refreshes dispatch and editor settings after another window saves', async () => {
    stored = stored.map((binding) => ({
      ...binding,
      keys: ['Ctrl', 'Alt', binding.keys.at(-1)!],
    }))
    await act(async () => {
      const onChange = vi.mocked(listen).mock.calls[0][1]
      onChange({ event: 'keyboard-bindings-changed', id: 1, payload: null })
    })
    expect(press('s').defaultPrevented).toBe(false)
    expect(press('s', { altKey: true }).defaultPrevented).toBe(true)
    expect(save).toHaveBeenCalledOnce()
    expect(useEditorKeybindingStore.getState().editorKeybingMap.toggleStrong).toEqual([
      'Ctrl-Alt-b',
    ])
  })
  it('retains the last saved settings when a write fails', async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error('Permission denied'))
    await act(async () => {
      await expect(state.updateKeyBinding('editor_toggleStrong.default', [])).rejects.toThrow(
        'save_failed',
      )
    })
    expect(useEditorKeybindingStore.getState().editorKeybingMap.toggleStrong).toEqual(['Ctrl-b'])
    expect(
      state.keyboardInfos.find((binding) => binding.command === 'editor_toggleStrong')?.keys,
    ).toEqual(['Ctrl', 'b'])
  })
  it('does not overwrite a newer window snapshot with a delayed save response', async () => {
    let finishWrite!: (value: unknown) => void
    vi.mocked(invoke).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishWrite = resolve
        }),
    )
    const update = state.updateKeyBinding('app_save.default', ['Ctrl', 'a'])
    const oldSnapshot = {
      rules: stored.map((rule) =>
        rule.command === 'app_save' ? { ...rule, keys: ['Ctrl', 'a'] } : rule,
      ),
      revision: ++revision,
    }
    stored = stored.map((rule) =>
      rule.command === 'app_save' ? { ...rule, keys: ['Ctrl', 'd'] } : rule,
    )
    await act(async () => state.reload())
    await act(async () => {
      finishWrite(oldSnapshot)
      await update
    })
    expect(press('a').defaultPrevented).toBe(false)
    expect(press('d').defaultPrevented).toBe(true)
    expect(state.keyboardInfos.find((rule) => rule.command === 'app_save')?.keys).toEqual([
      'Ctrl',
      'd',
    ])
  })
  it('keeps invalid bindings editable without intercepting normal typing', async () => {
    stored[0] = { ...stored[0], keys: ['s'] }
    await act(async () => state.reload())
    expect(press('s', { ctrlKey: false }).defaultPrevented).toBe(false)
    expect(save).not.toHaveBeenCalled()
    expect(state.keyboardInfos[0].keys).toEqual(['s'])
  })
  it('ignores an older read failure after a newer snapshot has loaded', async () => {
    let rejectRead!: (error: Error) => void
    vi.mocked(invoke).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectRead = reject
        }),
    )
    const oldRead = state.reload()
    await act(async () => state.reload())
    await act(async () => {
      rejectRead(new Error('Stale read'))
      await oldRead
    })
    expect(state.loadError).toBeUndefined()
    expect(state.keyboardInfos).toHaveLength(3)
  })
  it('ignores an older read failure after a save has applied a newer snapshot', async () => {
    let failRead!: (error: Error) => void
    vi.mocked(invoke).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          failRead = reject
        }),
    )
    const read = state.reload()
    await act(async () => state.updateKeyBinding('app_save.default', ['Ctrl', 'a']))
    await act(async () => {
      failRead(new Error('Stale read'))
      await read
    })
    expect(state.loadError).toBeUndefined()
    expect(press('a').defaultPrevented).toBe(true)
  })
})
