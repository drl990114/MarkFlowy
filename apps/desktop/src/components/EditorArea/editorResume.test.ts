import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEditorResumeStore, flushEditorResumeStates } from '@/stores/editorResumeStore'
import { bindEditorResume, bindSourceEditorResume } from './editorResume'
import { createCapricornResumeApi } from './capricornResume'
import type { CapricornRuntimeSession } from './capricornRuntimeAdapter'

const cleanups: (() => void)[] = []
beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup())
  document.body.replaceChildren()
  vi.useRealTimers()
})

function surface() {
  const outer = document.createElement('div')
  outer.dataset.editorId = 'test'
  const viewport = document.createElement('div')
  viewport.setAttribute('data-overlayscrollbars-viewport', '')
  const container = document.createElement('div')
  viewport.append(container)
  outer.append(viewport)
  document.body.append(outer)
  return { viewport, container }
}

describe('editor resume lifecycle', () => {
  it('remounts the visible block after virtual height and session keys change, independently of the caret', async () => {
    const { container, viewport } = surface()
    container.innerHTML = `<div data-cap-content><div data-cap-editable data-cap-key="doc">
      <div></div><p data-cap-key="old"></p><div></div>
    </div></div>`
    viewport.getBoundingClientRect = () => new DOMRect(0, 80, 600, 500)
    Object.defineProperty(viewport, 'offsetHeight', { value: 500 })
    container.querySelector('p')!.getBoundingClientRect = () => new DOMRect(0, 69, 600, 40)
    const scroll = vi.fn(async () => {
      viewport.scrollTop = 9000
      return true
    })
    const controller = {
      isVirtualizeActive: true,
      value: {
        document: {
          getPath: (key: string) => key === 'old' ? [310] : undefined,
          getNodeByPath: (path: number[]) => path[0] === 310 ? { key: 'new' } : undefined,
        },
      },
      view: { getPath: (key: string) => key === 'new' ? [305] : undefined },
      virtualizeManager: { workflowToScrollToNode: scroll },
    }
    const resume = createCapricornResumeApi({
      query: (read: (value: typeof controller) => unknown) => read(controller),
    } as unknown as CapricornRuntimeSession)
    const caret = { path: [5, 0], offset: 3 }
    const selection = { kind: 'capricorn' as const, anchor: caret, focus: caret }
    const options = {
      container,
      path: '/virtual.md',
      group: '',
      mode: 'edit',
      isVisible: () => true,
      isComposing: () => false,
      captureSelection: () => selection,
      restoreSelection: vi.fn(),
      subscribeSelection: () => () => {},
      captureViewport: resume.captureViewport,
      restoreViewport: resume.restoreViewport,
    }
    const close = bindEditorResume(options)
    viewport.scrollTop = 11671
    close()
    container.replaceChildren()
    viewport.scrollTop = 0
    const dispose = bindEditorResume(options)
    try {
      await vi.advanceTimersByTimeAsync(100)
      expect(options.restoreSelection).toHaveBeenCalledWith(selection)
      expect(scroll).toHaveBeenCalledWith(305, 11, expect.any(Function))
      expect(viewport.scrollTop).toBe(9000)
    } finally {
      dispose()
    }

    // The file may have been shortened outside the app since the last visit.
    createEditorResumeStore(options.path, '', 'edit').getState().save({
      scrollTop: 320, scrollLeft: 4, viewport: { blockIndex: 999, offset: 11 },
    })
    scroll.mockClear()
    cleanups.push(bindEditorResume(options))
    await vi.advanceTimersByTimeAsync(100)
    expect(scroll).not.toHaveBeenCalled()
    expect(viewport.scrollTop).toBe(320)
    expect(viewport.scrollLeft).toBe(4)
  })

  it('does not replay a stale pixel offset when the virtualizer cancels a jump', async () => {
    const { container, viewport } = surface()
    createEditorResumeStore('/cancel.md', '', 'preview').getState().save({
      scrollTop: 800, scrollLeft: 0, viewport: { blockIndex: 17, offset: -6 },
    })
    const restoreViewport = vi.fn(async () => {
      viewport.scrollTop = 112
      return false
    })
    cleanups.push(bindEditorResume({
      container,
      path: '/cancel.md',
      group: '',
      mode: 'preview',
      isVisible: () => true,
      isComposing: () => false,
      captureSelection: () => undefined,
      restoreSelection: () => {},
      subscribeSelection: () => () => {},
      restoreViewport,
    }))
    await vi.advanceTimersByTimeAsync(100)
    expect(viewport.scrollTop).toBe(112)
    expect(restoreViewport).toHaveBeenCalledOnce()
  })

  it('restores source selection and outer scrolling without adding undo or editing text', async () => {
    const { viewport, container } = surface()
    createEditorResumeStore('/note.md', 'main', 'source')
      .getState()
      .save({
        scrollTop: 350,
        scrollLeft: 12,
        selection: { kind: 'source', anchor: 2, head: 50 },
      })
    const view = new EditorView({
      parent: container,
      state: EditorState.create({ doc: 'hello world' }),
    })
    const dispose = bindSourceEditorResume(view, {
      path: '/note.md',
      group: 'main',
      isVisible: () => true,
    })
    cleanups.push(() => {
      dispose()
      view.destroy()
    })
    await vi.advanceTimersByTimeAsync(40)
    expect(view.state.selection.main).toMatchObject({ anchor: 2, head: 11 })
    expect(view.state.doc.toString()).toBe('hello world')
    expect(viewport.scrollTop).toBe(350)
    expect(viewport.scrollLeft).toBe(12)
  })

  it('flushes the last active position even when the editor becomes hidden before debounce finishes', async () => {
    const { viewport, container } = surface()
    const view = new EditorView({ parent: container, state: EditorState.create({ doc: 'abcdef' }) })
    let visible = true
    const dispose = bindSourceEditorResume(view, {
      path: '/flush.md',
      group: 'main',
      isVisible: () => visible,
    })
    cleanups.push(() => {
      dispose()
      view.destroy()
    })
    await vi.advanceTimersByTimeAsync(40)
    viewport.scrollTop = 123
    view.dispatch({ selection: { anchor: 4 } })
    visible = false
    flushEditorResumeStates()
    expect(createEditorResumeStore('/flush.md', 'main', 'source').getState().resume).toMatchObject({
      scrollTop: 123,
      selection: { anchor: 4, head: 4 },
    })
  })

  it('lets a search navigation already in progress take priority over a saved caret', async () => {
    const { viewport, container } = surface()
    createEditorResumeStore('/target.md', 'main', 'source')
      .getState()
      .save({
        scrollTop: 350,
        scrollLeft: 0,
        selection: { kind: 'source', anchor: 1, head: 1 },
      })
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc: 'search result',
        selection: { anchor: 7, head: 13 },
      }),
    })
    viewport.scrollTop = 90
    const dispose = bindSourceEditorResume(view, {
      path: '/target.md',
      group: 'main',
      isVisible: () => true,
      shouldRestore: () => false,
    })
    cleanups.push(() => {
      dispose()
      view.destroy()
    })
    await vi.advanceTimersByTimeAsync(40)
    expect(view.state.selection.main).toMatchObject({ anchor: 7, head: 13 })
    expect(viewport.scrollTop).toBe(90)
  })

  it('cancels restoration when navigation changes the source selection before the first frame', async () => {
    const { viewport, container } = surface()
    createEditorResumeStore('/navigate.md', 'main', 'source')
      .getState()
      .save({
        scrollTop: 400,
        scrollLeft: 0,
        selection: { kind: 'source', anchor: 1, head: 1 },
      })
    const view = new EditorView({ parent: container, state: EditorState.create({ doc: 'abcdef' }) })
    const dispose = bindSourceEditorResume(view, {
      path: '/navigate.md',
      group: 'main',
      isVisible: () => true,
    })
    cleanups.push(() => {
      dispose()
      view.destroy()
    })
    view.dispatch({ selection: { anchor: 5 } })
    viewport.scrollTop = 80
    viewport.dispatchEvent(new Event('scroll'))
    await vi.advanceTimersByTimeAsync(200)
    expect(view.state.selection.main.anchor).toBe(5)
    expect(viewport.scrollTop).toBe(80)
    expect(
      createEditorResumeStore('/navigate.md', 'main', 'source').getState().resume,
    ).toMatchObject({
      scrollTop: 80,
      selection: { anchor: 5, head: 5 },
    })
  })

  it('never overwrites a user scroll when deferred resources finish loading', async () => {
    const { viewport, container } = surface()
    createEditorResumeStore('/slow.md', '', 'edit')
      .getState()
      .save({ scrollTop: 400, scrollLeft: 0 })
    let finish!: () => void
    const resources = new Promise<void>((resolve) => {
      finish = resolve
    })
    cleanups.push(
      bindEditorResume({
        container,
        path: '/slow.md',
        group: '',
        mode: 'edit',
        isVisible: () => true,
        isComposing: () => false,
        captureSelection: () => undefined,
        restoreSelection: () => {},
        subscribeSelection: () => () => {},
        waitForResources: () => resources,
      }),
    )
    await vi.advanceTimersByTimeAsync(20)
    expect(viewport.scrollTop).toBe(400)
    viewport.dispatchEvent(new Event('wheel'))
    viewport.scrollTop = 90
    viewport.dispatchEvent(new Event('scroll'))
    finish()
    await vi.advanceTimersByTimeAsync(200)
    expect(viewport.scrollTop).toBe(90)
    expect(createEditorResumeStore('/slow.md', '', 'edit').getState().resume?.scrollTop).toBe(90)
  })
})
