import 'virtual:markflowy-capricorn-runtime'
import { cleanup, fireEvent, isInaccessible, render, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { i18nInit } from '@/i18n'
import { CapricornEditor } from '@/components/EditorArea/CapricornEditor'
import { setCapricornEditor } from '@/components/EditorArea/capricornEditorRegistry'
import { openEditorLink } from '@/components/EditorArea/openEditorLink'

vi.mock('@/helper/files', () => ({}))
vi.mock('@/helper/filesys', () => ({}))
vi.mock('@/helper/logger', () => ({ logger: { warn: vi.fn() } }))
vi.mock('@/stores/useEditorStore', () => ({ default: {} }))
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn() }))

const fileId = 'explicit-anchor'
afterEach(() => {
  cleanup()
  setCapricornEditor(fileId, undefined)
})

it.each(['edit', 'preview'] as const)(
  'scrolls to an explicit HTML anchor and reveals its folded section in %s mode',
  async (mode) => {
    await i18nInit({ lng: 'cn' })
    const onError = vi.fn()
    const onChange = vi.fn()
    const reached = vi.fn()
    const { container, findByRole, getByRole, queryByText } = render(
      <CapricornEditor
        active
        autoFocus={false}
        editorId={fileId}
        initialMarkdown={
          '[总览](#page1)\n目标章节设置对应的锚点：\n<a id="page1"></a>\n## 1. 总览\n目标正文'
        }
        onChange={onChange}
        onEditorChange={(editor) => setCapricornEditor(fileId, editor ?? undefined)}
        onError={onError}
        onUnavailable={onError}
        options={{
          mode,
          virtualize: { enable: false },
          handleLinkClick: async (href) => {
            reached(await openEditorLink(href, fileId))
          },
        }}
      />,
    )
    const link = await findByRole('link', { name: '总览' })
    const fold = () => within(getByRole('heading', { level: 2 })).getByRole('button')
    const bodyVisible = () => {
      const body = queryByText('目标正文')
      return body !== null && !isInaccessible(body)
    }
    fireEvent.click(fold())
    await waitFor(() => expect(fold().getAttribute('aria-expanded')).toBe('false'))
    expect(bodyVisible()).toBe(false)
    // The empty anchor owns the third line, immediately before the heading.
    const scroll = vi.fn()
    container.querySelectorAll('p')[2].scrollIntoView = scroll
    expect(fireEvent.click(link, { ctrlKey: mode === 'edit' })).toBe(false)
    await waitFor(() => expect(reached).toHaveBeenCalledExactlyOnceWith(true))
    expect(scroll).toHaveBeenCalledOnce()
    expect(fold().getAttribute('aria-expanded')).toBe('true')
    expect(bodyVisible()).toBe(true)
    expect(onChange).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  },
)
