// Transform the source/package graph before UI wait deadlines. The component
// still uses its real async loader; loader caching has separate unit coverage.
import 'virtual:markflowy-capricorn-runtime'
import { createInstance } from '@/i18n'
import type * as I18nModule from '@/i18n'
import { desktopLightTheme } from '@markflowy/theme'
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import { Activity, createRef, StrictMode, type CSSProperties } from 'react'
import { ThemeProvider } from 'styled-components'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isCapricornRuntimeAvailable } from '@/constants/capricornRuntime'
import { EditorViewType } from '@/constants/editorViewType'
import { getEditorContentWidth, type EditorWidthMode } from '@/constants/editorWidth'
import { getDefaultKeybindings } from '@/commands/keybindingCatalog'
import { keybindingPlatform } from '@/commands/keybindingKeys'
import { editorKeymap } from '@/commands/keybindingValidation'
import zhCNLocale from '../../../../../locales/zh-CN.json'
import { CapricornEditor, type CapricornEditorHandle } from './CapricornEditor'
import { EditorWrapper } from './EditorWrapper'
import {
  CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS,
  loadCapricornRuntimeFactory,
  type CapricornEditorChangeEvent,
  type CapricornLocalizationAdapter,
  type CapricornRuntimeAdapter,
} from './capricornRuntimeAdapter'
import { createCapricornKeybindingConfiguration } from './capricornKeybindings'
import { getCapricornRuntimeInput } from './capricornRuntimeDom'

vi.mock('@/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof I18nModule>()),
  useTranslation: () => ({
    t: (key: string) =>
      (
        ({
          'capricorn.editor.load_failed': 'Unable to load the Capricorn editor',
          'capricorn.editor.loading': 'Loading Capricorn editor',
          'capricorn.editor.opening': 'Opening document',
          'capricorn.editor.preparation_failed':
            'Background document preparation failed. Please retry.',
          'common.retry': 'Retry',
        }) as Record<string, string>
      )[key] ?? key,
  }),
}))

afterEach(cleanup)

describe.skipIf(!isCapricornRuntimeAvailable)('CapricornEditor with the published runtime', () => {
  it('does not apply native undo or redo to a retained background document', async () => {
    const first = createRef<CapricornEditorHandle>()
    const second = createRef<CapricornEditorHandle>()
    const onError = vi.fn()
    const editorOptions = { virtualize: { enable: false } }
    const surface = (firstActive: boolean) => (
      <ThemeProvider theme={desktopLightTheme}>
        <CapricornEditor
          ref={first}
          editorId='history-first'
          active={firstActive}
          visible={firstActive}
          initialMarkdown='first'
          onChange={vi.fn()}
          onError={onError}
          onUnavailable={onError}
          options={editorOptions}
        />
        <CapricornEditor
          ref={second}
          editorId='history-second'
          active={!firstActive}
          initialMarkdown='second'
          onChange={vi.fn()}
          onError={onError}
          onUnavailable={onError}
          options={editorOptions}
        />
      </ThemeProvider>
    )
    const view = render(surface(true))
    const firstInput = await waitFor(() => {
      const input = getCapricornRuntimeInput(view.container.querySelector('#history-first')!)
      expect(input).not.toBeNull()
      return input!
    })
    await act(async () => {
      first.current!.focus()
      fireEvent.input(firstInput, { target: { value: 'X' }, inputType: 'insertText', data: 'X' })
    })
    const edited = first.current!.getMarkdown()
    expect(edited).not.toBe('first')
    view.rerender(surface(false))
    await waitFor(() => expect(view.container.querySelector('#history-second [data-cap-editable]')).not.toBeNull())
    await act(async () => second.current!.focus())
    for (const inputType of ['historyUndo', 'historyRedo']) {
      await act(async () => {
        firstInput.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }))
      })
      expect(first.current!.getMarkdown()).toBe(edited)
      expect(second.current!.getMarkdown()).toBe('second')
    }
    view.rerender(surface(true))
    await act(async () => first.current!.focus())
    await act(async () => {
      firstInput.dispatchEvent(new InputEvent('beforeinput', { inputType: 'historyUndo', bubbles: true, cancelable: true }))
    })
    expect(first.current!.getMarkdown()).toBe('first')
    expect(onError).not.toHaveBeenCalled()
  })

  it('fits the heading fold control and pinned block handle inside a narrow host pane', async () => {
    const onChange = vi.fn()
    const onError = vi.fn()
    const { container } = render(
      <ThemeProvider theme={desktopLightTheme}>
        <EditorWrapper
          $editorViewType={EditorViewType.WYSIWYG}
          $fileType='markdown'
          $contentWidth='760px'
          $rootLineHeight='1.7'
          $visible
        >
          <CapricornEditor
            active
            initialMarkdown={'# first\n\nsecond\n\nthird'}
            onChange={onChange}
            onError={onError}
            onUnavailable={onError}
            options={{ virtualize: { enable: false }, getScrollableContainer: () => window }}
          />
        </EditorWrapper>
      </ThemeProvider>,
    )
    await waitFor(() => expect(container.querySelector('[data-cap-editable]')).not.toBeNull())
    const surface = container.querySelector<HTMLElement>('[data-cap-content]')!
    const root = container.querySelector<HTMLElement>('[data-cap-editable]')!
    const blocks = [...root.querySelectorAll<HTMLElement>('[data-cap-leaf-block][data-cap-key]')]
    const inlinePadding = Number.parseFloat(
      getComputedStyle(surface).getPropertyValue('--cap-editor-inline-padding'),
    )
    const inlinePaddingEnd = Number.parseFloat(getComputedStyle(root).paddingRight)
    expect(inlinePaddingEnd).toBe(70)
    expect(Number.parseFloat(getComputedStyle(root).paddingLeft)).toBe(inlinePaddingEnd)
    expect(getComputedStyle(root).paddingTop).toBe('24px')
    const foldControl = blocks[0].querySelector<HTMLElement>('[data-cap-block-gutter]')!
    expect(foldControl).not.toBeNull()
    const foldGutter = Number(foldControl.dataset.capBlockGutter)
    // Happy DOM has no layout; feed the real host padding into the runtime's
    // positioning path for a 320px pane offset from the window's left edge.
    surface.getBoundingClientRect = () => new DOMRect(100, 80, 320, 440)
    root.getBoundingClientRect = () => new DOMRect(100, 100, 320, 350)
    blocks.forEach((block, index) => {
      block.getBoundingClientRect = () =>
        new DOMRect(
          100 + inlinePadding,
          140 + index * 80,
          320 - inlinePadding - inlinePaddingEnd,
          32,
        )
    })
    onChange.mockClear()
    fireEvent.pointerMove(surface, { clientX: 110, clientY: 150 })
    const control = await waitFor(() => {
      const button = container.querySelector<HTMLButtonElement>('[data-cap-block-handle]')
      expect(button?.getAttribute('data-cap-block-handle')).toBe(blocks[0].dataset.capKey)
      return button!
    })
    // The handle now scrolls with the surface. Convert its local offset to viewport coordinates.
    expect(control.parentElement).toBe(surface)
    expect(getComputedStyle(control).position).toBe('absolute')
    const handleLeft = surface.getBoundingClientRect().left + Number.parseFloat(control.style.left)
    const handleWidth = Number.parseFloat(getComputedStyle(control).width)
    expect(handleLeft - 4).toBeGreaterThanOrEqual(surface.getBoundingClientRect().left)
    expect(handleLeft + handleWidth + 6).toBeLessThanOrEqual(
      blocks[0].getBoundingClientRect().left - foldGutter,
    )
    const openingPosition = control.getAttribute('style')
    fireEvent.click(control)
    const search = await within(document.body).findByRole('combobox', {
      name: 'Search block types…',
    })
    await act(async () => {
      fireEvent.pointerMove(surface, { clientX: 410, clientY: 310 })
      fireEvent.pointerLeave(surface, { relatedTarget: search })
      await new Promise((resolve) => setTimeout(resolve, 220))
    })
    expect(container.querySelector('[data-cap-block-handle]')).toBe(control)
    expect(control.dataset.capBlockHandle).toBe(blocks[0].dataset.capKey)
    expect(control.getAttribute('style')).toBe(openingPosition)
    expect(control.getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(search, { key: 'Escape' })
    await waitFor(() => expect(container.querySelector('[data-cap-block-handle]')).toBeNull())
    fireEvent.pointerMove(surface, { clientX: 110, clientY: 310 })
    await waitFor(() => {
      expect(
        container.querySelector('[data-cap-block-handle]')?.getAttribute('data-cap-block-handle'),
      ).toBe(blocks[2].dataset.capKey)
    })
    expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ documentChanged: true }))
    expect(onError).not.toHaveBeenCalled()
  })

  it.each([false, true])('restores section spacing when text is inserted before the leading heading and undone (virtualize=%s)', async (virtualize) => {
    const onEditorChange = vi.fn()
    const onError = vi.fn()
    const { container } = render(
      <ThemeProvider theme={desktopLightTheme}>
        <EditorWrapper
          $editorViewType={EditorViewType.WYSIWYG}
          $fileType='markdown'
          $contentWidth='760px'
          $rootLineHeight='1.7'
          $visible
        >
          <CapricornEditor
            active
            initialMarkdown={'## Heading\n\nBody\n\n## Later'}
            onEditorChange={onEditorChange}
            onChange={vi.fn()}
            onError={onError}
            onUnavailable={onError}
            options={{
              virtualize: { ...CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS, enable: virtualize },
            }}
          />
        </EditorWrapper>
      </ThemeProvider>,
    )
    await waitFor(() => expect(container.querySelector('h2')).not.toBeNull())
    const adapter = onEditorChange.mock.calls.find(
      ([value]) => value,
    )?.[0] as CapricornRuntimeAdapter
    const heading = container.querySelector<HTMLElement>('h2')!
    const laterHeading = container.querySelectorAll<HTMLElement>('h2')[1]
    const sectionMargin = getComputedStyle(laterHeading).marginTop
    expect(heading.dataset.markdownIndex).toBe('0')
    expect(laterHeading.dataset.markdownIndex).toBe('2')
    expect(getComputedStyle(heading).marginTop).toBe('0px')
    expect(Number.parseFloat(sectionMargin)).toBeGreaterThan(0)
    if (virtualize) {
      const root = container.querySelector<HTMLElement>('[data-cap-editable]')!
      const placeholder = root.firstElementChild as HTMLElement
      expect(placeholder.hasAttribute('data-cap-virtualize-placeholder')).toBe(true)
      expect(placeholder.style.height).toBe('0px')
      const originalChildren = [...root.childNodes]
      const originalStyle = placeholder.getAttribute('style')!
      // Happy DOM has no scroll layout. Reuse real package-rendered nodes to
      // model a later window, then restore them before React updates/unmounts.
      try {
        root.replaceChildren(placeholder, laterHeading)
        placeholder.style.height = '240px'
        expect(getComputedStyle(laterHeading).marginTop).toBe(sectionMargin)
      } finally {
        placeholder.setAttribute('style', originalStyle)
        root.replaceChildren(...originalChildren)
      }
      expect(getComputedStyle(heading).marginTop).toBe('0px')
    }
    await act(async () => {
      adapter.focus()
      expect(adapter.resume!.restore({
        kind: 'capricorn',
        anchor: { path: [0], edge: 'before' },
        focus: { path: [0], edge: 'before' },
      })).toBe(true)
      fireEvent.input(getCapricornRuntimeInput(container)!, {
        target: { value: 'Intro' },
        inputType: 'insertText',
        data: 'Intro',
      })
    })
    await waitFor(() => {
      expect(adapter.getMarkdown()).toBe('Intro\n\n## Heading\n\nBody\n\n## Later')
      expect(getComputedStyle(heading).marginTop).toBe(sectionMargin)
    })
    await act(async () => adapter.commands.undo())
    await waitFor(() => expect(getComputedStyle(heading).marginTop).toBe('0px'))
    expect(adapter.getMarkdown()).toBe('## Heading\n\nBody\n\n## Later')
    expect(container.querySelector('h2')).toBe(heading)
    expect(onError).not.toHaveBeenCalled()
  })

  it('updates focus mode without remounting and keeps find results readable', async () => {
    const onEditorChange = vi.fn()
    const onError = vi.fn()
    const props = {
      active: true,
      autoFocus: true,
      initialMarkdown: 'First\n\nSecond',
      onChange: vi.fn(),
      onError,
      onUnavailable: onError,
      onEditorChange,
    }
    const { container, rerender } = render(<CapricornEditor {...props} options={{}} />)
    const adapter = await waitFor(() => {
      const runtime = onEditorChange.mock.calls.find(([value]) => value)?.[0]
      expect(runtime).toBeTruthy()
      return runtime as CapricornRuntimeAdapter
    })
    await act(async () => adapter.focus())
    const root = container.querySelector('[data-cap-content]')!
    const focused = () => container.querySelector('[data-cap-focus-current]')?.textContent
    expect(root.hasAttribute('data-cap-focus-mode')).toBe(false)
    rerender(<CapricornEditor {...props} options={{ focusMode: true }} />)
    await waitFor(() => expect(focused()).toBe('First'))
    await act(async () => {
      adapter.find.open()
      await adapter.find.searchAsync!({ query: 'Second' })
      await adapter.find.navigateTo!(0)
    })
    expect(focused()).toBeUndefined()
    expect(container.querySelector('[data-cap-find-match]')?.textContent).toBe('Second')
    await act(async () => {
      adapter.find.close()
      adapter.focus()
    })
    await waitFor(() => expect(focused()).toBe('Second'))
    rerender(<CapricornEditor {...props} options={{}} />)
    await waitFor(() => expect(root.hasAttribute('data-cap-focus-mode')).toBe(false))
    expect(container.querySelector('[data-cap-content]')).toBe(root)
    expect(onEditorChange.mock.calls.filter(([value]) => value)).toHaveLength(1)
    expect(adapter.getMarkdown()).toBe(props.initialMarkdown)
    expect(adapter.getUiState().canUndo).toBe(false)
    expect(props.onChange).not.toHaveBeenCalledWith(
      expect.objectContaining({ documentChanged: true }),
    )
    expect(onError).not.toHaveBeenCalled()
  })

  it('updates code wrapping in place through the host settings bridge', async () => {
    const ref = createRef<CapricornEditorHandle>()
    const onEditorChange = vi.fn()
    const onChange = vi.fn()
    const onError = vi.fn()
    const initialMarkdown = '```js\nconst value = "' + 'long text '.repeat(50) + '";\n```'
    const props = {
      ref,
      active: true,
      initialMarkdown,
      onChange,
      onError,
      onUnavailable: onError,
      onEditorChange,
    }
    const { container, rerender } = render(
      <CapricornEditor {...props} options={{ codeBlockLineWrapping: false }} />,
    )
    await waitFor(() => expect(container.querySelector('.cm-content')).not.toBeNull())
    const content = container.querySelector('.cm-content')!
    expect(content.classList.contains('cm-lineWrapping')).toBe(false)
    const adapter = onEditorChange.mock.calls.find(
      ([value]) => value,
    )?.[0] as CapricornRuntimeAdapter
    const canUndo = adapter.getUiState().canUndo
    for (const enabled of [true, false, true]) {
      await act(async () =>
        rerender(<CapricornEditor {...props} options={{ codeBlockLineWrapping: enabled }} />),
      )
      await waitFor(() => expect(content.classList.contains('cm-lineWrapping')).toBe(enabled))
      expect(container.querySelector('.cm-content')).toBe(content)
      expect(ref.current!.getMarkdown()).toBe(initialMarkdown)
      expect(adapter.getUiState().canUndo).toBe(canUndo)
    }
    expect(onEditorChange.mock.calls.filter(([value]) => value)).toHaveLength(1)
    expect(onError).not.toHaveBeenCalled()
  })

  it('updates spelling ranges in place through the host settings bridge', async () => {
    const css = Object.getOwnPropertyDescriptor(window, 'CSS')
    const highlight = Object.getOwnPropertyDescriptor(window, 'Highlight')
    const highlights = new Map<string, Set<Range>>()
    Object.defineProperties(window, {
      CSS: { configurable: true, value: { ...window.CSS, highlights } },
      Highlight: { configurable: true, value: class extends Set<Range> {} },
    })
    const ref = createRef<CapricornEditorHandle>()
    const onChange = vi.fn()
    const onError = vi.fn()
    const initialMarkdown = 'A sentense.'
    const editor = (spellCheck: boolean) => (
      <CapricornEditor
        ref={ref}
        active
        initialMarkdown={initialMarkdown}
        options={{ spellCheck }}
        onChange={onChange}
        onError={onError}
        onUnavailable={onError}
      />
    )

    try {
      const { container, rerender } = render(editor(false))
      await waitFor(() => expect(container.querySelector('[data-cap-editable]')).not.toBeNull())
      const content = container.querySelector('[data-cap-editable]')
      expect(highlights.has('capricorn-spelling-error')).toBe(false)

      rerender(editor(true))
      await waitFor(
        () => {
          const ranges = [...(highlights.get('capricorn-spelling-error') ?? [])]
          expect(ranges).toHaveLength(1)
          const range = ranges[0]
          expect(
            range.startContainer.textContent?.slice(range.startOffset, range.endOffset),
          ).toBe('sentense')
        },
        { timeout: 4000 },
      )

      rerender(editor(false))
      await waitFor(() => expect(highlights.has('capricorn-spelling-error')).toBe(false))
      expect(container.querySelector('[data-cap-editable]')).toBe(content)
      expect(ref.current?.getMarkdown()).toBe(initialMarkdown)
      expect(onChange).not.toHaveBeenCalled()
      expect(onError).not.toHaveBeenCalled()
    } finally {
      cleanup()
      if (css) Object.defineProperty(window, 'CSS', css)
      else Reflect.deleteProperty(window, 'CSS')
      if (highlight) Object.defineProperty(window, 'Highlight', highlight)
      else Reflect.deleteProperty(window, 'Highlight')
    }
  })

  it('localizes select-all hints through host settings without dirtying or remounting the editor', async () => {
    const translations = createInstance()
    await translations.init({
      lng: 'cn',
      resources: { cn: { translation: zhCNLocale } },
    })
    const localization: CapricornLocalizationAdapter = {
      getLocale: () => translations.language,
      translate: ({ defaultValue, key, values }) =>
        translations.t(`capricorn.${key}`, { defaultValue, ...values }),
    }
    const onEditorChange = vi.fn()
    const onChange = vi.fn()
    const onError = vi.fn()
    const original = '| A | B |\n| --- | --- |\n| value |  |\n\nafter'
    const { container } = render(
      <CapricornEditor
        active
        initialMarkdown={original}
        onEditorChange={onEditorChange}
        onChange={onChange}
        onError={onError}
        onUnavailable={onError}
        options={{
          localization,
          keybindingConfiguration: createCapricornKeybindingConfiguration({}, true),
          virtualize: CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS,
        }}
      />,
    )
    await waitFor(() =>
      expect(onEditorChange.mock.calls.filter(([adapter]) => adapter !== null)).toHaveLength(1),
    )
    const adapter = onEditorChange.mock.calls.find(
      ([value]) => value,
    )?.[0] as CapricornRuntimeAdapter
    const root = container.querySelector('[data-cap-content]')
    const input = getCapricornRuntimeInput(container)!
    expect(input).not.toBeNull()
    await act(async () => adapter.focus())
    onChange.mockClear()
    const isMac = /Mac/.test(navigator.platform)
    const shortcut = isMac ? '⌘A' : 'Ctrl+A'
    for (const expected of [`再按 ${shortcut} 全选表格`, `再按 ${shortcut} 全选全文`, null]) {
      await act(async () => {
        fireEvent.keyDown(input, {
          key: 'a',
          code: 'KeyA',
          keyCode: 65,
          metaKey: isMac,
          ctrlKey: !isMac,
        })
        fireEvent.keyUp(input, { key: 'a', code: 'KeyA' })
      })
      await waitFor(() =>
        expect(container.querySelector('.capricorn-select-all-hint')?.textContent ?? null).toBe(
          expected,
        ),
      )
      expect(document.activeElement).toBe(input)
      expect(container.querySelector('[data-cap-content]')).toBe(root)
      expect(adapter.getMarkdown()).toBe(original)
      expect(adapter.getUiState().canUndo).toBe(false)
    }
    expect(onEditorChange.mock.calls.filter(([value]) => value !== null)).toHaveLength(1)
    expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ documentChanged: true }))
    expect(onError).not.toHaveBeenCalled()
  })

  it('publishes a row duplication from the localized table menu through the host change callback', async () => {
    const translations = createInstance()
    await translations.init({
      lng: 'cn',
      resources: { cn: { translation: zhCNLocale } },
    })
    const localization: CapricornLocalizationAdapter = {
      getDirection: () => (translations.dir() === 'rtl' ? 'rtl' : 'ltr'),
      getLocale: () => translations.resolvedLanguage || translations.language || 'en',
      subscribe(listener) {
        translations.on('languageChanged', listener)
        return () => translations.off('languageChanged', listener)
      },
      translate: ({ defaultValue, key, values }) =>
        translations.t(`capricorn.${key}`, { defaultValue, ...values }),
    }
    const ref = createRef<CapricornEditorHandle>()
    const onEditorChange = vi.fn()
    const snapshots: string[] = []
    const onChange = vi.fn((event?: CapricornEditorChangeEvent) => {
      if (event?.documentChanged) snapshots.push(ref.current!.getMarkdown())
    })
    const onError = vi.fn()
    const original = 'Before\n\n| A | B |\n| --- | --- |\n| One | Two |\n\nAfter'
    const expected = original.replace('| One | Two |', '| One | Two |\n| One | Two |')
    const { container } = render(
      <CapricornEditor
        ref={ref}
        active
        initialMarkdown={original}
        onEditorChange={onEditorChange}
        onChange={onChange}
        onError={onError}
        onUnavailable={onError}
        options={{
          localization,
          virtualize: { enable: false },
          getScrollableContainer: () => window,
        }}
      />,
    )
    await waitFor(() =>
      expect(container.querySelectorAll('[role="row"][data-markdown-table]')).toHaveLength(2),
    )
    const surface = container.querySelector<HTMLElement>('[data-cap-content]')!
    const root = container.querySelector<HTMLElement>('[data-cap-editable]')!
    const rows = [...root.querySelectorAll<HTMLElement>('[role="row"][data-markdown-table]')]
    // Supply the layout missing from the DOM runner; the menu and command use
    // the installed runtime through CapricornEditor's production loader.
    surface.getBoundingClientRect = () => new DOMRect(60, 40, 700, 550)
    root.getBoundingClientRect = () => new DOMRect(80, 60, 640, 500)
    rows.forEach((row, index) => {
      row.getBoundingClientRect = () => new DOMRect(100, 140 + index * 36, 400, 36)
      const cells = [...row.querySelectorAll<HTMLElement>('[role="cell"], [role="columnheader"]')]
      cells.forEach((cell, column) => {
        cell.getBoundingClientRect = () =>
          new DOMRect(100 + column * 200, 140 + index * 36, 200, 36)
      })
    })
    snapshots.splice(0)
    onChange.mockClear()
    await act(async () => {
      fireEvent.contextMenu(rows[1].querySelector('[role="cell"]')!, {
        clientX: 180,
        clientY: 180,
      })
    })
    const menu = await within(container).findByRole('menu', { name: '表格操作' })
    const duplicate = within(menu).getByRole('menuitem', { name: '复制当前行' })
    expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ documentChanged: true }))
    await act(async () => fireEvent.click(duplicate))
    await waitFor(() => expect(snapshots).toContain(expected))
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ documentChanged: true }))
    expect(ref.current!.getMarkdown()).toBe(expected)
    expect(container.querySelectorAll('[role="row"][data-markdown-table]')).toHaveLength(3)
    expect(container.querySelector('[data-cap-content]')).toBe(surface)
    expect(onEditorChange.mock.calls.filter(([value]) => value !== null)).toHaveLength(1)
    expect(onError).not.toHaveBeenCalled()
  })

  it('opens the localized block conversion menu through the host keymap and preserves undo', async () => {
    const translations = createInstance()
    await translations.init({
      lng: 'cn',
      resources: { cn: { translation: zhCNLocale } },
    })
    const onEditorChange = vi.fn()
    const onError = vi.fn()
    const { container } = render(
      <CapricornEditor
        active
        initialMarkdown='正文内容'
        onEditorChange={onEditorChange}
        onChange={vi.fn()}
        onError={onError}
        onUnavailable={onError}
        options={{
          localization: {
            getLocale: () => translations.language,
            translate: ({ defaultValue, key, values }) =>
              translations.t(`capricorn.${key}`, { defaultValue, ...values }),
          },
          keybindingConfiguration: createCapricornKeybindingConfiguration(
            editorKeymap(getDefaultKeybindings(keybindingPlatform())),
            true,
          ),
        }}
      />,
    )
    await waitFor(() => expect(getCapricornRuntimeInput(container)).not.toBeNull())
    const adapter = onEditorChange.mock.calls.find(
      ([value]) => value,
    )?.[0] as CapricornRuntimeAdapter
    await act(async () => adapter.focus())
    const input = getCapricornRuntimeInput(container)!
    const isMac = /Mac/.test(navigator.platform)
    await act(async () => {
      fireEvent.keyDown(input, {
        key: 'x',
        code: 'KeyX',
        keyCode: 88,
        metaKey: isMac,
        ctrlKey: !isMac,
        shiftKey: true,
      })
    })
    expect(
      await within(document.body).findByRole('combobox', { name: '搜索节点类型…' }),
    ).toBeTruthy()
    expect(adapter.getMarkdown()).toBe('正文内容')
    expect(adapter.getUiState().canUndo).toBe(false)
    await act(async () => {
      fireEvent.click(within(document.body).getByRole('option', { name: '二级标题' }))
    })
    expect(adapter.getMarkdown()).toBe('## 正文内容')
    expect(within(document.body).queryByRole('combobox', { name: '搜索节点类型…' })).toBeNull()
    await act(async () => adapter.commands.undo())
    expect(adapter.getMarkdown()).toBe('正文内容')
    expect(onError).not.toHaveBeenCalled()
  })

  it('switches edit and preview in place, keeping content and undo while blocking preview edits', async () => {
    const ref = createRef<CapricornEditorHandle>()
    const onChange = vi.fn()
    const onError = vi.fn()
    const onUnavailable = vi.fn()
    const onEditorChange = vi.fn()
    const props = {
      ref,
      active: true,
      initialMarkdown: '# Heading\n\n- [ ] Task',
      onChange,
      onError,
      onUnavailable,
      onEditorChange,
    }
    const { container, rerender } = render(
      <CapricornEditor {...props} options={{ mode: 'edit' }} />,
    )
    await waitFor(() => expect(onEditorChange).toHaveBeenCalled())
    const adapter = onEditorChange.mock.calls[0][0] as CapricornRuntimeAdapter
    const root = container.querySelector('[data-cap-content]')!
    await act(async () => adapter.commands.setBlockType('heading-2'))
    const edited = ref.current!.getMarkdown()
    expect(edited).toContain('## Heading')
    expect(adapter.getUiState().canUndo).toBe(true)
    onChange.mockClear()

    await act(async () => rerender(<CapricornEditor {...props} options={{ mode: 'preview' }} />))
    await waitFor(() => expect(root.getAttribute('data-cap-mode')).toBe('preview'))
    expect(adapter.getUiState().readOnly).toBe(true)
    expect(container.querySelector<HTMLInputElement>('input[type="checkbox"]')?.disabled).toBe(true)
    await act(async () => {
      adapter.commands.setBlockType('heading-3')
      fireEvent.click(container.querySelector('input[type="checkbox"]')!)
    })
    expect(ref.current!.getMarkdown()).toBe(edited)
    expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ documentChanged: true }))

    await act(async () => rerender(<CapricornEditor {...props} options={{ mode: 'edit' }} />))
    await waitFor(() => expect(root.getAttribute('data-cap-mode')).toBe('edit'))
    expect(adapter.getUiState().readOnly).toBe(false)
    expect(container.querySelector('[data-cap-content]')).toBe(root)
    expect(onEditorChange.mock.calls.filter(([editor]) => editor !== null)).toHaveLength(1)
    expect(ref.current!.getMarkdown()).toBe(edited)
    await act(async () => adapter.commands.undo())
    expect(ref.current!.getMarkdown()).toContain('# Heading')
    expect(ref.current!.getMarkdown()).not.toContain('## Heading')
    expect(onError).not.toHaveBeenCalled()
    expect(onUnavailable).not.toHaveBeenCalled()
  })

  it('releases the old root before remounting into the same host', async () => {
    const errors = vi.spyOn(console, 'error')
    const onError = vi.fn()
    const surface = (hidden: boolean, markdown: string) => (
      <StrictMode>
        <Activity mode={hidden ? 'hidden' : 'visible'}>
          <CapricornEditor
            active
            editorId='reused-host'
            initialMarkdown={markdown}
            onChange={vi.fn()}
            onError={onError}
            onUnavailable={onError}
            options={{ virtualize: { enable: false } }}
          />
        </Activity>
      </StrictMode>
    )
    try {
      const view = render(surface(false, 'First document'))
      await waitFor(() => expect(view.container.textContent).toContain('First document'))
      const host = view.container.querySelector<HTMLElement>('#reused-host')!
      const firstInput = getCapricornRuntimeInput(host)
      expect(firstInput).not.toBeNull()
      view.rerender(surface(true, 'First document'))
      view.rerender(surface(false, 'Next document'))
      await waitFor(() => expect(view.container.textContent).toContain('Next document'))
      expect(view.container.querySelector('#reused-host')).toBe(host)
      expect(firstInput!.isConnected).toBe(false)
      expect(view.container.textContent).not.toContain('First document')
      const nextInput = getCapricornRuntimeInput(host)
      expect(nextInput).not.toBeNull()
      expect(document.activeElement).toBe(nextInput)
      await act(async () => view.unmount())
      expect(nextInput!.isConnected).toBe(false)
      expect(onError).not.toHaveBeenCalled()
      expect(errors.mock.calls.map(([message]) => String(message)).join('\n')).not.toMatch(
        /synchronously unmount|flushSync was called|already been passed to createRoot/,
      )
    } finally {
      errors.mockRestore()
    }
  })

  it('opens directly in preview without stealing focus and accepts external content', async () => {
    const externalInput = document.createElement('input')
    document.body.append(externalInput)
    externalInput.focus()
    const ref = createRef<CapricornEditorHandle>()
    const onChange = vi.fn()
    const onError = vi.fn()
    const handleLinkClick = vi.fn()
    const { container, unmount } = render(
      <CapricornEditor
        ref={ref}
        active
        initialMarkdown='# Preview\n\n[Link](https://example.com)'
        onChange={onChange}
        onError={onError}
        onUnavailable={onError}
        options={{ mode: 'preview', handleLinkClick }}
      />,
    )
    await waitFor(() => expect(container.querySelector('[data-cap-mode="preview"]')).not.toBeNull())
    expect(document.activeElement).toBe(externalInput)
    await act(async () =>
      fireEvent.click(container.querySelector('a[href="https://example.com"]')!),
    )
    expect(handleLinkClick).toHaveBeenCalledWith('https://example.com')
    await act(async () =>
      fireEvent.keyDown(container.querySelector('a[href="https://example.com"]')!, {
        key: 'Enter',
      }),
    )
    expect(handleLinkClick).toHaveBeenCalledTimes(2)
    await act(async () => ref.current!.setMarkdown('# External update'))
    expect(container.textContent).toContain('External update')
    expect(ref.current!.getMarkdown()).toBe('# External update')
    expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ documentChanged: true }))
    expect(onError).not.toHaveBeenCalled()
    await act(async () => unmount())
    externalInput.remove()
  })

  it.each([
    {
      name: 'inline badge',
      markdown:
        '[![GitHub Repo stars](https://img.shields.io/github/stars/drl990114/MarkFlowy)](https://github.com/drl990114/MarkFlowy)',
      direct: false,
    },
    {
      name: 'reference badge',
      markdown:
        '[![App Version][VERSION-BADGE]][RELEASE]\n\n[VERSION-BADGE]: https://img.shields.io/github/v/release/drl990114/MarkFlowy\n[RELEASE]: https://github.com/drl990114/MarkFlowy',
      direct: false,
    },
    {
      name: 'badge in HTML wrapper',
      markdown:
        '<div align="center">\n\n<u>[![GitHub Repo stars](https://img.shields.io/github/stars/drl990114/MarkFlowy)](https://github.com/drl990114/MarkFlowy)</u>\n<br/>\n</div>',
      direct: false,
    },
    {
      name: 'badge in HTML live preview',
      markdown:
        '<details open>\n<summary>Badges</summary>\n\n[![GitHub Repo stars](https://img.shields.io/github/stars/drl990114/MarkFlowy)](https://github.com/drl990114/MarkFlowy)\n\n</details>',
      direct: true,
    },
  ])('prevents WebView navigation for $name in edit mode', async ({ markdown, direct }) => {
    const handleLinkClick = vi.fn()
    const onError = vi.fn()
    const onChange = vi.fn()
    const ref = createRef<CapricornEditorHandle>()
    const { container } = render(
      <CapricornEditor
        ref={ref}
        active
        initialMarkdown={markdown}
        onChange={onChange}
        onError={onError}
        onUnavailable={onError}
        options={{ mode: 'edit', handleLinkClick, virtualize: { enable: false } }}
      />,
    )
    // HTML live preview debounces rendering and lazily loads DOMPurify. Its
    // first render can exceed waitFor's default 1s deadline on a busy CI runner.
    const badge = await waitFor(
      () => {
        const image = container.querySelector('a[href="https://github.com/drl990114/MarkFlowy"] img')
        expect(image).not.toBeNull()
        return image!
      },
      { container, timeout: 3000 },
    )
    const plainClick = new MouseEvent('click', { bubbles: true, cancelable: true })
    await act(async () => fireEvent(badge, plainClick))
    expect(plainClick.defaultPrevented).toBe(true)
    expect(handleLinkClick).toHaveBeenCalledTimes(direct ? 1 : 0)
    for (const event of [
      new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }),
      new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true }),
      new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }),
    ]) {
      handleLinkClick.mockClear()
      await act(async () => fireEvent(badge, event))
      expect(event.defaultPrevented).toBe(true)
      expect(handleLinkClick).toHaveBeenCalledExactlyOnceWith(
        'https://github.com/drl990114/MarkFlowy',
      )
    }
    expect(ref.current!.getMarkdown()).toBe(markdown)
    expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ documentChanged: true }))
    expect(onError).not.toHaveBeenCalled()
  })

  it('keeps ordinary links editable through the navigation guard', async () => {
    const markdown = '[Documentation](./my notes/中文.md)'
    const handleLinkClick = vi.fn()
    const onError = vi.fn()
    const ref = createRef<CapricornEditorHandle>()
    const { container } = render(
      <CapricornEditor
        ref={ref}
        active
        initialMarkdown={markdown}
        onChange={vi.fn()}
        onError={onError}
        onUnavailable={onError}
        options={{ handleLinkClick, linkEditMode: 'markdown', virtualize: { enable: false } }}
      />,
    )
    const link = await waitFor(() => {
      const anchor = container.querySelector('a')
      expect(anchor).not.toBeNull()
      return anchor!
    })
    await act(async () => fireEvent.click(link))
    await waitFor(() =>
      expect(container.querySelector('[data-cap-inline-source] .cm-content')).not.toBeNull(),
    )
    expect(handleLinkClick).not.toHaveBeenCalled()
    expect(ref.current!.getMarkdown()).toBe(markdown)
    expect(onError).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    'applies placeholder settings to the installed package (strict=%s)',
    async (strict) => {
      await loadCapricornRuntimeFactory()
      const ref = createRef<CapricornEditorHandle>()
      const onChange = vi.fn()
      const onEditorChange = vi.fn()
      const onError = vi.fn()
      const onUnavailable = vi.fn()
      const localization = {
        translate: ({ key, defaultValue }: { key: string; defaultValue: string }) =>
          key === 'placeholder.default' ? zhCNLocale.capricorn.placeholder.default : defaultValue,
      }
      const element = (enabled: boolean, placeholder?: string) => {
        const editor = (
          <CapricornEditor
            ref={ref}
            active
            initialMarkdown=''
            onChange={onChange}
            onEditorChange={onEditorChange}
            onError={onError}
            onUnavailable={onUnavailable}
            options={{
              placeholder: { enabled, placeholder },
              localization,
              virtualize: CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS,
            }}
          />
        )
        return strict ? <StrictMode>{editor}</StrictMode> : editor
      }
      const { container, rerender, unmount } = render(element(false))
      await waitFor(() =>
        expect(onEditorChange.mock.calls.filter(([adapter]) => adapter !== null)).toHaveLength(1),
      )
      const root = container.querySelector('[data-cap-content]')
      expect(root).not.toBeNull()
      expect(container.querySelector('[data-cap-placeholder]')).toBeNull()
      await act(async () => rerender(element(true)))
      await waitFor(() =>
        expect(
          container.querySelector('[data-cap-placeholder]')?.getAttribute('data-placeholder'),
        ).toBe('输入 / 使用命令'),
      )
      await act(async () => rerender(element(true, 'Custom hint')))
      await waitFor(() =>
        expect(
          container.querySelector('[data-cap-placeholder]')?.getAttribute('data-placeholder'),
        ).toBe('Custom hint'),
      )
      await act(async () => rerender(element(false)))
      await waitFor(() => expect(container.querySelector('[data-cap-placeholder]')).toBeNull())
      expect(container.querySelector('[data-cap-content]')).toBe(root)
      expect(ref.current?.getMarkdown()).toBe('')
      expect(onEditorChange.mock.calls.filter(([adapter]) => adapter !== null)).toHaveLength(1)
      expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ documentChanged: true }))
      await act(async () => rerender(element(true)))
      await act(async () => ref.current?.setMarkdown('Hello'))
      await waitFor(() => expect(container.querySelector('[data-cap-placeholder]')).toBeNull())
      await act(async () => ref.current?.setMarkdown(''))
      await waitFor(() =>
        expect(
          container.querySelector('[data-cap-placeholder]')?.getAttribute('data-placeholder'),
        ).toBe('输入 / 使用命令'),
      )
      expect(onError).not.toHaveBeenCalled()
      expect(onUnavailable).not.toHaveBeenCalled()
      await act(async () => unmount())
      expect(onEditorChange).toHaveBeenLastCalledWith(null)
    },
  )

  it('reflows content-based table columns when the host widens and shrinks without changing the document or session', async () => {
    const markdown =
      '| Name | Description |\n| --- | --- |\n| A | A much longer description for this entry |\n| B | Short |'
    const onChange = vi.fn()
    const onError = vi.fn()
    const onEditorChange = vi.fn<(editor: CapricornRuntimeAdapter | null) => void>()
    const editor = (
      <CapricornEditor
        active={false}
        visible
        initialMarkdown={markdown}
        onChange={onChange}
        onError={onError}
        onUnavailable={onError}
        onEditorChange={onEditorChange}
        options={{ virtualize: { enable: false } }}
      />
    )
    const withLayout = (fullWidth: boolean) => (
      <ThemeProvider theme={desktopLightTheme}>
        <EditorWrapper
          $editorViewType={EditorViewType.WYSIWYG}
          $fileType='markdown'
          $contentWidth={fullWidth ? '100%' : '760px'}
          $rootLineHeight='1.7'
          $visible
        >
          {editor}
        </EditorWrapper>
      </ThemeProvider>
    )
    const { container, rerender, unmount } = render(withLayout(false))
    await waitFor(() =>
      expect(container.querySelectorAll('[role="row"][data-markdown-table]')).toHaveLength(3),
    )
    const runtime = onEditorChange.mock.calls.find(([adapter]) => adapter)![0]!
    const runtimeHost = container.querySelector<HTMLElement>('[data-mf-capricorn-runtime]')!
    // Fixed table columns must not become the grid item's automatic minimum:
    // the host needs to shrink before the runtime can measure its new width.
    expect(Number.parseFloat(getComputedStyle(runtimeHost).minWidth)).toBe(0)
    const content = container.querySelector<HTMLElement>('[data-cap-content]')!
    const root = container.querySelector<HTMLElement>('[data-cap-editable]')!
    const rows = [...root.querySelectorAll<HTMLElement>('[role="row"][data-markdown-table]')]
    let hostWidth = 640
    // Happy DOM has no layout or Canvas text metrics. Exercise the real
    // runtime observer with local geometry, retaining the host's actual CSS.
    const geometry = [
      vi.spyOn(root, 'clientWidth', 'get').mockImplementation(() => hostWidth),
      ...rows.map((row) =>
        vi.spyOn(row, 'getClientRects').mockImplementation(() => {
          const rect = new DOMRect(0, 0, hostWidth, 40)
          return Object.assign([rect], { item: (index: number) => (index === 0 ? rect : null) })
        }),
      ),
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        font: '16px sans-serif',
        measureText: (text: string) => ({ width: [...text].length * 8 }),
      } as CanvasRenderingContext2D),
    ]
    const columns = () => rows[0].style.getPropertyValue('--cap-table-columns')
    const widths = () => columns().trim().split(/\s+/).map(Number.parseFloat)
    try {
      act(() => window.dispatchEvent(new Event('resize')))
      await waitFor(() => {
        expect(widths()).toHaveLength(2)
        expect(widths()[0]).toBeGreaterThan(0)
        expect(widths()[1]).toBeGreaterThan(widths()[0])
      })
      const initialColumns = columns()
      expect(getComputedStyle(rows[0]).gridTemplateColumns).toBe(initialColumns)
      expect(
        rows.every((row) => row.style.getPropertyValue('--cap-table-columns') === initialColumns),
      ).toBe(true)
      const padding =
        Number.parseFloat(getComputedStyle(root).paddingLeft) +
        Number.parseFloat(getComputedStyle(root).paddingRight)
      expect(padding).toBe(2 * 70)
      expect(Number.parseFloat(rows[0].style.getPropertyValue('--cap-table-width'))).toBeCloseTo(
        hostWidth - padding,
      )
      expect(runtime.getUiState().canUndo).toBe(false)

      hostWidth = 1000
      rerender(withLayout(true))
      act(() => window.dispatchEvent(new Event('resize')))
      await waitFor(() => {
        expect(columns()).not.toBe(initialColumns)
        expect(Number.parseFloat(rows[0].style.getPropertyValue('--cap-table-width'))).toBeCloseTo(
          hostWidth - padding,
        )
      })
      expect(widths()[1]).toBeGreaterThan(widths()[0])
      expect(getComputedStyle(rows[0]).gridTemplateColumns).toBe(columns())
      expect(
        rows.every((row) => row.style.getPropertyValue('--cap-table-columns') === columns()),
      ).toBe(true)
      hostWidth = 640
      rerender(withLayout(false))
      act(() => window.dispatchEvent(new Event('resize')))
      await waitFor(() => expect(columns()).toBe(initialColumns))
      expect(Number.parseFloat(rows[0].style.getPropertyValue('--cap-table-width'))).toBeCloseTo(
        hostWidth - padding,
      )
      expect(container.querySelector('[data-cap-content]')).toBe(content)
      expect(container.querySelector('[data-cap-editable]')).toBe(root)
      expect(onEditorChange.mock.calls.filter(([adapter]) => adapter !== null)).toHaveLength(1)
      expect(runtime.getMarkdown()).toBe(markdown)
      expect(runtime.getUiState()).toMatchObject({ canUndo: false, canRedo: false })
      expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ documentChanged: true }))
      expect(onError).not.toHaveBeenCalled()
    } finally {
      await act(async () => unmount())
      geometry.forEach((mock) => mock.mockRestore())
    }
  })

  it.each([false, true])('updates the reading width without remounting (strict=%s)', async (strict) => {
    await loadCapricornRuntimeFactory()
    const onError = vi.fn()
    const onUnavailable = vi.fn()
    const onEditorChange = vi.fn()
    const onChange = vi.fn()
    const ref = createRef<CapricornEditorHandle>()
    const editor = (
      <CapricornEditor
        ref={ref}
        active
        initialMarkdown='# Published host'
        onChange={onChange}
        onError={onError}
        onUnavailable={onUnavailable}
        onEditorChange={onEditorChange}
        options={{ virtualize: CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS }}
      />
    )
    const withLayout = (mode: EditorWidthMode, fixedWidth: number, themeWidth: string) => {
      const layout = (
        <ThemeProvider theme={desktopLightTheme}>
          <div style={{ '--mf-theme-editor-content-width': themeWidth } as CSSProperties}>
            <EditorWrapper
              $editorViewType={EditorViewType.WYSIWYG}
              $fileType='markdown'
              $contentWidth={getEditorContentWidth({ editor_width_mode: mode, editor_fixed_width: fixedWidth })}
              $rootLineHeight='1.7'
              $visible
            >
              {editor}
            </EditorWrapper>
          </div>
        </ThemeProvider>
      )
      return strict ? <StrictMode>{layout}</StrictMode> : layout
    }
    const { container, rerender, unmount } = render(withLayout('fixed', 760, '1200px'))
    await waitFor(() => {
      expect(onError).not.toHaveBeenCalled()
      expect(onUnavailable).not.toHaveBeenCalled()
      expect(container.querySelector('[data-cap-content]')).not.toBeNull()
    })
    await act(async () => ref.current?.waitForResources())
    const content = container.querySelector<HTMLElement>('[data-cap-content]')!
    const inlinePadding = getComputedStyle(content).getPropertyValue('--cap-editor-inline-padding')
    expect(getComputedStyle(content).getPropertyValue('--cap-editor-content-width')).toBe('760px')
    for (const [mode, themeWidth, expected] of [
      ['fixed', '1200px', '813px'],
      ['fixed', '760px', '813px'],
      ['theme', '760px', '760px'],
      ['theme', '1200px', '1200px'],
      ['full', '1200px', '100%'],
      ['fixed', '1200px', '813px'],
    ] as const) {
      rerender(withLayout(mode, 813, themeWidth))
      expect(container.querySelector('[data-cap-content]')).toBe(content)
      expect(getComputedStyle(content).getPropertyValue('--cap-editor-content-width')).toBe(expected)
      expect(getComputedStyle(content).getPropertyValue('--cap-editor-inline-padding')).toBe(
        inlinePadding,
      )
    }
    expect(ref.current?.getMarkdown()).toBe('# Published host')
    expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ documentChanged: true }))
    expect(onEditorChange.mock.calls.filter(([adapter]) => adapter !== null)).toHaveLength(1)
    await act(async () => unmount())
    expect(onEditorChange).toHaveBeenLastCalledWith(null)
  })
})
