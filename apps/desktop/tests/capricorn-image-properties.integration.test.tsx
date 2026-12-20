import 'virtual:markflowy-capricorn-runtime'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  CapricornEditor,
  type CapricornEditorHandle,
} from '@/components/EditorArea/CapricornEditor'
import i18n, { i18nInit } from '@/i18n'

afterEach(cleanup)

const coverPng =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8L8AAAAASUVORK5CYII='

it.each([
  ['新标题', '新标题'],
  [
    'A & B · 示例 &amp; 说明 · 图片 &copy; · 字面量 &#65;',
    String.raw`A & B · 示例 \&amp; 说明 · 图片 \&copy; · 字面量 \&#65;`,
  ],
])('reopens image title "%s" in the Desktop form', async (nextTitle, markdownTitle) => {
  await i18nInit({ lng: 'cn' })
  const ref = createRef<CapricornEditorHandle>()
  const onError = vi.fn()
  const { container } = render(
    <CapricornEditor
      ref={ref}
      active
      autoFocus={false}
      initialMarkdown='![封面](./cover.png "旧标题")'
      onChange={vi.fn()}
      onError={onError}
      onUnavailable={onError}
      options={{
        virtualize: { enable: false },
        handleViewImgSrcUrl: () => coverPng,
        localization: {
          translate: ({ key, defaultValue, values }) =>
            i18n.t(`capricorn.${key}`, { defaultValue, ...values }),
        },
      }}
    />,
  )
  const openTitleField = async () => {
    const image = await waitFor(() => {
      const element = container.querySelector('img')
      expect(element?.naturalWidth).toBe(1)
      return element!
    })
    fireEvent.click(image)
    fireEvent.click(await screen.findByRole('button', { name: '编辑说明' }))
    return screen.getByLabelText<HTMLInputElement>('标题', { selector: 'input' })
  }

  const title = await openTitleField()
  expect(title.value).toBe('旧标题')
  expect(screen.getByRole('button', { name: '选择本地图片…' })).toBeTruthy()
  fireEvent.change(title, { target: { value: nextTitle } })
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '保存' })))
  const saved = ref.current!.getMarkdown()

  // Load a different document first so the editor must parse the saved Markdown again.
  await act(async () => ref.current?.setMarkdown(''))
  await act(async () => ref.current?.setMarkdown(saved))
  expect((await openTitleField()).value).toBe(nextTitle)
  expect(saved).toBe(`![封面](./cover.png "${markdownTitle}")`)
  expect(onError).not.toHaveBeenCalled()
})
