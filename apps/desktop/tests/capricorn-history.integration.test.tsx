import 'virtual:markflowy-capricorn-runtime'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { CapricornEditor } from '@/components/EditorArea/CapricornEditor'
import {
  CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS,
  type CapricornRuntimeAdapter,
} from '@/components/EditorArea/capricornRuntimeAdapter'
import { getCapricornRuntimeInput } from '@/components/EditorArea/capricornRuntimeDom'
import { i18nInit } from '@/i18n'

afterEach(cleanup)

it('keeps the resume position in the active document body after native undo', async () => {
  await i18nInit({ lng: 'cn' })
  const header = '---\ntitle: Test\n---\n\n'
  const onError = vi.fn()
  let editor!: CapricornRuntimeAdapter
  const { container } = render(
    <CapricornEditor
      active
      autoFocus={false}
      editorId='native-history'
      initialMarkdown={header + 'Body'}
      onEditorChange={(adapter) => {
        if (adapter) editor = adapter
      }}
      onChange={vi.fn()}
      onError={onError}
      onUnavailable={onError}
      options={{ virtualize: CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS }}
    />,
  )
  await waitFor(() => expect(getCapricornRuntimeInput(container)).not.toBeNull())
  const input = getCapricornRuntimeInput(container)!
  const start = { path: [1, 0], offset: 0 }
  await act(async () => {
    editor.focus()
    expect(editor.resume!.restore({ kind: 'capricorn', anchor: start, focus: start })).toBe(true)
    fireEvent.keyDown(input, { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 })
  })
  const caret = editor.resume!.capture()
  const point = { path: [1, 0], offset: 1 }
  expect(caret).toEqual({ kind: 'capricorn', anchor: point, focus: point })
  const type = (data: string) =>
    act(async () => {
      const value =
        input.value.slice(0, input.selectionStart) + data + input.value.slice(input.selectionEnd)
      fireEvent.input(input, { target: { value }, data, inputType: 'insertText' })
    })
  await type('x')
  expect(editor.getMarkdown()).toBe(header + 'Bxody')
  await act(async () => {
    input.dispatchEvent(
      new InputEvent('beforeinput', { inputType: 'historyUndo', bubbles: true, cancelable: true }),
    )
  })
  expect(editor.getMarkdown()).toBe(header + 'Body')
  expect(document.activeElement).toBe(input)
  expect(editor.resume!.capture()).toEqual(caret)
  expect(editor.getUiState().canUndo).toBe(false)
  await type('X')
  expect(editor.getMarkdown()).toBe(header + 'BXody')
  expect(onError).not.toHaveBeenCalled()
})
