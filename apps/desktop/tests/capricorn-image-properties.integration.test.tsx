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

it('edits an image title through the localized Desktop form without changing its path or alt text', async () => {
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
        localization: {
          translate: ({ key, defaultValue, values }) =>
            i18n.t(`capricorn.${key}`, { defaultValue, ...values }),
        },
      }}
    />,
  )
  const image = await waitFor(() => {
    const element = container.querySelector('img')
    expect(element).not.toBeNull()
    return element!
  })
  fireEvent.click(image)
  fireEvent.click(await screen.findByRole('button', { name: '编辑说明' }))
  const title = screen.getByLabelText('标题') as HTMLInputElement
  expect(title.value).toBe('旧标题')
  expect(screen.getByRole('button', { name: '选择本地图片…' })).toBeTruthy()
  fireEvent.change(title, { target: { value: '新标题' } })
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '保存' })))
  await waitFor(() => expect(ref.current?.getMarkdown()).toBe('![封面](./cover.png "新标题")'))
  expect(onError).not.toHaveBeenCalled()
})
