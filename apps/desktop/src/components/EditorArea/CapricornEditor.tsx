import { SemanticThemeContext } from '@/themes/context'
import { EDITOR_CSS_SCOPE_CLASS } from '@/themes/editorCssScope'
import { capricornStyle } from '@/themes/runtime'
import { AsyncSurface } from '@/components/AsyncSurface'
import { useTranslation } from '@/i18n'
import { logger } from '@/helper/logger'
import { InlineInsertPopover } from './InlineInsertPopover'
import type { KeyboardEvent, MouseEvent, Ref } from 'react'
import {
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { ThemeContext } from 'styled-components'
import { createCapricornExportSurface, type CapricornExportSurface } from './capricornExportSurface'
import { guardCapricornHistoryInput } from './capricornRuntimeDom'
import {
  CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS,
  createCapricornRuntimeAdapter,
  createCapricornRuntimeAdapterAsync,
  getCapricornFirstPaintBlockSize,
  getDesktopScrollBuffer,
  getLoadedCapricornRuntimeFactory,
  loadCapricornRuntimeAsyncFactory,
  loadCapricornRuntimeFactory,
  requiresAsyncCapricornOpen,
  type CapricornEditorChangeEvent,
  type CapricornEditorSettings,
  type CapricornRuntimeAdapter,
  type CapricornRuntimeFactory,
  type CapricornRuntimeOptions,
  type CapricornRuntimeProgress,
} from './capricornRuntimeAdapter'

export interface CapricornEditorHandle {
  createExportSurface: (markdown: string) => Promise<CapricornExportSurface>
  export: CapricornRuntimeAdapter['export']
  focus: () => void
  getMarkdown: () => string
  isComposing: () => boolean
  setMarkdown: (markdown: string, contentRevision?: number) => void
  waitForResources: () => Promise<void>
}

export interface CapricornRuntimeRequestIdentity {
  contentRevision: number
  runtimeRequestSequence: number
}

export interface CapricornEditorProps {
  onLoadingChange?: (pending: boolean) => void
  active: boolean
  autoFocus?: boolean
  contentRevision?: number
  visible?: boolean
  editorId?: string
  initialMarkdown: string
  onChange: (event?: CapricornEditorChangeEvent) => void
  onError: (error: unknown) => void
  onEditorChange?: (editor: CapricornRuntimeAdapter | null) => void
  onOpenProgress?: (
    progress: CapricornRuntimeProgress,
    identity: CapricornRuntimeRequestIdentity,
  ) => void
  onRetry?: () => void
  onRuntimeReady?: (container: HTMLElement, identity: CapricornRuntimeRequestIdentity) => void
  onUnavailable: (error: unknown) => void
  options: Omit<CapricornRuntimeOptions, 'autoFocus' | 'markdown' | 'onError'>
  ref?: Ref<CapricornEditorHandle>
}

export function CapricornEditor({
  onLoadingChange,
  active,
  autoFocus = true,
  contentRevision = 0,
  visible = active,
  editorId,
  initialMarkdown,
  onChange,
  onError,
  onEditorChange,
  onOpenProgress,
  onRetry,
  onRuntimeReady,
  onUnavailable,
  options,
  ref,
}: CapricornEditorProps) {
  const mode = options.mode ?? 'edit'
  const editorTheme = useContext(ThemeContext)
  const semanticTokens = useContext(SemanticThemeContext)
  const { t } = useTranslation()
  // The private runtime has its own React root, so bridge the host editor
  // theme through its style API (including inline code and CodeMirror blocks).
  const runtimeStyle = useMemo(
    () => ({
      fontFamily: editorTheme?.fontFamily,
      '--cap-font-mono': editorTheme?.codemirrorFontFamily,
      '--cap-code-font-family': editorTheme?.codemirrorFontFamily,
      ...(semanticTokens ? capricornStyle(semanticTokens, 'document') : {}),
      ...options.style,
    }),
    [editorTheme?.fontFamily, editorTheme?.codemirrorFontFamily, semanticTokens, options.style],
  )
  const containerRef = useRef<HTMLDivElement>(null)
  const adapterRef = useRef<CapricornRuntimeAdapter | null>(null)
  const runtimeCleanupRef = useRef<(() => void) | undefined>(undefined)
  const latestMarkdownRef = useRef(initialMarkdown)
  const contentRevisionRef = useRef(contentRevision)
  const contentEpochRef = useRef(0)
  const initialMarkdownRef = useRef(initialMarkdown)
  const activeRef = useRef(active)
  const autoFocusRef = useRef(autoFocus)
  const visibleRef = useRef(visible)
  const startRuntimeRef = useRef<(() => void) | undefined>(undefined)
  const pendingAutoFocusRef = useRef(false)
  const readyObservationRef = useRef<{
    adapter: CapricornRuntimeAdapter | null
    active: boolean
    visible: boolean
  } | null>(null)
  const attachedIdentityRef = useRef<{
    contentRevision: number
    runtimeRequestSequence: number
  } | null>(null)
  const runtimeRequestSequenceRef = useRef(0)
  const onChangeRef = useRef(onChange)
  const onErrorRef = useRef(onError)
  const onEditorChangeRef = useRef(onEditorChange)
  const onOpenProgressRef = useRef(onOpenProgress)
  const onRetryRef = useRef(onRetry)
  const onRuntimeReadyRef = useRef(onRuntimeReady)
  const onUnavailableRef = useRef(onUnavailable)
  const optionsRef = useRef(options)
  const loadErrorRef = useRef<{ error: unknown; asynchronous: boolean } | null>(null)
  const unavailableReportedRef = useRef(false)
  const [attempt, setAttempt] = useState(0)
  const [inlineSurface, setInlineSurface] = useState<{
    editor: CapricornRuntimeAdapter
    element: HTMLElement
  } | null>(null)
  const [state, setState] = useState<'loading' | 'preparing' | 'ready' | 'error'>(() =>
    getLoadedCapricornRuntimeFactory() ? 'preparing' : 'loading',
  )

  const pending = state === 'loading' || state === 'preparing'
  useLayoutEffect(() => {
    onLoadingChange?.(pending)
  }, [onLoadingChange, pending])

  // The Controller owns live edits. Host snapshots are only the seed for a
  // new runtime; external replacements use the imperative setMarkdown handle.
  if (
    contentRevisionRef.current !== contentRevision ||
    initialMarkdownRef.current !== initialMarkdown
  ) {
    initialMarkdownRef.current = initialMarkdown
    if (latestMarkdownRef.current !== initialMarkdown) contentEpochRef.current += 1
    latestMarkdownRef.current = initialMarkdown
  }
  contentRevisionRef.current = contentRevision
  const contentEpoch = contentEpochRef.current
  activeRef.current = active
  autoFocusRef.current = autoFocus
  visibleRef.current = visible
  onChangeRef.current = onChange
  onErrorRef.current = onError
  onEditorChangeRef.current = onEditorChange
  onOpenProgressRef.current = onOpenProgress
  onRetryRef.current = onRetry
  onRuntimeReadyRef.current = onRuntimeReady
  onUnavailableRef.current = onUnavailable
  optionsRef.current = {
    ...options,
    caretAnimation: options.caretAnimation ?? false,
    focusMode: options.focusMode ?? false,
    style: runtimeStyle,
  }

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    return guardCapricornHistoryInput(
      container,
      () =>
        activeRef.current &&
        visibleRef.current &&
        (optionsRef.current.mode ?? 'edit') === 'edit' &&
        !optionsRef.current.readOnly,
    )
  }, [])

  const reportUnavailable = useCallback((error: unknown) => {
    if (unavailableReportedRef.current) return
    unavailableReportedRef.current = true
    onUnavailableRef.current(error)
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      createExportSurface: (markdown) => {
        const source = containerRef.current
        if (!source) return Promise.reject(new Error('Editor is not ready.'))
        return createCapricornExportSurface({ source, markdown, options: optionsRef.current })
      },
      export: (format) =>
        adapterRef.current?.export(format) ?? Promise.reject(new Error('Editor is not ready.')),
      focus: () => adapterRef.current?.focus(),
      getMarkdown: () => adapterRef.current?.getMarkdown() ?? latestMarkdownRef.current,
      isComposing: () => adapterRef.current?.isComposing() ?? false,
      setMarkdown: (nextMarkdown, nextContentRevision) => {
        if (!containerRef.current) return
        if (latestMarkdownRef.current !== nextMarkdown) contentEpochRef.current += 1
        latestMarkdownRef.current = nextMarkdown
        if (nextContentRevision !== undefined) {
          contentRevisionRef.current = nextContentRevision
        }
        adapterRef.current?.setMarkdown(nextMarkdown)
        if (!adapterRef.current) startRuntimeRef.current?.()
      },
      waitForResources: () => adapterRef.current?.waitForResources() ?? Promise.resolve(),
    }),
    [],
  )

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return

    let disposed = false
    let ownedAdapter: CapricornRuntimeAdapter | null = null
    let desktopViewport: { element: HTMLElement; height: number } | undefined
    let viewportObserver: ResizeObserver | undefined
    let request:
      | {
          abort: AbortController
          asynchronous: boolean
          contentEpoch: number
          contentRevision: number
          runtimeRequestSequence: number
          startedAt: number
          moduleState: 'cold' | 'warm'
          options?: Omit<CapricornRuntimeOptions, 'markdown'>
        }
      | undefined
    loadErrorRef.current = null
    unavailableReportedRef.current = false
    setState(getLoadedCapricornRuntimeFactory() ? 'preparing' : 'loading')
    setInlineSurface(null)

    const getOptions = (): Omit<CapricornRuntimeOptions, 'markdown'> => {
      const getScrollableContainer =
        optionsRef.current.getScrollableContainer ??
        (() => {
          const editorContainer = container.closest<HTMLElement>('[data-editor-id]')
          return (
            editorContainer?.querySelector<HTMLElement>('[data-overlayscrollbars-viewport]') ??
            editorContainer ??
            container
          )
        })
      const viewport = getScrollableContainer()
      const viewportHeight =
        'innerHeight' in viewport ? viewport.innerHeight : viewport.clientHeight
      const { virtualize } = optionsRef.current
      const desktop = virtualize === CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS
      desktopViewport =
        desktop && 'clientHeight' in viewport
          ? { element: viewport, height: viewportHeight }
          : undefined
      return {
        ...optionsRef.current,
        autoFocus: autoFocusRef.current && activeRef.current && optionsRef.current.mode !== 'preview',
        getScrollableContainer,
        mode: optionsRef.current.mode ?? 'edit',
        onError: (error) => {
          // Capricorn also reports image preload failures while restoring
          // the viewport. The image has its own retry UI and the document is ready.
          if (error instanceof Error && error.message.startsWith('Image resource failed to load: ')) {
            logger.warn('Capricorn image unavailable', error)
            return
          }
          onErrorRef.current(error)
        },
        virtualize: virtualize
          ? {
              ...virtualize,
              bufferRange: desktop ? getDesktopScrollBuffer(viewportHeight) : virtualize.bufferRange,
              firstPaintBlockSize: Math.min(
                virtualize.firstPaintBlockSize ??
                  CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS.firstPaintBlockSize,
                getCapricornFirstPaintBlockSize(viewportHeight),
              ),
            }
          : undefined,
      }
    }
    const attach = (adapter: CapricornRuntimeAdapter, current: NonNullable<typeof request>) => {
      const stale =
        disposed ||
        request !== current ||
        current.abort.signal.aborted ||
        current.contentRevision !== contentRevisionRef.current ||
        current.contentEpoch !== contentEpochRef.current ||
        (current.asynchronous && !visibleRef.current)
      if (stale) {
        adapter.destroy()
        if (!disposed && request === current) {
          request = undefined
          queueMicrotask(start)
        }
        return
      }
      if (current.asynchronous && current.options) {
        // Preparation may finish after the host has switched edit/preview.
        // Apply the latest mode before exposing or focusing this session.
        const changedMode = current.options.mode !== (optionsRef.current.mode ?? 'edit')
        const changedSettings = (
          [
            'caretAnimation',
            'focusMode',
            'className',
            'codeEditor',
            'codeBlockLineWrapping',
            'colorScheme',
            'density',
            'keybindingConfiguration',
            'linkEditMode',
            'placeholder',
            'readOnly',
            'snippets',
            'spellCheck',
            'style',
            'textDirection',
            'typewriter',
          ] as const
        ).some((key) => current.options?.[key] !== optionsRef.current[key])
        try {
          if (changedMode) adapter.setMode(optionsRef.current.mode ?? 'edit')
          if (changedSettings) adapter.updateSettings(optionsRef.current)
        } catch (error) {
          adapter.destroy()
          throw error
        }
      }
      request = undefined
      ownedAdapter = adapter
      if (desktopViewport && typeof ResizeObserver !== 'undefined') {
        const { element } = desktopViewport
        let previousHeight = desktopViewport.height
        viewportObserver = new ResizeObserver(() => {
          if (disposed) return
          const height = element.clientHeight
          if (!height || height === previousHeight) return
          previousHeight = height
          adapter.resizeViewport?.(getDesktopScrollBuffer(height))
        })
        viewportObserver.observe(element)
      }
      adapterRef.current = adapter
      attachedIdentityRef.current = {
        contentRevision: current.contentRevision,
        runtimeRequestSequence: current.runtimeRequestSequence,
      }
      container.dataset.mfCapricornRuntimeRequest = String(current.runtimeRequestSequence)
      pendingAutoFocusRef.current = autoFocusRef.current && current.asynchronous && optionsRef.current.mode !== 'preview'
      setInlineSurface({ editor: adapter, element: container })
      onEditorChangeRef.current?.(adapter)
      setState('ready')
    }
    const handleLoadError = (error: unknown, current: NonNullable<typeof request>) => {
      if (disposed || request !== current || current.abort.signal.aborted) return
      request = undefined
      loadErrorRef.current = { error, asynchronous: current.asynchronous }
      setState('error')
      if (current.asynchronous) onErrorRef.current(error)
    }
    const reportProgress = (
      current: NonNullable<typeof request>,
      progress: CapricornRuntimeProgress,
    ) => {
      if (progress.stage === 'module-ready') setState('preparing')
      onOpenProgressRef.current?.(progress, {
        contentRevision: current.contentRevision,
        runtimeRequestSequence: current.runtimeRequestSequence,
      })
    }
    const start = () => {
      if (disposed || ownedAdapter) return
      const currentContentRevision = contentRevisionRef.current
      const currentContentEpoch = contentEpochRef.current
      const asynchronous = requiresAsyncCapricornOpen(latestMarkdownRef.current)
      if (
        request &&
        (request.contentRevision !== currentContentRevision ||
          request.contentEpoch !== currentContentEpoch ||
          (request.asynchronous && !visibleRef.current))
      ) {
        request.abort.abort()
        request = undefined
      }
      if (asynchronous && !visibleRef.current) return
      if (request || loadErrorRef.current) return
      const loadedFactory = getLoadedCapricornRuntimeFactory()
      const current = {
        abort: new AbortController(),
        asynchronous,
        contentEpoch: currentContentEpoch,
        contentRevision: currentContentRevision,
        runtimeRequestSequence: ++runtimeRequestSequenceRef.current,
        startedAt: performance.now(),
        moduleState: loadedFactory ? ('warm' as const) : ('cold' as const),
        options: undefined as Omit<CapricornRuntimeOptions, 'markdown'> | undefined,
      }
      request = current
      if (asynchronous) {
        void loadCapricornRuntimeAsyncFactory()
          .then(async (createRuntime) => {
            if (
              disposed ||
              request !== current ||
              current.abort.signal.aborted ||
              current.contentRevision !== contentRevisionRef.current ||
              current.contentEpoch !== contentEpochRef.current ||
              !visibleRef.current
            ) {
              if (!disposed && request === current) {
                current.abort.abort()
                request = undefined
                start()
              }
              return
            }
            reportProgress(current, {
              stage: 'module-ready',
              elapsedMs: performance.now() - current.startedAt,
              moduleState: current.moduleState,
            })
            current.options = getOptions()
            const adapter = await createCapricornRuntimeAdapterAsync({
              container,
              createRuntime,
              onChange: (event) => onChangeRef.current(event),
              options: {
                ...current.options,
                markdown: latestMarkdownRef.current,
                // Focus is granted only after the still-current request attaches.
                autoFocus: false,
                signal: current.abort.signal,
                onProgress: (progress) => {
                  if (!disposed && request === current && !current.abort.signal.aborted) {
                    reportProgress(current, progress)
                  }
                },
              },
            })
            attach(adapter, current)
          })
          .catch((error: unknown) => handleLoadError(error, current))
        return
      }
      const initializeRuntime = (createRuntime: CapricornRuntimeFactory) => {
        if (disposed || request !== current) return
        if (
          current.contentRevision !== contentRevisionRef.current ||
          current.contentEpoch !== contentEpochRef.current ||
          requiresAsyncCapricornOpen(latestMarkdownRef.current)
        ) {
          current.abort.abort()
          request = undefined
          start()
          return
        }
        reportProgress(current, {
          stage: 'module-ready',
          elapsedMs: performance.now() - current.startedAt,
          moduleState: current.moduleState,
        })
        attach(
          createCapricornRuntimeAdapter({
            container,
            createRuntime,
            onChange: (event) => onChangeRef.current(event),
            options: {
              ...getOptions(),
              markdown: latestMarkdownRef.current,
              onProgress: (progress) => {
                if (!disposed && request === current && !current.abort.signal.aborted)
                  reportProgress(current, progress)
              },
            },
          }),
          current,
        )
      }
      if (loadedFactory) {
        // The runtime mounts its own React root with flushSync. Even a warm
        // factory must run after the host commit, including StrictMode replay.
        void Promise.resolve(loadedFactory)
          .then(initializeRuntime)
          .catch((error: unknown) => handleLoadError(error, current))
      } else {
        void loadCapricornRuntimeFactory()
          .then(initializeRuntime)
          .catch((error: unknown) => handleLoadError(error, current))
      }
    }
    startRuntimeRef.current = start

    runtimeCleanupRef.current = () => {
      if (!ownedAdapter) return
      if (adapterRef.current === ownedAdapter) {
        onEditorChangeRef.current?.(null)
        adapterRef.current = null
      }
      ownedAdapter.destroy({ deferUnmount: true })
      ownedAdapter = null
      if (
        attachedIdentityRef.current &&
        container.dataset.mfCapricornRuntimeRequest ===
          String(attachedIdentityRef.current.runtimeRequestSequence)
      ) {
        delete container.dataset.mfCapricornRuntimeRequest
      }
      attachedIdentityRef.current = null
    }

    // On a reused host, let passive cleanup queue the old root's unmount
    // before the next factory runs. Large preparations also start passively.
    if (!adapterRef.current && !requiresAsyncCapricornOpen(latestMarkdownRef.current)) start()

    return () => {
      disposed = true
      viewportObserver?.disconnect()
      request?.abort.abort()
      request = undefined
      if (startRuntimeRef.current === start) startRuntimeRef.current = undefined
      // Removing a focused input in WebKit can skip React's focusout cleanup.
      const focused = container.ownerDocument.activeElement
      if (focused instanceof HTMLElement && container.contains(focused)) focused.blur()
    }
  }, [attempt])

  // Capture this attempt's cleanup. Destruction must stay passive so the
  // parent can flush its last Markdown snapshot before the session is gone.
  useEffect(() => runtimeCleanupRef.current, [attempt])

  useEffect(() => {
    return () => {
      // Preserve the current seed through StrictMode's immediate effect replay.
      queueMicrotask(() => {
        if (startRuntimeRef.current) return
        initialMarkdownRef.current = ''
        latestMarkdownRef.current = ''
        readyObservationRef.current = null
        runtimeCleanupRef.current = undefined
      })
    }
  }, [])

  useEffect(() => {
    startRuntimeRef.current?.()
  }, [attempt, contentEpoch, contentRevision, visible])

  useEffect(() => {
    const previous = readyObservationRef.current
    const adapter = adapterRef.current
    readyObservationRef.current = { adapter, active, visible }
    if (
      state === 'ready' &&
      visible &&
      containerRef.current &&
      (adapter !== previous?.adapter || !previous?.visible || (active && !previous.active))
    ) {
      if (autoFocusRef.current && active && mode === 'edit' && pendingAutoFocusRef.current) {
        pendingAutoFocusRef.current = false
        adapterRef.current?.focus()
      }
      const identity = attachedIdentityRef.current
      if (identity) {
        onRuntimeReadyRef.current?.(containerRef.current, {
          ...identity,
          // A retained runtime may have received in-place host or local edits
          // since its initial seed; its request token remains the same.
          contentRevision: contentRevisionRef.current,
        })
      }
    }
  }, [active, visible, state, mode])

  useEffect(() => {
    const adapter = adapterRef.current
    if (!adapter) return
    let canceled = false
    // The runtime flushes its own React root. Leave the host commit before
    // switching mode, retaining its document, selection and undo history.
    queueMicrotask(() => {
      if (canceled || adapterRef.current !== adapter) return
      adapter.setMode(mode)
      pendingAutoFocusRef.current = false
      if (autoFocusRef.current && mode === 'edit' && activeRef.current && visibleRef.current) adapter.focus()
    })
    return () => {
      canceled = true
    }
  }, [mode])

  useEffect(() => {
    if (!active || state !== 'error' || !loadErrorRef.current) return
    const { error, asynchronous } = loadErrorRef.current
    // Worker/capability errors are retryable WYSIWYG errors, never an implicit
    // mode change just because a document crossed the large-file threshold.
    if (asynchronous) return
    let disposed = false
    // A warm factory can fail during layout, before the host's passive mode
    // switch listener exists. Report after those listeners have mounted.
    queueMicrotask(() => {
      if (!disposed) reportUnavailable(error)
    })
    return () => {
      disposed = true
    }
  }, [active, attempt, reportUnavailable, state])

  useEffect(() => {
    const adapter = adapterRef.current
    if (!adapter) return
    const settings: CapricornEditorSettings = {
      caretAnimation: options.caretAnimation ?? false,
      focusMode: options.focusMode ?? false,
      snippets: options.snippets,
      codeBlockLineWrapping: options.codeBlockLineWrapping,
      codeEditor: options.codeEditor,
      className: options.className,
      colorScheme: options.colorScheme,
      density: options.density,
      linkEditMode: options.linkEditMode,
      keybindingConfiguration: options.keybindingConfiguration,
      placeholder: options.placeholder,
      readOnly: options.readOnly,
      spellCheck: options.spellCheck,
      style: runtimeStyle,
      textDirection: options.textDirection,
      typewriter: options.typewriter,
    }
    // Like setMode, live settings flush the runtime's own root. Wait for the host commit.
    let canceled = false
    queueMicrotask(() => {
      if (canceled || adapterRef.current !== adapter) return
      try {
        adapter.updateSettings(settings)
      } catch (error) {
        onErrorRef.current(error)
      }
    })
    return () => {
      canceled = true
    }
  }, [
    options.caretAnimation,
    options.focusMode,
    options.snippets,
    options.className,
    options.codeBlockLineWrapping,
    options.codeEditor,
    options.colorScheme,
    options.density,
    options.linkEditMode,
    options.keybindingConfiguration,
    options.placeholder,
    options.readOnly,
    options.spellCheck,
    options.textDirection,
    options.typewriter,
    runtimeStyle,
  ])

  const retry = useCallback(() => {
    onRetryRef.current?.()
    setAttempt((current) => current + 1)
  }, [])

  const handleLinkNavigation = (
    event: MouseEvent<HTMLDivElement> | KeyboardEvent<HTMLDivElement>,
  ) => {
    if (event.defaultPrevented) return
    const auxiliary = event.type === 'auxclick'
    if (
      'key' in event
        ? event.key !== 'Enter' || event.nativeEvent.isComposing
        : event.button !== (auxiliary ? 1 : 0)
    ) {
      return
    }
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null
    if (!link || !event.currentTarget.contains(link)) return

    // Document links must never replace the Desktop WebView, even when a
    // rendered HTML fragment has no handler or the host opener is unavailable.
    event.preventDefault()
    // Preserve Capricorn's editing UI and modifier-click policy for its own
    // links. Capture still cancels navigation if a child stops propagation.
    if (mode === 'edit' && link.hasAttribute('data-cap-link-open') && !auxiliary) return

    event.stopPropagation()
    const href = link.getAttribute('href')
    const openLink = options.handleLinkClick
    if (!href?.trim() || !openLink) return
    void Promise.resolve()
      .then(() => openLink(href))
      .catch(onError)
  }

  return (
    <div style={{ display: 'grid', minHeight: '100%', width: '100%' }}>
      <InlineInsertPopover
        editor={inlineSurface?.editor ?? null}
        anchorElement={inlineSurface?.element}
        editorId={editorId}
        active={active && state === 'ready' && mode === 'edit' && !options.readOnly}
      />
      <div
        className={EDITOR_CSS_SCOPE_CLASS}
        data-mf-capricorn-runtime='true'
        id={editorId}
        ref={containerRef}
        onAuxClickCapture={handleLinkNavigation}
        onClickCapture={handleLinkNavigation}
        onKeyDownCapture={handleLinkNavigation}
        style={{
          gridColumn: 1,
          gridRow: 1,
          minHeight: '100%',
          // Let the pane shrink before table columns remeasure their available width.
          minWidth: 0,
          visibility: state === 'ready' ? 'visible' : 'hidden',
          width: '100%',
        }}
      />
      {state === 'error' ? (
        <div style={{ gridColumn: 1, gridRow: 1 }}>
          <AsyncSurface
            retryLabel={t('common.retry')}
            state={{
              status: 'error',
              title: t('capricorn.editor.load_failed'),
              description: loadErrorRef.current?.asynchronous
                ? loadErrorRef.current.error instanceof Error
                  ? loadErrorRef.current.error.message
                  : t('capricorn.editor.preparation_failed')
                : undefined,
              retry,
            }}
          >
            {() => null}
          </AsyncSurface>
        </div>
      ) : null}
    </div>
  )
}
