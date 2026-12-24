// @vitest-environment happy-dom
import type { CapricornEditorSession, CapricornUiState } from '@drl990114/capricorn-runtime'
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { EditorControls } from '../../src/editor-controls.tsx'
import { createEditorLocalization, editorLabels } from '../../src/editor-localization.ts'
import { editorLanguages, readEditorSettings } from '../../src/editor-settings.ts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const settings = readEditorSettings(new Map(), 'en')

function setup() {
  const ui: CapricornUiState = {
    blockTypeMixed: false,
    canRedo: false,
    canUndo: false,
    currentBlockType: 'heading-1',
    copilot: { canAccept: false, remainingCharacters: 0, status: 'idle' },
    focused: true,
    link: null,
    listType: null,
    markdownMarkVisibility: 'selection',
    markStates: { bold: 'mixed' },
    mode: 'edit',
    readOnly: false,
    table: null,
  }
  const unsubscribeUi = vi.fn()
  const unsubscribeHeadings = vi.fn()
  const subscribe = vi
    .fn<CapricornEditorSession['headings']['subscribe']>()
    .mockReturnValue(unsubscribeHeadings)
  const subscribeUiState = vi
    .fn<CapricornEditorSession['subscribeUiState']>()
    .mockReturnValue(unsubscribeUi)
  const commands = {
    toggleMark: vi.fn(),
    setBlockType: vi.fn(),
    toggleBlockquote: vi.fn(),
    toggleList: vi.fn(),
    insertCodeBlock: vi.fn(),
    insertTable: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
  }
  const headings = { getAll: vi.fn(() => []), subscribe, jumpTo: vi.fn() }
  const session = {
    headings,
    commands,
    subscribeUiState,
    isComposing: vi.fn(() => false),
    getUiState: () => ui,
    focus: vi.fn(),
  }
  const props = {
    editor: session as unknown as CapricornEditorSession,
    settings,
    postMessage: vi.fn(),
  }
  return { session, ui, props, unsubscribeHeadings, unsubscribeUi }
}

it('retains the selection, reflects mixed and active formats, and routes history to VS Code', () => {
  const { session, props, ui } = setup()
  const view = render(<EditorControls {...props} />)
  const toolbar = within(view.getByRole('toolbar'))
  const button = (name: string) => toolbar.getByRole('button', { name })
  expect(button('Heading 1').getAttribute('aria-pressed')).toBe('true')
  expect(button('Bold').getAttribute('aria-pressed')).toBe('mixed')
  expect(fireEvent.mouseDown(button('Bold'))).toBe(false)
  fireEvent.click(button('Bold'))
  expect(session.commands.toggleMark).toHaveBeenCalledWith('bold')
  expect(session.focus).toHaveBeenCalledOnce()
  fireEvent.click(button('Heading 1'))
  expect(session.commands.setBlockType).toHaveBeenCalledWith('paragraph')
  fireEvent.click(button('Task List'))
  expect(session.commands.toggleList).toHaveBeenCalledWith('task')
  fireEvent.click(button('Undo'))
  fireEvent.click(button('Redo'))
  expect(props.postMessage.mock.calls).toEqual([[{ type: 'undo' }], [{ type: 'redo' }]])
  expect(session.commands.undo).not.toHaveBeenCalled()
  expect(session.commands.redo).not.toHaveBeenCalled()
  session.isComposing.mockReturnValue(true)
  fireEvent.click(button('Italic'))
  expect(session.commands.toggleMark).toHaveBeenCalledOnce()
  act(() => session.subscribeUiState.mock.calls[0][0]({ ...ui, readOnly: true }))
  expect(button('Bold').hasAttribute('disabled')).toBe(true)
})

it('respects custom order and subscribes only to visible features', () => {
  const { session, props, unsubscribeHeadings, unsubscribeUi } = setup()
  const view = render(
    <EditorControls
      {...props}
      settings={{ ...settings, toolbarItems: ['strike', 'bold', 'undo', 'redo', 'italic'] }}
    />,
  )
  const buttons = view.getAllByRole('button')
  expect(buttons.map((item) => item.title)).toEqual([
    'Strikethrough',
    'Bold',
    'Undo',
    'Redo',
    'Italic',
  ])
  expect(view.queryByRole('separator')).toBeNull()
  const groups = buttons.filter((item) => item.classList.contains('mfc:ms-2'))
  expect(groups.map((item) => item.title)).toEqual(['Undo', 'Italic'])
  expect(session.headings.getAll).not.toHaveBeenCalled()
  expect(session.headings.subscribe).not.toHaveBeenCalled()
  view.rerender(
    <EditorControls {...props} settings={{ ...settings, toolbarItems: [], showOutline: true }} />,
  )
  expect(unsubscribeUi).toHaveBeenCalledOnce()
  expect(view.queryByRole('toolbar')).toBeNull()
  expect(view.getByText('No heading lines found')).toBeTruthy()
  fireEvent.click(view.getByRole('button', { name: 'close' }))
  expect(props.postMessage).toHaveBeenCalledWith({ type: 'closeOutline' })
  view.rerender(<EditorControls {...props} />)
  expect(unsubscribeHeadings).toHaveBeenCalledOnce()
})

it('uses heading IDs for repeated titles, renders Markdown safely and bounds long outlines', () => {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(280)
  const { session, props } = setup()
  const view = render(
    <EditorControls {...props} settings={{ ...settings, showToolbar: false, showOutline: true }} />,
  )
  const headings = Array.from({ length: 12000 }, (_, index) => ({
    id: String(index),
    key: String(index),
    level: 1,
    index,
    number: null,
    text: index === 0 ? '<img src=x>' : index <= 2 ? 'Same' : String(index),
    title: '',
    anchor: '',
  }))
  act(() => session.headings.subscribe.mock.calls[0][0](headings))
  expect(view.getByText('<img src=x>')).toBeTruthy()
  expect(view.container.querySelector('img')).toBeNull()
  expect(view.getAllByRole('button').length).toBeLessThan(30)
  fireEvent.click(view.getAllByRole('button', { name: 'Same' })[1])
  expect(session.headings.jumpTo).toHaveBeenCalledWith('2', { offset: 12 })
  expect(session.headings.getAll).toHaveBeenCalledOnce()
})

it('localizes Capricorn messages, interpolation, direction and fallback in all supported languages', () => {
  const { localization, setLanguage } = createEditorLocalization('en')
  const listener = vi.fn()
  const unsubscribe = localization.subscribe!(listener)
  for (const language of editorLanguages) {
    setLanguage(language)
    expect(localization.getLocale()).toBe(language)
    expect(localization.getDirection!()).toBe(language === 'ar-EG' ? 'rtl' : 'ltr')
    expect(localization.translate({ key: 'placeholder.default', defaultValue: '?' })).toBe(
      editorLabels[language].capricorn.placeholder.default,
    )
    const message = localization.translate({
      key: 'blockTypeMenu.multiple',
      values: { count: 42 },
      defaultValue: '?',
    })
    expect(message).toContain('42')
    expect(message).not.toContain('{{')
  }
  expect(listener).toHaveBeenCalledTimes(editorLanguages.length - 1)
  unsubscribe()
  setLanguage('en')
  expect(listener).toHaveBeenCalledTimes(editorLanguages.length - 1)
  expect(localization.translate({ key: 'emoji.title', defaultValue: 'Emoji' })).toBe('Emoji')
})
