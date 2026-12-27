import type { EditorView } from '@codemirror/view'
import { EditorView as CodeMirrorView } from '@codemirror/view'
import { Compartment, StateEffect } from '@codemirror/state'
import {
  registerEditorResumeSave,
  createEditorResumeStore,
  type EditorResume,
  type ResumeSelection,
  type ResumeViewport,
} from '@/stores/editorResumeStore'

interface ResumeOptions {
  container: HTMLElement
  path: string
  group: string
  mode: string
  isVisible: () => boolean
  shouldRestore?: () => boolean
  isComposing: () => boolean
  getExternalInput?: () => HTMLElement | null
  captureViewport?: (container: HTMLElement, viewport: HTMLElement) => ResumeViewport | undefined
  restoreViewport?: (anchor: ResumeViewport, isCurrent: () => boolean) => Promise<boolean> | undefined
  captureSelection: () => ResumeSelection | undefined
  restoreSelection: (selection: ResumeSelection) => void
  subscribeSelection: (listener: () => void) => () => void
  waitForResources?: () => Promise<void>
}

/** Bind once per mounted editor. Only settled view state is written to Zustand. */
export function bindEditorResume(options: ResumeOptions): () => void {
  const { container, isVisible, isComposing } = options
  const store = createEditorResumeStore(options.path, options.group, options.mode)
  const saved = store.getState().resume
  const viewport =
    container
      .closest('[data-editor-id]')
      ?.querySelector<HTMLElement>('[data-overlayscrollbars-viewport]') ??
    container.closest<HTMLElement>('.cm-scroller') ??
    container
  let applyingSelection = false
  let disposed = false
  let restoring = Boolean(saved) && (options.shouldRestore?.() ?? true)
  let timer: ReturnType<typeof setTimeout> | undefined
  let frame = 0
  let lastSelection = saved?.selection
  let pending: EditorResume | undefined

  const capture = ({ readSelection = true, settled = false } = {}) => {
    if (disposed || restoring || !isVisible() || isComposing() || !container.isConnected) return
    if (readSelection) lastSelection = options.captureSelection() ?? lastSelection
    const scrollTop = Math.max(0, viewport.scrollTop)
    const previous = pending ?? store.getState().resume
    pending = {
      scrollTop,
      scrollLeft: Math.max(0, viewport.scrollLeft),
      selection: lastSelection,
      // Don't force layout on every keystroke. Refresh after reflow settles.
      viewport:
        !settled && previous?.scrollTop === scrollTop
          ? previous.viewport
          : options.captureViewport?.(container, viewport),
    }
  }
  const persistPending = () => {
    clearTimeout(timer)
    if (pending) {
      store.getState().save(pending)
      pending = undefined
    }
  }
  const save = () => {
    capture({ settled: true })
    persistPending()
  }
  const onVisibilityChange = () => {
    // A hidden webview can suspend timers before blur or pagehide fires.
    if (pending && container.ownerDocument.hidden) persistPending()
  }
  const scheduleSave = (event?: Event) => {
    if (restoring) return
    // Keep a position even if the tab is hidden before the timer fires. During
    // a scroll burst the editor notifies us separately of any caret changes.
    capture({ readSelection: event?.type !== 'scroll' || !pending })
    clearTimeout(timer)
    timer = setTimeout(save, 160)
  }
  const cancelRestore = () => {
    if (!restoring) return
    restoring = false
    cancelAnimationFrame(frame)
    scheduleSave()
  }
  const isCurrent = () =>
    restoring && !disposed && isVisible() && container.isConnected && options.shouldRestore?.() !== false
  const restoreScroll = async () => {
    if (!saved || !isCurrent()) return false
    viewport.scrollLeft = saved.scrollLeft
    // Missing anchors (including older records) use pixels. A cancelled
    // virtual scroll must yield to the new navigation, never replay pixels.
    const jump = saved.viewport && options.restoreViewport?.(saved.viewport, isCurrent)
    if (jump) return jump
    viewport.scrollTop = saved.scrollTop
    return true
  }
  frame = requestAnimationFrame(() => {
    if (!saved || !isCurrent()) {
      restoring = false
      return
    }
    if (saved.selection && !isComposing()) {
      applyingSelection = true
      try {
        options.restoreSelection(saved.selection)
      } finally {
        applyingSelection = false
      }
    }
    const finish = () => {
      restoring = false
    }
    void restoreScroll()
      .then(async (completed) => {
        if (!completed || !isCurrent()) return finish()
        // Images, math and virtualization can change geometry after the first commit.
        await options.waitForResources?.().catch(() => {})
        if (!isCurrent()) return finish()
        frame = requestAnimationFrame(() => {
          void restoreScroll().then(finish, finish)
        })
      })
      .catch(finish)
  })
  const unsubscribe = options.subscribeSelection(() => {
    if (restoring && !applyingSelection) return cancelRestore()
    scheduleSave()
  })
  viewport.addEventListener('scroll', scheduleSave, { passive: true })
  container.addEventListener('compositionend', scheduleSave)
  // The editor may mount its IME input in a portal after this binding starts.
  // Capture the settled caret before a tab switch can hide the editor.
  const onExternalCompositionEnd = (event: Event) => {
    if (isVisible() && event.target === options.getExternalInput?.()) scheduleSave()
  }
  if (options.getExternalInput)
    container.ownerDocument.addEventListener('compositionend', onExternalCompositionEnd)
  for (const event of ['pointerdown', 'keydown', 'beforeinput', 'wheel', 'touchstart']) {
    viewport.addEventListener(event, cancelRestore, { passive: true, capture: true })
  }
  const unregisterSave = registerEditorResumeSave(save)
  container.ownerDocument.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pagehide', save)
  window.addEventListener('blur', save)
  return () => {
    save()
    disposed = true
    unregisterSave()
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    unsubscribe()
    viewport.removeEventListener('scroll', scheduleSave)
    container.ownerDocument.removeEventListener('visibilitychange', onVisibilityChange)
    container.removeEventListener('compositionend', scheduleSave)
    if (options.getExternalInput)
      container.ownerDocument.removeEventListener('compositionend', onExternalCompositionEnd)
    for (const event of ['pointerdown', 'keydown', 'beforeinput', 'wheel', 'touchstart']) {
      viewport.removeEventListener(event, cancelRestore, true)
    }
    window.removeEventListener('pagehide', save)
    window.removeEventListener('blur', save)
  }
}

export function bindSourceEditorResume(
  view: EditorView,
  options: Pick<ResumeOptions, 'path' | 'group' | 'isVisible' | 'shouldRestore'>,
) {
  return bindEditorResume({
    ...options,
    container: view.dom,
    mode: 'source',
    isComposing: () => view.composing,
    captureSelection: () => ({
      kind: 'source',
      anchor: view.state.selection.main.anchor,
      head: view.state.selection.main.head,
    }),
    restoreSelection: (selection) => {
      if (selection.kind !== 'source') return
      view.dispatch({
        selection: {
          anchor: Math.min(selection.anchor, view.state.doc.length),
          head: Math.min(selection.head, view.state.doc.length),
        },
      })
    },
    subscribeSelection: (listener) => {
      const compartment = new Compartment()
      view.dispatch({
        effects: StateEffect.appendConfig.of(
          compartment.of(
            CodeMirrorView.updateListener.of((update) => {
              if (update.selectionSet || update.docChanged) listener()
            }),
          ),
        ),
      })
      return () => {
        if (view.dom.isConnected) view.dispatch({ effects: compartment.reconfigure([]) })
      }
    },
  })
}
