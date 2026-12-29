import type { CapricornSnippetsOptions } from '@/features/snippets/types'
import type { CodeEditorSettings } from './codeEditorSettings'
export type {
  CapricornSnippet,
  CapricornSnippetKind,
  CapricornSnippetsOptions,
} from '@/features/snippets/types'
import { isCapricornRuntimeAvailable } from '@/constants/capricornRuntime'
import { createCapricornResumeApi } from './capricornResume'
import { getCapricornNavigation, type CapricornNavigationApi } from './capricornNavigation'
import { createMarkdownEdit, type CapricornMarkdownEditsApi } from './capricornMarkdownEdit'
import { canInsertCapricornBlock, createCapricornBlockInsertApi } from './capricornBlockInsert'
import { createCapricornTableRowCommands } from './capricornKeybindings'
import {
  createCapricornMarkdownSelectionApi,
  type CapricornMarkdownSelectionApi,
} from './capricornMarkdownSelection'
import { createCapricornHeadingsApi } from './capricornHeadingNumbering'
import {
  getCapricornActiveHeadingId,
  getCapricornSelectionHeadingId,
} from './capricornHeadingViewport'
import {
  loadEmbeddedCodeMirrorViewResolver,
  trackEmbeddedCodeMirrorFocus,
} from './embeddedCodeMirrorFocus'
import type { EmbeddedCodeFocusSnapshot } from './embeddedCodeMirrorFocus'

export interface CapricornFileWithProgress {
  file: File
  progress: (progress: number) => void
}

export interface CapricornImageInput {
  'data-file-name'?: string
  alt?: string
  referenceLabel?: string
  src: string
  title?: string
}

export type CapricornImageUploadResult = CapricornImageInput | null | string

export type CapricornBlockType =
  | 'blockquote'
  | 'code-block'
  | 'heading-1'
  | 'heading-2'
  | 'heading-3'
  | 'heading-4'
  | 'heading-5'
  | 'heading-6'
  | 'paragraph'

export type CapricornMarkType = 'bold' | 'code' | 'italic'

export interface CapricornCommandApi {
  insertTableRow?: (position: 'before' | 'after') => boolean
  runCopilot?: (action: 'request' | 'dismiss') => void
  insertCodeBlock?: (source: string, options?: { language?: string }) => void
  insertMathBlock?: (source: string) => void
  insertMermaidBlock?: (source: string) => void
  insertLink?: (link: { href: string; text?: string; title?: string }) => void
  updateLink?: (update: { href?: string; title?: string | null }) => void
  removeLink?: () => void
  updateImage?: (key: string, update: Partial<CapricornImageInput>) => void
  removeImage?: (key: string) => void
  insertImage: (image: CapricornImageInput) => void
  redo: () => void
  setBlockType: (type: CapricornBlockType) => void
  toggleBlockquote: () => void
  toggleList: (type: 'bullet' | 'ordered' | 'task') => void
  toggleMark: (type: CapricornMarkType) => void
  pushUndoStop?: () => void
  undo: () => void
}

export interface CapricornUiState {
  link?: { key: string; href: string; title?: string } | null
  canRedo: boolean
  canUndo: boolean
  currentBlockType: string | null
  listType: 'bullet' | 'ordered' | 'task' | null
  markStates: Record<string, 'active' | 'inactive' | 'mixed'>
  mode?: 'edit' | 'preview'
  readOnly: boolean
}

export interface CapricornFindState {
  activeIndex?: number
  caseSensitive: boolean
  matches: readonly unknown[]
  query: string
}

export interface EditorSourceMatchRequest {
  line: number
  startColumn: number
  endColumn: number
  lineText: string
  query: string
  caseSensitive?: boolean
}
export interface EditorSourceMatchResult {
  status: 'exact' | 'block' | 'stale' | 'not-found'
}
export interface CapricornFindApi {
  searchAsync?: (
    request: { query: string; caseSensitive?: boolean; activeIndex?: number },
    options?: { signal?: AbortSignal },
  ) => Promise<CapricornFindState | null>
  navigateTo?: (index: number, options?: { signal?: AbortSignal }) => Promise<unknown>
  revealSourceMatch?: (
    request: EditorSourceMatchRequest,
    options?: { signal?: AbortSignal },
  ) => Promise<EditorSourceMatchResult | null>
  clear: () => CapricornFindState
  close: () => CapricornFindState
  getState: () => CapricornFindState
  next: () => Promise<unknown>
  open: (options?: { replace?: boolean }) => CapricornFindState
  previous: () => Promise<unknown>
  replace: (replacement: string) => Promise<boolean>
  replaceAll: (replacement: string) => number
  search: (request: {
    activeIndex?: number
    caseSensitive?: boolean
    query: string
  }) => CapricornFindState
  subscribe: (listener: (state: CapricornFindState) => void) => () => void
}

export interface CapricornHeading {
  id: string
  anchor?: string
  level: number
  number: string | null
  text: string
  title: string
}

export interface CapricornHeadingsApi {
  readonly batchNumbering?: true
  applyNumbering: () => { complete: boolean; hasHeadings: boolean }
  getAll: () => CapricornHeading[]
  getNumbering: () => { complete: boolean; hasHeadings: boolean }
  jumpTo: (id: string, options?: { offset?: number }) => Promise<boolean>
  jumpToAnchor?: (fragment: string) => Promise<boolean>
  removeNumbering: () => { complete: boolean; hasHeadings: boolean }
  subscribe: (listener: (headings: CapricornHeading[]) => void) => () => void
}

type CapricornShortcutCondition = { context: string; op: 'truthy' | 'falsy' }

export interface CapricornKeybindingRule {
  id: string
  command: string
  keys: string | readonly string[]
  when?: CapricornShortcutCondition
}

export interface CapricornKeybindingConfiguration {
  inheritDefaults: boolean
  customizations: readonly (
    | { type: 'replace'; targetRuleId: string; keys: string | readonly string[] }
    | { type: 'disable'; targetRuleId: string }
    | { type: 'add'; rule: CapricornKeybindingRule }
  )[]
}

/** Accept existing CSSProperties values as well as runtime theme variables. */
export type CapricornThemeStyle =
  | React.CSSProperties
  | (React.CSSProperties & Partial<Record<`--cap-${string}`, string | number>>)

export interface CapricornEditorSettings {
  /** Opt-in body caret animation. Respects reduced motion and defaults to false. */
  caretAnimation?: boolean
  focusMode?: boolean
  /** Paragraph direction, independent of interface localization and Markdown. */
  textDirection?: 'auto' | 'ltr' | 'rtl'
  snippets?: false | CapricornSnippetsOptions
  codeBlockLineWrapping?: boolean
  codeEditor?: CodeEditorSettings
  linkEditMode?: 'popover' | 'markdown'
  className?: string
  colorScheme?: 'dark' | 'light' | 'system'
  density?: 'comfortable' | 'compact'
  keybindingConfiguration?: CapricornKeybindingConfiguration
  placeholder?: boolean | string | CapricornPlaceholderOptions
  readOnly?: boolean
  spellCheck?: boolean
  style?: CapricornThemeStyle
  typewriter?: boolean | { enabled?: boolean }
}

export interface CapricornPlaceholderOptions {
  enabled?: boolean
  placeholder?:
    | string
    | ((context: {
        node: { type: string; data: Readonly<Record<string, unknown>> }
        hasAnchor: boolean
        isEditorEmpty: boolean
      }) => string)
  showOnlyCurrent?: boolean
  showOnlyWhenEditable?: boolean
  includeChildren?: boolean
  emptyEditorClass?: string
  emptyNodeClass?: string
}

export interface CapricornLocalizationAdapter {
  getDirection?: () => 'ltr' | 'rtl'
  getLocale?: () => string
  subscribe?: (listener: () => void) => () => void
  translate: (request: {
    defaultValue: string
    key: string
    values?: Readonly<Record<string, number | string | undefined>>
  }) => string
}

export interface CapricornCopilotOptions {
  maxContextCharacters?: number
  maxSuggestionCharacters?: number
  generateText: (request: {
    triggerKind?: 'automatic' | 'explicit'
    currentBlockAfter: string
    currentBlockBefore: string
    nextBlock: string
    previousBlock: string
    signal: AbortSignal
  }) => AsyncIterable<string> | Promise<AsyncIterable<string> | null | string> | null | string
}

export interface CapricornRuntimeOptions extends CapricornEditorSettings {
  onProgress?: (progress: CapricornRuntimeProgress) => void
  commands?: readonly {
    id: `host.${string}`
    label: string
    precondition?: CapricornShortcutCondition | {
      op: 'all'
      conditions: readonly CapricornShortcutCondition[]
    }
    execute: (context: { event?: KeyboardEvent }) => boolean
  }[]
  clipboard?: { writeText: (text: string) => void | Promise<void> }
  onClipboardResult?: (result: {
    action: 'copy' | 'cut'
    status: 'markdown' | 'retained' | 'failed'
  }) => void
  linkOpenMode?: 'button' | 'click' | 'modifier'
  onEditInline?: (request: { kind: 'link' | 'image'; key?: string; focus: boolean }) => void
  autoFocus?: boolean
  copilot?: false | CapricornCopilotOptions
  getScrollableContainer?: () => HTMLElement | Window
  handleLinkClick?: (href: string) => Promise<void> | void
  handleViewImgSrcUrl?: (source: string) => Promise<string> | string
  imageInsertHandler?: () => CapricornImageUploadResult | Promise<CapricornImageUploadResult>
  imagePasteHandler?: (source: string) => Promise<string> | string
  localization?: CapricornLocalizationAdapter
  markdown?: string
  mode?: 'edit' | 'preview'
  onError?: (error: unknown) => void
  uploadImageHandler?: (
    files: CapricornFileWithProgress[],
  ) => (() => Promise<CapricornImageUploadResult>)[]
  virtualize?: {
    bufferRange?: number
    enable?: boolean
    enableScrollAnchoring?: boolean
    firstPaintBlockSize?: number
  }
}

// Keep a few screens ready ahead of fast scrolling on tall Desktop viewports.
// First paint is still sized to the viewport rather than this entire buffer.
export const CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS = {
  bufferRange: 3600,
  enable: true,
  enableScrollAnchoring: true,
  firstPaintBlockSize: 96,
} as const satisfies NonNullable<CapricornRuntimeOptions['virtualize']>

interface CapricornRuntimeChangeEvent {
  markdown: string
  mode: 'edit' | 'preview'
  type: 'change' | 'mode'
}

export interface CapricornEditorChangeEvent {
  composing?: boolean
  documentChanged?: boolean
  pending?: boolean
}

export interface CapricornSelectionBookmark {
  id: string
  text: string
  isCollapsed: boolean
  canInsertInline: boolean
  link: { key: string; href: string; title?: string } | null
  image: (CapricornImageInput & { key: string }) | null
}

export interface CapricornSelectionApi {
  capture: (nodeKey?: string) => CapricornSelectionBookmark | null
  getRect: (id: string) => { x: number; y: number; width: number; height: number } | null
  isValid: (id: string) => boolean
  restore: (id: string) => boolean
  release: (id?: string) => void
}

export interface CapricornInlineEditRequest {
  kind: 'link' | 'image'
  focus: boolean
  bookmark: CapricornSelectionBookmark
}

export interface CapricornRuntimeSession {
  execute?: (command: string, ...args: unknown[]) => void
  query?: <Result = unknown>(query: string, ...args: unknown[]) => Result
  keybindings: {
    validateConfiguration: (configuration: CapricornKeybindingConfiguration) => {
      ok: boolean
      diagnostics: readonly { message: string }[]
    }
  }
  readonly selection?: CapricornSelectionApi
  readonly commands: CapricornCommandApi
  readonly find: CapricornFindApi
  readonly headings: CapricornHeadingsApi
  readonly navigation?: CapricornNavigationApi
  readonly markdownSelection?: CapricornMarkdownSelectionApi
  readonly markdownEdits?: CapricornMarkdownEditsApi
  destroy: () => void
  export: (format?: 'html' | 'json' | 'markdown' | 'text') => Promise<string>
  focus: () => void
  getMarkdown: () => string
  /**
   * Returns a cached or cooperatively computed plain-text count. Implementations
   * must not synchronously export or traverse the whole document on the caller's
   * thread.
   */
  getStatistics?: (options?: { signal?: AbortSignal }) => Promise<CapricornDocumentStatistics>
  isComposing?: () => boolean
  getUiState: () => CapricornUiState
  setMarkdown: (markdown: string) => void
  setMode: (mode: 'edit' | 'preview') => void
  subscribe: (listener: (event: CapricornRuntimeChangeEvent) => void) => () => void
  subscribeDocumentChange?: (
    listener: (event: { composing?: boolean; pending?: boolean; revision: number }) => void,
  ) => () => void
  subscribeUiState: (listener: (state: CapricornUiState) => void) => () => void
  updateSettings: (settings: Partial<CapricornEditorSettings>) => void
  waitForResources: () => Promise<void>
}

export interface CapricornDocumentStatistics {
  characterCount: number
  nonWhitespaceCharacterCount: number
  wordCount: number
}

export type CapricornRuntimeFactory = (
  container: HTMLElement,
  options?: CapricornRuntimeOptions,
) => CapricornRuntimeSession

export interface CapricornRuntimeProgress {
  stage:
    | 'module-ready'
    | 'queued'
    | 'parse'
    | 'transfer'
    | 'hydrate'
    | 'plugins'
    | 'model'
    | 'index'
    | 'controller'
    | 'mount'
    | 'ready'
  elapsedMs: number
  completed?: number
  total?: number
  blockCount?: number
  durationMs?: number
  moduleState?: 'cold' | 'warm'
}

export interface CapricornRuntimeAsyncOptions extends CapricornRuntimeOptions {
  signal?: AbortSignal
}

export type CapricornRuntimeAsyncFactory = (
  container: HTMLElement,
  options?: CapricornRuntimeAsyncOptions,
) => Promise<CapricornRuntimeSession>

export const CAPRICORN_ASYNC_OPEN_THRESHOLD_BYTES = 256 * 1024

export function requiresAsyncCapricornOpen(markdown: string): boolean {
  // UTF-8 uses at least one and at most three bytes per UTF-16 code unit.
  // Avoid allocating a second complete buffer for ordinary large documents.
  if (markdown.length >= CAPRICORN_ASYNC_OPEN_THRESHOLD_BYTES) return true
  if (markdown.length * 3 < CAPRICORN_ASYNC_OPEN_THRESHOLD_BYTES) return false
  return new TextEncoder().encode(markdown).byteLength >= CAPRICORN_ASYNC_OPEN_THRESHOLD_BYTES
}

// Size overscan to the pane, not the monitor. Group nearby heights so that
// dragging the window edge does not remount table rows for every pixel.
export function getDesktopScrollBuffer(height: number) {
  if (height > 0 && height <= 800) return 2400
  if (height > 0 && height <= 1100) return 3000
  return CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS.bufferRange
}

export function getCapricornFirstPaintBlockSize(viewportHeight: number): number {
  return Math.max(
    1,
    Math.min(
      CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS.firstPaintBlockSize,
      Math.ceil((viewportHeight || 640) / 24) + 2,
    ),
  )
}

export interface CapricornRuntimeAdapter {
  readonly copilotCommand?: (action: 'request' | 'dismiss') => void
  readonly captureMarkdownEdit?: ReturnType<typeof createMarkdownEdit>
  readonly insertBlock?: ReturnType<typeof createCapricornBlockInsertApi>
  canInsertBlock?: () => boolean
  readonly resume?: ReturnType<typeof createCapricornResumeApi>
  resizeViewport?: (bufferRange: number) => void
  readonly markdownSelection?: ReturnType<typeof createCapricornMarkdownSelectionApi>
  captureEmbeddedCodeFocus?: () => EmbeddedCodeFocusSnapshot | null
  validateKeybindings: (configuration: CapricornKeybindingConfiguration) => {
    ok: boolean
    diagnostics: readonly { message: string }[]
  }
  getActiveHeadingId?: (
    headings: readonly CapricornHeading[],
    scrollEl: HTMLElement,
  ) => string | null
  getSelectionHeadingId?: (headings: readonly CapricornHeading[]) => string | null
  readonly selection?: CapricornSelectionApi
  requestInlineEdit?: (kind: 'link' | 'image', key?: string, focus?: boolean) => boolean
  subscribeInlineEdit?: (
    listener: (request: CapricornInlineEditRequest | null) => void,
  ) => () => void
  readonly commands: CapricornCommandApi
  readonly find: CapricornFindApi
  readonly headings: CapricornHeadingsApi
  destroy: (options?: { deferUnmount?: boolean }) => void
  export: (format?: 'html' | 'json' | 'markdown' | 'text') => Promise<string>
  focus: () => void
  getMarkdown: () => string
  getStatistics?: (options?: { signal?: AbortSignal }) => Promise<CapricornDocumentStatistics>
  isComposing: () => boolean
  getUiState: () => CapricornUiState
  requestImageInsert: () => Promise<boolean>
  setMarkdown: (markdown: string) => void
  setMode: (mode: 'edit' | 'preview') => void
  subscribeUiState: (listener: (state: CapricornUiState) => void) => () => void
  updateSettings: (settings: Partial<CapricornEditorSettings>) => void
  waitForResources: () => Promise<void>
}

export function createCapricornRuntimeAdapter({
  container,
  createRuntime,
  onChange,
  options: { markdown: initialMarkdown, onProgress, ...options },
}: {
  container: HTMLElement
  createRuntime: CapricornRuntimeFactory
  onChange: (event?: CapricornEditorChangeEvent) => void
  options: CapricornRuntimeOptions
}): CapricornRuntimeAdapter {
  const inlineEditListeners = new Set<(request: CapricornInlineEditRequest | null) => void>()
  let inlineBookmarkId: string | undefined
  const invalidateInlineEdit = () => {
    if (!inlineBookmarkId || session.selection?.isValid(inlineBookmarkId)) return
    inlineBookmarkId = undefined
    inlineEditListeners.forEach((listener) => listener(null))
  }
  const requestInlineEdit = (kind: 'link' | 'image', key?: string, focus = true) => {
    if (destroyed || !inlineEditListeners.size) return false
    const bookmark = session.selection?.capture(key)
    if (!bookmark) return false
    inlineBookmarkId = bookmark.id
    inlineEditListeners.forEach((listener) => listener({ kind, bookmark, focus }))
    return true
  }
  const session: CapricornRuntimeSession = createRuntime(container, {
    ...options,
    markdown: initialMarkdown,
    onProgress,
    commands: [...(options.commands ?? []), ...createCapricornTableRowCommands(() => session)],
    // Validate user settings before applying them to the mounted document.
    keybindingConfiguration: undefined,
    linkOpenMode: options.linkOpenMode ?? 'modifier',
    onEditInline: ({ kind, key, focus }) => requestInlineEdit(kind, key, focus),
  })
  const embeddedCodeFocus = trackEmbeddedCodeMirrorFocus(container)
  let applyingHostMarkdown = false
  let currentMarkdown = initialMarkdown ?? ''
  let markdownSnapshotDirty = false
  const getMarkdown = () => {
    if (destroyed || !markdownSnapshotDirty) return currentMarkdown
    currentMarkdown = session.getMarkdown()
    markdownSnapshotDirty = false
    return currentMarkdown
  }
  // The runtime starts at revision zero. A composition boundary can be the
  // first notification without changing the committed document.
  let documentRevision = 0
  let currentUiState: CapricornUiState
  let destroyed = false
  const uiStateListeners = new Set<(state: CapricornUiState) => void>()
  let unsubscribe: (() => void) | undefined
  let unsubscribeUiState: (() => void) | undefined
  const getStatistics = session.getStatistics
  const updateSettings = (settings: Partial<CapricornEditorSettings>) => {
    const { keybindingConfiguration, ...otherSettings } = settings
    const validation =
      keybindingConfiguration && session.keybindings.validateConfiguration(keybindingConfiguration)
    if (validation && !validation.ok) {
      options.onError?.(
        new Error(validation.diagnostics.map((diagnostic) => diagnostic.message).join('; ')),
      )
      if (Object.keys(otherSettings).length) session.updateSettings(otherSettings)
    } else {
      session.updateSettings(settings)
    }
  }
  const unmountAfterCommit = () => {
    try {
      session.destroy()
    } catch (error) {
      if (!options.onError) throw error
      options.onError(error)
    }
  }

  const destroySession: CapricornRuntimeAdapter['destroy'] = ({ deferUnmount } = {}) => {
    if (destroyed) return
    destroyed = true
    currentMarkdown = ''
    embeddedCodeFocus.destroy()
    session.selection?.release()
    inlineEditListeners.clear()
    uiStateListeners.clear()
    // A broken unsubscribe must not prevent the remaining resources from
    // being released, including during partial initialization.
    try {
      unsubscribe?.()
    } finally {
      unsubscribe = undefined
      try {
        unsubscribeUiState?.()
      } finally {
        unsubscribeUiState = undefined
        // The session unmounts its own React root with flushSync. Drop all host
        // subscriptions now, but never unmount that root inside a React commit.
        if (deferUnmount) queueMicrotask(unmountAfterCommit)
        else session.destroy()
      }
    }
  }

  try {
    if (options.keybindingConfiguration)
      updateSettings({ keybindingConfiguration: options.keybindingConfiguration })
    currentUiState = session.getUiState()
    unsubscribe = session.subscribeDocumentChange
      ? session.subscribeDocumentChange((event) => {
          invalidateInlineEdit()
          if (destroyed) return
          const documentChanged = documentRevision !== event.revision
          documentRevision = event.revision
          // setMarkdown publishes its replacement revision synchronously. Keep
          // that baseline even though the host-owned notification itself must
          // not be echoed back as a local edit. Otherwise the next composition
          // boundary at the same revision looks dirty.
          if (applyingHostMarkdown) return
          markdownSnapshotDirty ||= documentChanged
          onChange({
            ...(event.composing === undefined ? {} : { composing: event.composing }),
            documentChanged,
            pending: event.pending,
          })
        })
      : session.subscribe((event) => {
          invalidateInlineEdit()
          if (event.type !== 'change' || applyingHostMarkdown || destroyed) return
          currentMarkdown = event.markdown
          markdownSnapshotDirty = false
          onChange()
        })
    unsubscribeUiState = session.subscribeUiState((state) => {
      if (destroyed) return
      currentUiState = state
      uiStateListeners.forEach((listener) => listener(state))
    })
  } catch (error) {
    try {
      destroySession()
    } catch {
      // Preserve the initialization error for the host's Source Code fallback.
    }
    throw error
  }

  return {
    validateKeybindings: (configuration) =>
      session.keybindings.validateConfiguration(configuration),
    resume: createCapricornResumeApi(session),
    resizeViewport(bufferRange) {
      if (destroyed) return
      void getCapricornNavigation(session).resizeViewport(bufferRange).catch(options.onError)
    },
    copilotCommand: (action) => {
      if (destroyed || !options.copilot) return
      if (session.commands.runCopilot) session.commands.runCopilot(action)
      else session.execute?.('copilot.' + action)
    },
    captureMarkdownEdit: createMarkdownEdit(session, () => !destroyed),
    insertBlock: createCapricornBlockInsertApi(session, container, () => !destroyed),
    canInsertBlock: () => !destroyed && canInsertCapricornBlock(session),
    markdownSelection: createCapricornMarkdownSelectionApi(session, getMarkdown),
    captureEmbeddedCodeFocus: embeddedCodeFocus.capture,
    selection: session.selection,
    requestInlineEdit,
    subscribeInlineEdit(listener) {
      inlineEditListeners.add(listener)
      return () => {
        inlineEditListeners.delete(listener)
      }
    },
    commands: session.commands,
    find: session.find,
    headings: createCapricornHeadingsApi(session),
    getActiveHeadingId(headings, scrollEl) {
      return destroyed ? null : getCapricornActiveHeadingId(session, container, headings, scrollEl)
    },
    getSelectionHeadingId(headings) {
      return destroyed ? null : getCapricornSelectionHeadingId(session, headings)
    },
    destroy: destroySession,
    export(format) {
      return session.export(format)
    },
    focus() {
      if (!destroyed) session.focus()
    },
    getMarkdown,
    ...(getStatistics
      ? {
          getStatistics(requestOptions?: { signal?: AbortSignal }) {
            requestOptions?.signal?.throwIfAborted()
            if (destroyed) {
              return Promise.reject(new DOMException('Editor is not active.', 'AbortError'))
            }
            return getStatistics.call(session, requestOptions)
          },
        }
      : {}),
    isComposing() {
      return !destroyed && (session.isComposing?.() ?? false)
    },
    getUiState() {
      return currentUiState
    },
    async requestImageInsert() {
      if (session.selection && requestInlineEdit('image')) return true
      try {
        const result = await options.imageInsertHandler?.()
        if (!result || destroyed) return false
        session.commands.insertImage(typeof result === 'string' ? { src: result } : result)
        return true
      } catch (error) {
        options.onError?.(error)
        return false
      }
    },
    setMarkdown(markdown) {
      if (destroyed || (!markdownSnapshotDirty && currentMarkdown === markdown)) return
      currentMarkdown = markdown
      markdownSnapshotDirty = false
      applyingHostMarkdown = true
      try {
        session.setMarkdown(markdown)
      } finally {
        applyingHostMarkdown = false
        invalidateInlineEdit()
      }
    },
    setMode(mode) {
      if (!destroyed) session.setMode(mode)
    },
    updateSettings(settings) {
      if (!destroyed) updateSettings(settings)
    },
    subscribeUiState(listener) {
      if (destroyed) return () => undefined
      uiStateListeners.add(listener)
      return () => uiStateListeners.delete(listener)
    },
    waitForResources() {
      return destroyed ? Promise.resolve() : session.waitForResources()
    },
  }
}

export async function createCapricornRuntimeAdapterAsync({
  container,
  createRuntime,
  onChange,
  options: { markdown, onProgress, signal, ...options },
}: {
  container: HTMLElement
  createRuntime: CapricornRuntimeAsyncFactory
  onChange: (event?: CapricornEditorChangeEvent) => void
  options: CapricornRuntimeAsyncOptions
}): Promise<CapricornRuntimeAdapter> {
  signal?.throwIfAborted()
  const inlineEditBridge: { current?: CapricornRuntimeAdapter } = {}
  const session: CapricornRuntimeSession = await createRuntime(container, {
    ...options,
    markdown,
    onProgress,
    signal,
    commands: [...(options.commands ?? []), ...createCapricornTableRowCommands(() => session)],
    keybindingConfiguration: undefined,
    linkOpenMode: options.linkOpenMode ?? 'modifier',
    onEditInline: ({ kind, key, focus }) =>
      inlineEditBridge.current?.requestInlineEdit?.(kind, key, focus),
  })
  if (signal?.aborted) {
    session.destroy()
    signal.throwIfAborted()
  }
  // Reuse the same ownership, revision, subscription and snapshot semantics;
  // only session creation differs between the two paths.
  const adapter = createCapricornRuntimeAdapter({
    container,
    createRuntime: () => session,
    onChange,
    options: { ...options, markdown },
  })
  inlineEditBridge.current = adapter
  return adapter
}

let loadedRuntimeFactory: CapricornRuntimeFactory | undefined
let loadedRuntimeAsyncFactory: CapricornRuntimeAsyncFactory | undefined
let prewarmRuntime: (() => void | Promise<void>) | undefined
let prewarmRuntimePromise: Promise<void> | undefined
let runtimeFactoryPromise: Promise<CapricornRuntimeFactory> | undefined

export function getLoadedCapricornRuntimeFactory(): CapricornRuntimeFactory | undefined {
  return loadedRuntimeFactory
}

export function loadCapricornRuntimeFactory(): Promise<CapricornRuntimeFactory> {
  if (!isCapricornRuntimeAvailable) {
    return Promise.reject(new Error('The Capricorn runtime is not installed or is invalid.'))
  }

  if (!runtimeFactoryPromise) {
    runtimeFactoryPromise = Promise.all([
      import('virtual:markflowy-capricorn-runtime'),
      loadEmbeddedCodeMirrorViewResolver(),
    ])
      .then(([runtimeModule]) => {
        if (typeof runtimeModule.createCapricornRuntime !== 'function') {
          throw new TypeError('The Capricorn package does not expose createCapricornRuntime.')
        }

        loadedRuntimeFactory = runtimeModule.createCapricornRuntime as CapricornRuntimeFactory
        loadedRuntimeAsyncFactory =
          'createCapricornRuntimeAsync' in runtimeModule &&
          typeof runtimeModule.createCapricornRuntimeAsync === 'function'
            ? (runtimeModule.createCapricornRuntimeAsync as CapricornRuntimeAsyncFactory)
            : undefined
        prewarmRuntime =
          'prewarmCapricornRuntime' in runtimeModule &&
          typeof runtimeModule.prewarmCapricornRuntime === 'function'
            ? (runtimeModule.prewarmCapricornRuntime as () => void | Promise<void>)
            : undefined
        return loadedRuntimeFactory
      })
      .catch((error: unknown) => {
        runtimeFactoryPromise = undefined
        throw error
      })
  }

  return runtimeFactoryPromise
}

export async function loadCapricornRuntimeAsyncFactory(): Promise<CapricornRuntimeAsyncFactory> {
  await loadCapricornRuntimeFactory()
  if (!loadedRuntimeAsyncFactory) {
    throw new Error(
      'This Capricorn runtime does not support background document preparation. Upgrade the private runtime to open large Markdown files in WYSIWYG mode.',
    )
  }
  return loadedRuntimeAsyncFactory
}

export async function preloadCapricornRuntimeFactory(): Promise<void> {
  // Guard here as well as at startup so future callers cannot accidentally
  // preload the unavailable-package stub or turn an optional module into a dependency.
  if (!isCapricornRuntimeAvailable) return

  try {
    await loadCapricornRuntimeFactory()
    // The runtime owns one bounded idle Worker. This only discovers the
    // optional capability; old packages still preload their synchronous entry.
    if (prewarmRuntime && !prewarmRuntimePromise) {
      prewarmRuntimePromise = Promise.resolve()
        .then(() => prewarmRuntime?.())
        .then(() => undefined)
        .catch(() => undefined)
    }
    const pendingPrewarm = prewarmRuntimePromise
    try {
      await pendingPrewarm
    } finally {
      // Share only concurrent handshakes. The runtime may park its idle Worker,
      // so a later preload must be allowed to request a fresh readiness check.
      if (prewarmRuntimePromise === pendingPrewarm) prewarmRuntimePromise = undefined
    }
  } catch {
    // Preloading is best effort. An actual editor mount owns error reporting
    // and the Source Code fallback, and may retry a failed module request.
  }
}
