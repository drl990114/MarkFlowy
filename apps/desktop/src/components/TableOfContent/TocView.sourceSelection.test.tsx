// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useImperativeHandle, useState, type ReactNode, type Ref } from 'react'
import type { MfCodemirrorView } from 'rme'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EditorViewType } from '@/constants/editorViewType'
import { TocView } from './TocView'

const harness = vi.hoisted(() => ({
  commands: new Map<string, () => void>(),
  editorState: { activeId: 'file' as string | undefined },
  viewState: { editorViewTypeMap: new Map<string, string>() },
  fileState: { fileTypeConfigMap: new Map([['file', { type: 'markdown' }]]) },
  sourceViews: new Map<string, unknown>(),
  sourceListeners: new Set<() => void>(),
  extractMatches: vi.fn(),
  headingClicks: [] as { id: string; onClick?: () => void }[],
}))

vi.mock('@/commands', () => ({
  commandRegistry: {
    registerCommand: ({ id, handler }: { id: string; handler: () => void }) => {
      harness.commands.set(id, handler)
      return { dispose: () => harness.commands.delete(id) }
    },
    execute: (id: string) => harness.commands.get(id)?.(),
  },
}))
vi.mock('@/stores', () => ({
  useEditorStore: Object.assign(
    (selector: (state: typeof harness.editorState) => unknown) => selector(harness.editorState),
    { getState: () => harness.editorState },
  ),
}))
vi.mock('@/stores/useEditorViewTypeStore', () => ({
  default: Object.assign(
    (selector: (state: typeof harness.viewState) => unknown) => selector(harness.viewState),
    { getState: () => harness.viewState },
  ),
}))
vi.mock('@/stores/useFileTypeConfigStore', () => ({
  default: Object.assign(
    (selector: (state: typeof harness.fileState) => unknown) => selector(harness.fileState),
    { getState: () => harness.fileState },
  ),
}))
vi.mock('../EditorArea/sourceCodeEditorRegistry', () => ({
  sourceCodeCodemirrorViewMap: harness.sourceViews,
  subscribeSourceCodeEditors: (listener: () => void) => {
    harness.sourceListeners.add(listener)
    return () => harness.sourceListeners.delete(listener)
  },
}))
vi.mock('../EditorArea/rmeRuntime', () => ({
  getLoadedRmeRuntime: () => ({
    extractMatches: harness.extractMatches,
    analyzeHeadingNumbering: () => ({ complete: false, entries: [] }),
  }),
}))
vi.mock('../EditorArea/capricornEditorRegistry', () => ({
  getCapricornEditor: () => undefined,
  subscribeCapricornEditors: () => () => {},
}))
vi.mock('../SideBar/SideBarHeader', () => ({
  default: ({ actions }: { actions: ReactNode }) => <>{actions}</>,
}))
vi.mock('../SideBar/DockPanelMenu', () => ({ DockPanelMenu: () => null }))
vi.mock('./styles', () => ({ TocViewContainer: ({ children }: { children: ReactNode }) => <div>{children}</div> }))
vi.mock('@/i18n', () => {
  const t = (key: string) => key
  return { t, useTranslation: () => ({ t }) }
})
vi.mock('@markflowy/interface', () => ({
  TableOfContents: ({ ref, activeId }: { ref: Ref<unknown>; activeId?: string }) => {
    const [headings, setHeadings] = useState<{ id: string }[]>([])
    useImperativeHandle(ref, () => ({
      refreshByHeadings: ({ newHeadings }: { newHeadings: { id: string; onClick?: () => void }[] }) => {
        harness.headingClicks = newHeadings
        setHeadings(newHeadings)
      },
    }))
    return <output data-testid='active-heading' data-heading-count={headings.length}>{activeId}</output>
  },
}))

const documentText = '# Alpha\nalpha paragraph\n\n## Beta\nbeta paragraph\n\n## Gamma\ngamma paragraph'
const beta = documentText.indexOf('## Beta')
const gamma = documentText.indexOf('## Gamma')
const natives: EditorView[] = []
const nativeScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')

function createSource(doc = documentText) {
  const pane = document.createElement('div')
  pane.dataset.editorId = 'file'
  pane.dataset.editorActive = 'true'
  const viewport = document.createElement('div')
  viewport.dataset.overlayscrollbarsViewport = ''
  pane.append(viewport)
  document.body.append(pane)
  // All sections share a viewport: the caret must be able to change the active
  // heading without any browser layout or scrolling being required.
  vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -100, 600, 1000))
  const native = new EditorView({ state: EditorState.create({ doc }), parent: viewport })
  natives.push(native)
  const source = { cm: native, isDestroyed: false } as unknown as MfCodemirrorView
  return { native, source, pane, viewport }
}

function publishSource(source: MfCodemirrorView) {
  harness.sourceViews.set('file', source)
  harness.sourceListeners.forEach((listener) => listener())
}

function flushFrame() {
  act(() => vi.advanceTimersByTime(32))
}

function mountSource() {
  const editor = createSource()
  publishSource(editor.source)
  const rendered = render(<TocView />)
  act(() => vi.advanceTimersByTime(350))
  flushFrame()
  expect(rendered.getByTestId('active-heading').getAttribute('data-heading-count')).toBe('3')
  act(() => editor.native.focus())
  flushFrame()
  return { ...editor, ...rendered }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(),
  })
  harness.viewState.editorViewTypeMap.set('file', EditorViewType.SOURCECODE)
  harness.extractMatches.mockImplementation((view: EditorView) => {
    const text = view.state.doc.toString()
    return Array.from(text.matchAll(/^(#{1,6}) .+$/gm), (match) => ({
      type: `ATXHeading${match[1].length}`,
      from: match.index,
      value: match[0],
    }))
  })
})

afterEach(() => {
  cleanup()
  natives.splice(0).forEach((native) => native.destroy())
  harness.commands.clear()
  harness.sourceViews.clear()
  harness.sourceListeners.clear()
  harness.editorState.activeId = 'file'
  harness.viewState.editorViewTypeMap.clear()
  harness.extractMatches.mockReset()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  if (nativeScrollIntoView) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', nativeScrollIntoView)
  else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
  document.body.replaceChildren()
})

describe('Source Code outline selection tracking', () => {
  it('shares the initial source scan across registration, activation and selection-only refreshes', () => {
    const { native, getByTestId } = mountSource()
    const refresh = () => act(() => {
      harness.commands.get('app:toc_refresh')?.()
      vi.advanceTimersByTime(32)
    })
    expect(harness.extractMatches).toHaveBeenCalledOnce()
    refresh()
    act(() => native.dispatch({ selection: { anchor: 3 } }))
    refresh()
    expect(harness.extractMatches).toHaveBeenCalledOnce()
    act(() => native.dispatch({ changes: { from: 0, insert: '# Added\n' } }))
    refresh()
    expect(harness.extractMatches).toHaveBeenCalledTimes(2)
    expect(getByTestId('active-heading').getAttribute('data-heading-count')).toBe('4')
  })

  it('retries an empty initial scan when the source parser becomes ready', () => {
    harness.extractMatches.mockReturnValueOnce([])
    const editor = createSource()
    publishSource(editor.source)
    const view = render(<TocView />)
    act(() => vi.advanceTimersByTime(350))
    expect(harness.extractMatches).toHaveBeenCalledOnce()
    act(() => {
      harness.commands.get('app:toc_refresh')?.()
      vi.advanceTimersByTime(32)
    })
    expect(harness.extractMatches).toHaveBeenCalledTimes(2)
    expect(view.getByTestId('active-heading').getAttribute('data-heading-count')).toBe('3')
  })

  it.each(['document', 'mode', 'replacement', 'removed'])('ignores a stale heading after %s ownership changes', (change) => {
    const { native } = mountSource()
    const oldClick = harness.headingClicks[1].onClick!
    const dispatch = vi.spyOn(native, 'dispatch')
    const focus = vi.spyOn(native, 'focus')
    if (change === 'document') harness.editorState.activeId = 'other'
    if (change === 'mode') harness.viewState.editorViewTypeMap.set('file', EditorViewType.PREVIEW)
    if (change === 'replacement') harness.sourceViews.set('file', createSource().source)
    if (change === 'removed') harness.sourceViews.delete('file')
    act(() => oldClick())
    expect(dispatch).not.toHaveBeenCalled()
    expect(focus).not.toHaveBeenCalled()
  })

  it('finds and selects a source heading without rescanning or changing the document', () => {
    const { native } = mountSource()
    harness.extractMatches.mockClear()
    const initial = native.state.doc
    fireEvent.click(screen.getByRole('button', { name: 'sidebar.outline_find_heading' }))
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: 'Gamma' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    act(() => vi.advanceTimersByTime(32))
    expect(native.state.selection.main.head).toBe(gamma)
    expect(native.hasFocus).toBe(true)
    expect(native.state.doc).toBe(initial)
    expect(harness.extractMatches).not.toHaveBeenCalled()
  })

  it.each(['deleted', 'paragraph', 'rescanned'] as const)('rejects a %s cached heading in the same editor', (change) => {
    const { native } = mountSource()
    const click = harness.headingClicks[1].onClick!
    if (change === 'deleted') act(() => native.dispatch({ changes: { from: beta, to: beta + '## Beta\n'.length } }))
    if (change === 'paragraph') act(() => native.dispatch({ changes: { from: beta, insert: 'not a heading ' } }))
    if (change === 'rescanned') {
      act(() => { harness.commands.get('app:toc_refresh')?.(); vi.advanceTimersByTime(32) })
      expect(harness.headingClicks[1].onClick).not.toBe(click)
    }
    const dispatch = vi.spyOn(native, 'dispatch')
    const focus = vi.spyOn(native, 'focus')
    act(() => click())
    expect(dispatch).not.toHaveBeenCalled()
    expect(focus).not.toHaveBeenCalled()
  })

  it('still resolves a shifted and renamed source heading against the current document', () => {
    const { native } = mountSource()
    const click = harness.headingClicks[1].onClick!
    act(() => native.dispatch({ changes: [
      { from: 0, insert: 'intro\n' },
      { from: beta + 3, to: beta + 7, insert: 'Updated' },
    ] }))
    harness.extractMatches.mockClear()
    act(() => click())
    expect(native.state.selection.main.head).toBe(beta + 'intro\n'.length)
    expect(harness.extractMatches).toHaveBeenCalledExactlyOnceWith(native, {
      from: beta + 'intro\n'.length, to: beta + 'intro\n'.length + 1,
    })
  })

  it('still navigates a current source heading and focuses its editor', () => {
    const { native } = mountSource()
    const focus = vi.spyOn(native, 'focus')
    act(() => harness.headingClicks[1].onClick!())
    expect(native.state.selection.main.head).toBe(beta)
    expect(focus).toHaveBeenCalledOnce()
  })

  it('reads source container geometry once and bounds line probes near the end of a long document', () => {
    const doc = Array.from({ length: 200 }, (_, index) => `# Heading ${index}\nparagraph`).join('\n')
    const editor = createSource(doc)
    publishSource(editor.source)
    const rendered = render(<TocView />)
    act(() => vi.advanceTimersByTime(350))
    flushFrame()
    const geometry = vi.spyOn(editor.native.dom, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, -10000, 600, 20000))
    const lineBlock = vi.spyOn(editor.native, 'lineBlockAt')
    geometry.mockClear()
    act(() => {
      editor.viewport.dispatchEvent(new Event('wheel'))
      editor.viewport.dispatchEvent(new Event('scroll'))
    })
    flushFrame()
    expect(rendered.getByTestId('active-heading').textContent).toBe(`heading-${doc.lastIndexOf('# Heading')}`)
    expect(geometry).toHaveBeenCalledTimes(1)
    expect(lineBlock.mock.calls.length).toBeGreaterThan(0)
    expect(lineBlock.mock.calls.length).toBeLessThanOrEqual(10)
  })

  it('follows the focused selection head across sections in one viewport, including reverse selections', () => {
    const { native, getByTestId } = mountSource()
    const active = () => getByTestId('active-heading').textContent
    expect(active()).toBe('heading-0')
    harness.extractMatches.mockClear()

    act(() => native.dispatch({ selection: { anchor: beta + 10 } }))
    flushFrame()
    expect(active()).toBe(`heading-${beta}`)
    act(() => native.dispatch({ selection: { anchor: gamma + 10, head: beta + 11 } }))
    flushFrame()
    expect(active()).toBe(`heading-${beta}`)
    act(() => native.dispatch({ selection: { anchor: beta + 11, head: gamma + 10 } }))
    flushFrame()
    expect(active()).toBe(`heading-${gamma}`)

    const input = document.createElement('input')
    document.body.append(input)
    act(() => {
      input.focus()
      native.dispatch({ selection: { anchor: 3 } })
    })
    flushFrame()
    expect(active()).toBe(`heading-${gamma}`)
    expect(harness.extractMatches).not.toHaveBeenCalled()
  })

  it('keeps the caret heading after automatic scrolling, then follows wheel and touch reading gestures', () => {
    const { native, viewport, getByTestId } = mountSource()
    const active = () => getByTestId('active-heading').textContent

    for (const gesture of ['wheel', 'touchmove']) {
      act(() => native.dispatch({ selection: { anchor: gamma + 10 + (gesture === 'wheel' ? 0 : 1) } }))
      flushFrame()
      act(() => {
        native.scrollDOM.dispatchEvent(new Event('scroll'))
        viewport.dispatchEvent(new Event('scroll'))
      })
      flushFrame()
      expect(active()).toBe(`heading-${gamma}`)

      act(() => {
        viewport.dispatchEvent(new Event(gesture))
        viewport.dispatchEvent(new Event('scroll'))
      })
      flushFrame()
      expect(active()).toBe('heading-0')
    }
  })

  it('maps accumulated edits before cached headings without extracting the outline again', () => {
    const { native, getByTestId } = mountSource()
    const active = () => getByTestId('active-heading').textContent
    harness.extractMatches.mockClear()
    const inserted = 'extra introduction text '.repeat(5)
    act(() => native.dispatch({ changes: { from: 8, insert: inserted }, selection: { anchor: beta + inserted.length - 1 } }))
    flushFrame()
    // This cursor is beyond the old Gamma offset but still before the moved Beta.
    expect(active()).toBe('heading-0')

    act(() => native.dispatch({ changes: { from: 8, to: 28 }, selection: { anchor: beta + inserted.length - 20 + 10 } }))
    flushFrame()
    expect(active()).toBe(`heading-${beta}`)
    act(() => native.dispatch({ selection: { anchor: gamma + inserted.length - 20 + 10 } }))
    flushFrame()
    expect(active()).toBe(`heading-${gamma}`)
    expect(harness.extractMatches).not.toHaveBeenCalled()
  })

  it('detaches a replaced instance and removes its CodeMirror subscription on unmount', () => {
    const first = mountSource()
    act(() => first.native.dispatch({ selection: { anchor: gamma + 10 } }))
    flushFrame()
    expect(first.getByTestId('active-heading').textContent).toBe(`heading-${gamma}`)

    first.pane.dataset.editorActive = 'false'
    const replacement = createSource()
    act(() => publishSource(replacement.source))
    act(() => vi.advanceTimersByTime(350))
    flushFrame()
    act(() => {
      replacement.native.focus()
      replacement.native.dispatch({ selection: { anchor: beta + 10 } })
    })
    flushFrame()
    expect(first.getByTestId('active-heading').textContent).toBe(`heading-${beta}`)
    harness.extractMatches.mockClear()

    act(() => {
      first.native.focus()
      first.native.dispatch({ selection: { anchor: 2 } })
      first.viewport.dispatchEvent(new Event('wheel'))
      first.viewport.dispatchEvent(new Event('scroll'))
    })
    flushFrame()
    expect(first.getByTestId('active-heading').textContent).toBe(`heading-${beta}`)

    expect(first.native.state.facet(EditorView.updateListener)).toHaveLength(0)
    expect(replacement.native.state.facet(EditorView.updateListener)).toHaveLength(2)
    first.unmount()
    // Only the session's position mapping survives panel visibility changes.
    // Selection following is detached, and no outline extraction runs hidden.
    expect(replacement.native.state.facet(EditorView.updateListener)).toHaveLength(1)
    expect(harness.sourceListeners.size).toBe(1)
    act(() => {
      replacement.native.focus()
      replacement.native.dispatch({ selection: { anchor: gamma + 10 } })
    })
    flushFrame()
    expect(harness.extractMatches).not.toHaveBeenCalled()
    act(() => {
      harness.sourceViews.delete('file')
      harness.sourceListeners.forEach((listener) => listener())
    })
    expect(harness.sourceListeners.size).toBe(0)
    expect(replacement.native.state.facet(EditorView.updateListener)).toHaveLength(0)
  })
})
