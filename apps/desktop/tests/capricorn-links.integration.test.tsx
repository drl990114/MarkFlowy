import { isCapricornRuntimeAvailable } from '@/constants/capricornRuntime'
import { act, fireEvent, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { createCapricornRuntime } from 'virtual:markflowy-capricorn-runtime'
import i18n, { i18nInit } from '@/i18n'
import {
  createCapricornRuntimeAdapter,
  type CapricornRuntimeAdapter,
  type CapricornRuntimeFactory,
} from '@/components/EditorArea/capricornRuntimeAdapter'

let adapter: CapricornRuntimeAdapter | undefined
afterEach(async () => {
  await act(async () => adapter?.destroy())
  adapter = undefined
  document.body.replaceChildren()
})

test.skipIf(!isCapricornRuntimeAvailable)(
  'host adapter preserves paths, opens with a modifier and hot-switches editing mode',
  async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const markdown = '  [doc](./my notes/中文.md)  tail  '
    const open = vi.fn()
    await act(async () => {
      adapter = createCapricornRuntimeAdapter({
        container,
        createRuntime: createCapricornRuntime as CapricornRuntimeFactory,
        onChange: vi.fn(),
        options: {
          markdown,
          handleLinkClick: open,
          autoFocus: false,
          virtualize: { enable: false },
        },
      })
    })
    expect(adapter!.getMarkdown()).toBe(markdown)
    const link = container.querySelector('a')!
    await act(async () => fireEvent.click(link, { ctrlKey: true }))
    expect(open).toHaveBeenCalledExactlyOnceWith('./my notes/中文.md')
    await act(async () => adapter!.updateSettings({ linkEditMode: 'markdown' }))
    await act(async () => fireEvent.click(link))
    await waitFor(() =>
      expect(container.querySelector('[data-cap-inline-source] .cm-content')).not.toBeNull(),
    )
    expect(adapter!.getMarkdown()).toBe(markdown)
    await act(async () => adapter!.updateSettings({ linkEditMode: 'popover' }))
    expect(container.querySelector('[data-cap-inline-source]')).toBeNull()
    expect(adapter!.getMarkdown()).toBe(markdown)
  },
)

test.skipIf(!isCapricornRuntimeAvailable)(
  'saves localized reference edits and opens the updated path from either link',
  async () => {
    await i18nInit({ lng: 'cn' })
    const container = document.createElement('div')
    document.body.append(container)
    const markdown = '[One][guide] / [Two][guide]\n\n[guide]: https://example.com/long/path "Old"'
    const onChange = vi.fn()
    const open = vi.fn()
    await act(async () => {
      adapter = createCapricornRuntimeAdapter({
        container,
        createRuntime: createCapricornRuntime as CapricornRuntimeFactory,
        onChange,
        options: {
          markdown,
          autoFocus: false,
          handleLinkClick: open,
          localization: {
            translate: ({ key, defaultValue, values }) =>
              i18n.t(`capricorn.${key}`, { defaultValue, ...values }),
          },
        },
      })
    })
    const ui = within(container)
    expect(ui.getByRole('button', { name: '引用标签' }).textContent).toBe('guide')
    await act(async () => fireEvent.click(ui.getByRole('button', { name: '地址' })))
    const address = ui.getByRole('textbox', { name: '地址' })
    await act(async () => fireEvent.change(address, { target: { value: './new.md' } }))
    expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ documentChanged: true }))
    await act(async () => fireEvent.keyDown(address, { key: 'Tab' }))
    const title = ui.getByRole('textbox', { name: '标题' })
    expect(document.activeElement).toBe(title)
    await act(async () => fireEvent.change(title, { target: { value: '新标题' } }))
    await act(async () => fireEvent.keyDown(title, { key: 'Enter' }))
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ documentChanged: true }))
    expect(adapter!.getMarkdown()).toBe('[One][guide] / [Two][guide]\n\n[guide]: ./new.md "新标题"')
    for (const name of ['One', 'Two']) {
      await act(async () => fireEvent.click(ui.getByRole('link', { name }), { ctrlKey: true }))
    }
    expect(open.mock.calls).toEqual([['./new.md'], ['./new.md']])
  },
)
