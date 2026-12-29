import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEditorResumeStore, flushEditorResumeStates } from '@/stores/editorResumeStore'
import { bindEditorResume, bindSourceEditorResume } from './editorResume'
import { getCapricornRuntimeInput } from './capricornRuntimeDom'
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

describe('virtual resume after delayed preview layout', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function mount({ pixels = false, observer = true, resources = Promise.resolve() } = {}) {
    const { container, viewport } = surface()
    const anchor = { blockIndex: 1611, offset: -4 }
    const path = '/previews.md'
    createEditorResumeStore(path, '', 'edit')
      .getState()
      .save({
        scrollTop: 116013,
        scrollLeft: 0,
        viewport: pixels ? undefined : anchor,
      })
    let resize!: () => void
    const observe = vi.fn()
    const disconnect = vi.fn()
    class PreviewObserver {
      constructor(callback: () => void) {
        resize = callback
      }
      observe = observe
      disconnect = disconnect
    }
    vi.stubGlobal('ResizeObserver', observer ? PreviewObserver : undefined)
    const input = document.createElement('textarea')
    document.body.append(input)
    const isVisible = vi.fn(() => true)
    const isComposing = vi.fn(() => false)
    const shouldRestore = vi.fn(() => true)
    let selectionChanged!: () => void
    type RestoreViewport = NonNullable<Parameters<typeof bindEditorResume>[0]['restoreViewport']>
    const restoreViewport = vi.fn<RestoreViewport>(() => {
      viewport.scrollTop = 116837
      return Promise.resolve(true)
    })
    const dispose = bindEditorResume({
      container,
      path,
      group: '',
      mode: 'edit',
      isVisible,
      shouldRestore,
      isComposing,
      getExternalInput: () => input,
      captureSelection: () => undefined,
      restoreSelection: () => {},
      subscribeSelection: (listener) => {
        selectionChanged = listener
        return () => {}
      },
      waitForResources: () => resources,
      restoreViewport,
    })
    cleanups.push(dispose)
    return {
      anchor,
      container,
      viewport,
      input,
      restoreViewport,
      isVisible,
      shouldRestore,
      isComposing,
      observe,
      disconnect,
      selectionChanged,
      resize: () => resize(),
    }
  }

  it('waits for resources and a quiet interval after the last resize before realigning', async () => {
    let finish!: () => void
    const resources = new Promise<void>((resolve) => {
      finish = resolve
    })
    const view = mount({ resources })
    await vi.advanceTimersByTimeAsync(300)
    expect(view.restoreViewport).toHaveBeenCalledOnce()
    expect(view.observe).not.toHaveBeenCalled()
    finish()
    await vi.advanceTimersByTimeAsync(150)
    expect(view.observe).toHaveBeenCalledWith(view.container)
    view.resize()
    await vi.advanceTimersByTimeAsync(150)
    view.resize()
    await vi.advanceTimersByTimeAsync(199)
    expect(view.restoreViewport).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(25)
    expect(view.restoreViewport).toHaveBeenCalledTimes(2)
    expect(view.restoreViewport).toHaveBeenLastCalledWith(view.anchor, expect.any(Function))
    expect(view.disconnect).toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1500)
    expect(view.restoreViewport).toHaveBeenCalledTimes(2)
  })

  it('bounds the wait even when previews keep resizing', async () => {
    const view = mount()
    await vi.advanceTimersByTimeAsync(30)
    for (let i = 0; i < 11; i++) {
      await vi.advanceTimersByTimeAsync(100)
      view.resize()
    }
    expect(view.restoreViewport).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(125)
    expect(view.restoreViewport).toHaveBeenCalledTimes(2)
    expect(view.disconnect).toHaveBeenCalled()
  })

  it.each(['outline', 'portal', 'wheel', 'selection', 'dispose'])(
    'yields to %s while waiting for preview layout',
    async (action) => {
      const view = mount()
      await vi.advanceTimersByTimeAsync(50)
      expect(view.observe).toHaveBeenCalledWith(view.container)
      if (action === 'outline') {
        const button = document.createElement('button')
        document.body.append(button)
        button.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      }
      if (action === 'portal') {
        view.input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }))
      }
      if (action === 'wheel') view.viewport.dispatchEvent(new Event('wheel'))
      if (action === 'selection') view.selectionChanged()
      if (action === 'dispose') cleanups.pop()?.()
      expect(view.disconnect).toHaveBeenCalled()
      view.viewport.scrollTop = 90
      view.viewport.dispatchEvent(new Event('scroll'))
      await vi.advanceTimersByTimeAsync(1500)
      expect(view.restoreViewport).toHaveBeenCalledOnce()
      expect(view.viewport.scrollTop).toBe(90)
    },
  )

  it.each(['navigation', 'hidden', 'detached', 'composing'])(
    'rechecks ownership before the second jump (%s)',
    async (state) => {
      const view = mount()
      await vi.advanceTimersByTimeAsync(50)
      if (state === 'navigation') view.shouldRestore.mockReturnValue(false)
      if (state === 'hidden') view.isVisible.mockReturnValue(false)
      if (state === 'detached') view.container.remove()
      if (state === 'composing') view.isComposing.mockReturnValue(true)
      await vi.advanceTimersByTimeAsync(1500)
      expect(view.restoreViewport).toHaveBeenCalledOnce()
      expect(view.disconnect).toHaveBeenCalled()
    },
  )

  it('never reapplies stale pixels if the second jump loses its block', async () => {
    const view = mount()
    await vi.advanceTimersByTimeAsync(50)
    view.viewport.scrollLeft = 32
    view.restoreViewport.mockReturnValueOnce(undefined)
    await vi.advanceTimersByTimeAsync(300)
    expect(view.restoreViewport).toHaveBeenCalledTimes(2)
    expect(view.viewport.scrollTop).toBe(116837)
    expect(view.viewport.scrollLeft).toBe(32)
  })

  it.each(['pixels', 'missing', 'cancelled'])('skips resize observation for %s', async (path) => {
    const view = mount({ pixels: path === 'pixels' })
    if (path === 'missing') view.restoreViewport.mockReturnValue(undefined)
    if (path === 'cancelled') view.restoreViewport.mockReturnValue(Promise.resolve(false))
    await vi.advanceTimersByTimeAsync(100)
    expect(view.viewport.scrollTop).toBe(path === 'cancelled' ? 0 : 116013)
    expect(view.observe).not.toHaveBeenCalled()
  })

  it('keeps the next-frame retry when ResizeObserver is unavailable', async () => {
    const view = mount({ observer: false })
    await vi.advanceTimersByTimeAsync(100)
    expect(view.restoreViewport).toHaveBeenCalledTimes(2)
  })
})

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

  it('saves a pending scroll if the webview is hidden before its debounce or blur event', () => {
    const { viewport, container } = surface()
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    const getPosition = () => createEditorResumeStore('/hidden.md', '', 'source').getState().resume
    const captureSelection = vi.fn(() => ({ kind: 'source' as const, anchor: 3, head: 3 }))
    const dispose = bindEditorResume({
      container,
      path: '/hidden.md',
      group: '',
      mode: 'source',
      isVisible: () => !document.hidden,
      isComposing: () => false,
      captureSelection,
      restoreSelection: () => {},
      subscribeSelection: () => () => {},
    })
    try {
      viewport.scrollTop = 123
      viewport.dispatchEvent(new Event('scroll'))
      document.dispatchEvent(new Event('visibilitychange'))
      expect(getPosition()).toBeUndefined()
      hidden.mockReturnValue(true)
      document.dispatchEvent(new Event('visibilitychange'))
      expect(getPosition()).toMatchObject({ scrollTop: 123, selection: { head: 3 } })
      expect(captureSelection).toHaveBeenCalledOnce()
    } finally {
      dispose()
      hidden.mockRestore()
    }
  })

  it('captures only this document’s portaled IME input before a fast tab switch', () => {
    const { container } = surface()
    container.innerHTML = '<div data-cap-content><div data-cap-editable data-cap-key="doc"></div></div>'
    let visible = true
    const captureSelection = vi.fn(() => ({ kind: 'source' as const, anchor: 5, head: 5 }))
    const dispose = bindEditorResume({
      container,
      path: '/ime.md',
      group: '',
      mode: 'edit',
      isVisible: () => visible,
      isComposing: () => false,
      getExternalInput: () => getCapricornRuntimeInput(container),
      captureSelection,
      restoreSelection: () => {},
      subscribeSelection: () => () => {},
    })
    const input = document.createElement('textarea')
    input.dataset.capInput = ''
    document.body.append(input)
    const finish = () => input.dispatchEvent(new Event('compositionend', { bubbles: true }))
    input.dataset.capDockey = 'another'
    finish()
    expect(captureSelection).not.toHaveBeenCalled()
    input.dataset.capDockey = 'doc'
    finish()
    visible = false
    dispose()
    expect(createEditorResumeStore('/ime.md', '', 'edit').getState().resume?.selection)
      .toMatchObject({ anchor: 5, head: 5 })
    visible = true
    finish()
    expect(captureSelection).toHaveBeenCalledOnce()
  })

  it('tracks scroll bursts without re-reading the caret and saves the last visible state', async () => {
    const { viewport, container } = surface()
    let visible = true
    let head = 2
    let composing = false
    let notify!: () => void
    const captureSelection = vi.fn(() => ({ kind: 'source' as const, anchor: head, head }))
    cleanups.push(
      bindEditorResume({
        container,
        path: '/scroll.md',
        group: '',
        mode: 'source',
        isVisible: () => visible,
        isComposing: () => composing,
        captureSelection,
        restoreSelection: () => {},
        subscribeSelection: (listener) => {
          notify = listener
          return () => {}
        },
      }),
    )
    const resume = () => createEditorResumeStore('/scroll.md', '', 'source').getState().resume
    for (let i = 0; i < 100; i++) {
      viewport.dispatchEvent(new Event('wheel'))
      viewport.scrollTop = i
      viewport.dispatchEvent(new Event('scroll'))
    }
    expect(captureSelection).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(captureSelection).toHaveBeenCalledTimes(2)
    expect(resume()).toMatchObject({ scrollTop: 99, selection: { head: 2 } })

    composing = true
    head = 4
    notify()
    await vi.advanceTimersByTimeAsync(200)
    expect(resume()?.selection).toMatchObject({ head: 2 })
    composing = false
    container.dispatchEvent(new Event('compositionend'))
    head = 7
    notify()
    viewport.scrollTop = 123
    viewport.scrollLeft = 9
    viewport.dispatchEvent(new Event('scroll'))
    visible = false
    flushEditorResumeStates()
    expect(resume()).toMatchObject({ scrollTop: 123, scrollLeft: 9, selection: { head: 7 } })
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
