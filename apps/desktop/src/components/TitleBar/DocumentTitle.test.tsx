import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import { revealItemInDir } from '@tauri-apps/plugin-opener'
import { enableMapSet } from 'immer'
import type * as InterfaceModule from '@markflowy/interface'
import type * as RenameDocumentModule from '@/services/rename-document'
import type * as Zens from 'zens'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { createFile, updateFile } from '@/helper/filesys'
import { guardUnsavedFiles } from '@/services/checkUnsavedFiles'
import { renameDocument, RenameDocumentError } from '@/services/rename-document'
import useEditorStateStore from '@/stores/useEditorStateStore'
import useEditorStore from '@/stores/useEditorStore'
import { DocumentTitle } from './DocumentTitle'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => false }))
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ writeText: vi.fn() }))
vi.mock('@tauri-apps/plugin-opener', () => ({ revealItemInDir: vi.fn() }))
vi.mock('zens', async (importOriginal) => ({
  ...(await importOriginal<typeof Zens>()),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('@markflowy/interface', async (importOriginal) => ({
  ...(await importOriginal<typeof InterfaceModule>()),
  useFileSystem: () => ({}),
}))
vi.mock('@/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  t: (key: string) => key,
  i18n: { t: (key: string) => key },
}))
vi.mock('@/services/rename-document', async (importOriginal) => ({
  ...(await importOriginal<typeof RenameDocumentModule>()),
  renameDocument: vi.fn(),
}))
vi.mock('@/services/checkUnsavedFiles', () => ({ guardUnsavedFiles: vi.fn() }))

enableMapSet()

beforeEach(() => {
  vi.clearAllMocks()
  useEditorStore.getState().setFolderData(null)
  useEditorStateStore.setState({ idStateMap: new Map() })
  createFile({ id: 'document', name: 'My note.md', path: '/notes/My note.md' })
  useEditorStore
    .getState()
    .setEditorLayout(
      { type: 'leaf', id: 'group', opened: ['document'], activeId: 'document' },
      'group',
    )
  vi.mocked(renameDocument).mockResolvedValue('renamed')
})
afterEach(cleanup)

function renderTitle() {
  return render(
    <TooltipProvider>
      <DocumentTitle />
      <button type='button'>Editor focus target</button>
    </TooltipProvider>,
  )
}

function startRename() {
  fireEvent.click(screen.getByRole('button', { name: 'contextmenu.explorer.rename: My note.md' }))
  return screen.getByRole('textbox', { name: 'contextmenu.explorer.rename' }) as HTMLInputElement
}

describe('DocumentTitle', () => {
  it('groups rename and close beside the dirty title without making controls draggable', () => {
    useEditorStateStore.getState().setIdStateMap('document', { hasUnsavedChanges: true })
    renderTitle()
    const title = screen.getByRole('group', { name: 'My note.md' })
    expect(within(title).getByText('•')).toBeTruthy()
    expect(within(title).getByRole('button', { name: /contextmenu.explorer.rename/ })).toBeTruthy()
    expect(within(title).getByRole('button', { name: 'file.closeDocument' })).toBeTruthy()
    expect(title.querySelector('[data-tauri-drag-region]')).toBeNull()
    expect(title.hasAttribute('data-tauri-drag-region')).toBe(false)
  })

  it('shows the full path on hover and copies it from the title dropdown', async () => {
    renderTitle()
    const name = screen.getByRole('button', { name: /contextmenu.explorer.rename/ })
    const trigger = screen.getByRole('button', { name: 'file.location' })
    fireEvent.pointerMove(name, { pointerType: 'mouse' })
    const hint = await screen.findByRole('tooltip')
    expect(hint.textContent).toContain('/notes/My note.md')
    fireEvent.pointerLeave(name, { relatedTarget: trigger })
    expect(hint.isConnected).toBe(false)
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
    const menu = await screen.findByRole('menu')
    expect(screen.queryByRole('tooltip', { hidden: true })).toBeNull()
    expect(within(menu).getByText('/notes/My note.md')).toBeTruthy()
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(2)
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'file.copyPath' }))
    expect(writeText).toHaveBeenCalledExactlyOnceWith('/notes/My note.md')
    expect(revealItemInDir).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('opens the same location menu on right-click without entering rename mode', async () => {
    renderTitle()
    const name = screen.getByRole('button', { name: /contextmenu.explorer.rename/ })
    fireEvent.pointerMove(name, { pointerType: 'mouse' })
    const hint = await screen.findByRole('tooltip')
    expect(fireEvent.contextMenu(name)).toBe(false)
    const reveal = await screen.findByRole('menuitem', {
      name: 'contextmenu.explorer.show_in_folder',
    })
    expect(hint.isConnected).toBe(false)
    expect(name.hasAttribute('aria-describedby')).toBe(false)
    fireEvent.click(reveal)
    expect(revealItemInDir).toHaveBeenCalledExactlyOnceWith('/notes/My note.md')
    expect(writeText).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('keeps a delayed location button hint from appearing over the open menu', async () => {
    vi.useFakeTimers()
    try {
      renderTitle()
      const trigger = screen.getByRole('button', { name: 'file.location' })
      fireEvent.pointerMove(trigger, { pointerType: 'mouse' })
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
      await act(() => vi.advanceTimersByTimeAsync(500))
      expect(screen.getByRole('menu')).toBeTruthy()
      expect(screen.queryByRole('tooltip', { hidden: true })).toBeNull()
      expect(trigger.hasAttribute('aria-describedby')).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('hides the location button hint while its menu is open', async () => {
    renderTitle()
    const trigger = screen.getByRole('button', { name: 'file.location' })
    fireEvent.pointerMove(trigger, { pointerType: 'mouse' })
    const hint = await screen.findByRole('tooltip')
    expect(hint.textContent).toContain('file.location')
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
    await screen.findByRole('menu')
    expect(hint.isConnected).toBe(false)
  })

  it('displays and copies the exact new path after renaming in a deep folder', async () => {
    const folder = '/notes/' + '项目资料/'.repeat(32)
    const name = 'Q4  recap.md'
    const path = folder + name
    updateFile({ id: 'document', path: folder + 'My note.md' })
    vi.mocked(renameDocument).mockImplementationOnce(async (target, nextName) => {
      updateFile({ id: target.id, name: nextName, path: folder + nextName })
      return 'renamed'
    })
    renderTitle()
    const input = startRename()
    fireEvent.change(input, { target: { value: name } })
    await act(async () => fireEvent.keyDown(input, { key: 'Enter' }))
    fireEvent.keyDown(screen.getByRole('button', { name: 'file.location' }), { key: 'ArrowDown' })
    const menu = await screen.findByRole('menu')
    expect(within(menu).getByText(path, { collapseWhitespace: false }).textContent).toBe(path)
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'file.copyPath' }))
    expect(writeText).toHaveBeenCalledExactlyOnceWith(path)
  })

  it('supports keyboard access and restores focus to the location trigger on Escape', async () => {
    renderTitle()
    const trigger = screen.getByRole('button', { name: 'file.location' })
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    fireEvent.keyDown(await screen.findByRole('menu'), { key: 'Escape' })
    await waitFor(() => expect(document.activeElement).toBe(trigger))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(writeText).not.toHaveBeenCalled()
    expect(revealItemInDir).not.toHaveBeenCalled()
  })

  it('keeps path actions out of untitled documents and the rename input', () => {
    updateFile({ id: 'document', path: '' })
    renderTitle()
    expect(screen.queryByRole('button', { name: 'file.location' })).toBeNull()
    fireEvent.contextMenu(screen.getByRole('button', { name: /contextmenu.explorer.rename/ }))
    expect(screen.queryByRole('menu')).toBeNull()
    act(() => {
      updateFile({ id: 'document', path: '/notes/My note.md' })
    })
    expect(screen.getByRole('button', { name: 'file.location' })).toBeTruthy()
    const input = startRename()
    expect(fireEvent.contextMenu(input)).toBe(true)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('selects the basename, commits on Enter and restores keyboard focus to the new title', async () => {
    vi.mocked(renameDocument).mockImplementation(async (target, name) => {
      updateFile({ id: target.id, name, path: `/notes/${name}` })
      return 'renamed'
    })
    renderTitle()
    const input = startRename()
    expect(document.activeElement).toBe(input)
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 7])
    fireEvent.change(input, { target: { value: 'New title.md' } })
    await act(async () => fireEvent.keyDown(input, { key: 'Enter' }))
    expect(renameDocument).toHaveBeenCalledWith(
      { id: 'document', path: '/notes/My note.md', name: 'My note.md' },
      'New title.md',
      expect.anything(),
    )
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'contextmenu.explorer.rename: New title.md' }),
    )
    expect(useEditorStore.getState().activeId).toBe('document')
  })

  it('cancels Escape without submitting the edited name', async () => {
    renderTitle()
    const input = startRename()
    fireEvent.change(input, { target: { value: 'Cancelled.md' } })
    await act(async () => fireEvent.keyDown(input, { key: 'Escape' }))
    expect(renameDocument).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'contextmenu.explorer.rename: My note.md' }),
    )
  })

  it('does not submit or cancel while a name is being composed with an IME', async () => {
    renderTitle()
    const input = startRename()
    fireEvent.compositionStart(input)
    fireEvent.change(input, { target: { value: '笔记.md' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
      fireEvent.keyDown(input, { key: 'Escape', isComposing: true })
    })
    expect(renameDocument).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox')).toBe(input)
    fireEvent.compositionEnd(input)
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })
    expect(renameDocument).not.toHaveBeenCalled()
    await act(async () => fireEvent.keyDown(input, { key: 'Enter' }))
    expect(renameDocument).toHaveBeenCalledOnce()
  })

  it('commits on blur without taking focus back from the editor', async () => {
    renderTitle()
    const input = startRename()
    fireEvent.change(input, { target: { value: 'New title.md' } })
    const editor = screen.getByRole('button', { name: 'Editor focus target' })
    await act(async () => editor.focus())
    expect(renameDocument).toHaveBeenCalledOnce()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(document.activeElement).toBe(editor)
  })

  it('does not submit twice when Enter and blur occur during a pending rename', async () => {
    let complete: (() => void) | undefined
    vi.mocked(renameDocument).mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = () => resolve('renamed')
        }),
    )
    renderTitle()
    const input = startRename()
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
      fireEvent.blur(input)
      fireEvent.keyDown(input, { key: 'Enter' })
    })
    expect(renameDocument).toHaveBeenCalledOnce()
    expect(input.readOnly).toBe(true)
    await act(async () => complete?.())
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('respects focus moved away while an Enter-initiated rename is still pending', async () => {
    let complete: (() => void) | undefined
    vi.mocked(renameDocument).mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = () => resolve('renamed')
        }),
    )
    renderTitle()
    const input = startRename()
    fireEvent.keyDown(input, { key: 'Enter' })
    const editor = screen.getByRole('button', { name: 'Editor focus target' })
    act(() => editor.focus())
    await act(async () => complete?.())
    expect(document.activeElement).toBe(editor)
  })

  it('shows a localized conflict and keeps the entered name available for correction', async () => {
    vi.mocked(renameDocument).mockRejectedValueOnce(new RenameDocumentError('exists'))
    renderTitle()
    const input = startRename()
    fireEvent.change(input, { target: { value: 'Existing.md' } })
    await act(async () => fireEvent.keyDown(input, { key: 'Enter' }))
    expect(input.value).toBe('Existing.md')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getAllByRole('alert')[0].textContent).toBe('file.renameErrors.exists')
    fireEvent.change(input, { target: { value: 'Unique.md' } })
    await act(async () => fireEvent.keyDown(input, { key: 'Enter' }))
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(renameDocument).toHaveBeenCalledTimes(2)
  })

  it('closes only through the unsaved-file guard for the captured document and group', () => {
    renderTitle()
    fireEvent.click(screen.getByRole('button', { name: 'file.closeDocument' }))
    expect(guardUnsavedFiles).toHaveBeenCalledWith({
      fileIds: ['document'],
      onContinue: expect.any(Function),
    })
    expect(useEditorStore.getState().opened).toEqual(['document'])
    act(() => {
      vi.mocked(guardUnsavedFiles).mock.calls[0][0].onContinue()
    })
    expect(useEditorStore.getState().opened).toEqual([])
  })
})
