import { SemanticThemeContext } from '@/themes/context'
import { useSnippetLibrary } from '@/features/snippets/store'
import { getVisibleSnippets } from '@/features/snippets/builtins'
import type { CapricornSnippetKind } from '@/features/snippets/types'
import { markStartupInteractive } from '@/startup/interactive'
import { observeStartupEditable } from '@/startup/observeEditable'
import { takeStartupDocumentRead } from '@/startup/prepareEditor'
import { recordStartupEditor } from '@/startup/performance'
import {
  observeHistoryFile,
  endHistoryBatch,
  protectLocalEdit,
  historyFileSaved,
  historyWorkspaceForPath,
  isHistoryAutosavePaused,
  releaseClosedFileContent,
} from '@/services/local-history'
import { isDraftRecoveryPending } from '@/services/draftRecoveryState'
import { bindEditorResume, bindSourceEditorResume } from './editorResume'
import { captureEditorModeFocus } from './editorModeFocus'
import { editorAutomationRegistry, type EditorAutomationHandle } from './editorAutomationRegistry'
import { exportHtmlDocument } from './exportHtmlDocument'
import { paragraphIndentationStyle } from './paragraphIndentation'
import { setSourceCodeEditor, sourceCodeViewRegistry } from './sourceCodeEditorRegistry'
import {
  reportEditorSearchLoadFailure,
  searchPreviewOwnsFocus,
  useEditorSearchStore,
} from './editorSearchStore'
import { commandRegistry } from '@/commands'
import { capricornClipboard, handleCapricornClipboardResult } from './capricornClipboard'
import { AppEditorThemeProvider } from '@/AppThemeProvider'
import { EditorThemeContext } from '@/editorThemeContext'
import { ThemeContext } from 'styled-components'
import { createImageExportSurface } from './imageExportSurface'
import { getCapricornRuntimeInput } from './capricornRuntimeDom'
import { EVENT } from '@/constants'
import { getEditorContentWidth } from '@/constants/editorWidth'
import {
  EditorViewType,
  isCapricornView as isCapricornEditorView,
  type EditorViewTarget,
  type EditorViewTypeValue,
} from '@/constants/editorViewType'
import { capricornRuntimeEntrySha256, capricornRuntimeVersion } from '@/constants/capricornRuntime'
import { clipboardRead } from '@/helper/clipboard'
import { createShortcutMatcher } from '@/helper/bindkeys'
import { countNonWhitespaceCharacters } from '@/helper/editorCounter'
import bus from '@/helper/eventBus'
import useFileCacheStore, {
  deleteFileObject,
  delSaveOpenedEditorEntries,
  getFileIdsByPathIdentity,
  getFileObject,
  getFileObjectByPath,
  getFileObjects,
  setSaveOpenedEditorEntries,
  updateFileObject,
} from '@/helper/files'
import useFileTextDirectionStore, {
  getFileTextDirectionKey,
  normalizeEditorTextDirection,
} from '@/stores/useFileTextDirectionStore'
import {
  canvasDataToBinary,
  FileResultCode,
  type FileSysResult,
  getFileNameFromPath,
  getFolderPathFromPath,
  updateFile,
  type IFile,
} from '@/helper/filesys'
import { isSupportedMode, type FileTypeConfig } from '@/helper/fileTypeHandler'
import { prepareResourcesForExport } from './imageExportResources'
import { preserveClonedArabicWords } from './imageExportText'
import { logger } from '@/helper/logger'
import { formatTextFileError, getTextFileErrorCode } from './text-encoding/textFileError'
import {
  comparePathRelation,
  findPathCollisions,
  memoizePathRelationResolver,
  type PathRelationResolver,
} from '@/helper/physicalPathIdentity'
import { useEditorKeybindingStore } from '@/hooks/useKeyboard'
import {
  capricornClipboardCommands,
  createCapricornKeybindingConfiguration,
} from './capricornKeybindings'
import { normalizeClonedExportColors } from './exportColors'
import { i18n, useTranslation } from '@/i18n'
import { isPristineDocument } from '@/services/pristine-document'
import { captureException } from '@/services/error-reporting'
import { useEditorStateStore, useEditorStore } from '@/stores'
import useRecentFilesStore from '@/stores/useRecentFilesStore'
import useAppSettingStore from '@/stores/useAppSettingStore'
import useEditorCounterStore from '@/stores/useEditorCounterStore'
import useEditorViewTypeStore, { selectEditorViewType } from '@/stores/useEditorViewTypeStore'
import useExternalFileChangeStore, {
  isExternalFileSaveBlocked,
} from '@/stores/useExternalFileChangeStore'
import useThemeStore from '@/stores/useThemeStore'
import { invoke } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import classNames from 'classnames'
import type html2canvas from 'html2canvas'
import { debounce, type DebouncedFunc } from 'lodash'
import {
  memo,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useContext,
  useSyncExternalStore,
} from 'react'
import { flushSync } from 'react-dom'
import { PreviewBoundary } from './preview/PreviewBoundary'
import { useUnmount } from 'react-use'
import type {
  EditorDelegate,
  EditorChangeEventParams,
  EditorChangeHandler,
  EditorContext,
  EditorRef,
  MfCodemirrorView,
  EditorProps as MfEditorProps,
} from 'rme'
import { AsyncSurface } from '@/components/AsyncSurface'
import { RmeThemeProvider } from './RmeThemeProvider'
import { useRmeRuntime } from './useRmeRuntime'
import type { RmeRuntime } from './rmeRuntime'
import { resolveCodeEditorPreferences } from './codeEditorSettings'
import { useCodeEditorPreferences } from './useCodeEditorPreferences'
import { updateEmbeddedCodeSettings, updateSourceCodeSettings } from './rmeCodeEditorSettings'
import { toast } from 'zens'
import {
  createWysiwygDelegateOptions,
  getCurrentEditorInsertDateFormat,
  normalizeLivePreviewBlockBehavior,
} from './createWysiwygDelegateOptions'
import { closeCleanPhysicalAliases } from './closeCleanPhysicalAliases'
import { createDeferredLatestPublisher } from './deferredLatestPublisher'
import { getEditorSnapshotTiming } from './editorSnapshotTiming'
import { editorSnapshotRegistry } from './editorSnapshotRegistry'
import {
  beginEditorOpenMeasurement,
  finishEditorOpenMeasurement,
  getEditorOpenMeasurement,
  measureEditorSnapshot,
  observeEditorFirstPaint,
  recordEditorInteractionMeasurement,
  recordEditorOpenContent,
  recordEditorOpenStage,
  shouldCoalesceEditorSnapshots,
  startEditorInteractionMeasurement,
} from './editorPerformanceDiagnostics'
import { EditorWrapper } from './EditorWrapper'
import { EDITOR_CSS_SCOPE_CLASS } from '@/themes/editorCssScope'
import {
  CapricornEditor,
  type CapricornEditorHandle,
  type CapricornRuntimeRequestIdentity,
} from './CapricornEditor'
import {
  CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS,
  getLoadedCapricornRuntimeFactory,
  loadCapricornRuntimeFactory,
  type CapricornEditorChangeEvent,
  type CapricornLocalizationAdapter,
  type CapricornRuntimeAdapter,
  type CapricornRuntimeOptions,
  type CapricornRuntimeProgress,
} from './capricornRuntimeAdapter'
import { createCapricornStatisticsScheduler } from './capricornStatisticsScheduler'
import { capricornEditorInstanceRegistry, setCapricornEditor } from './capricornEditorRegistry'
import { openEditorLink } from './openEditorLink'
import { conditionalWriteExpectedIfAllowed, getFileWriteRevision } from './conditionalFileWrite'
import { EditorInstanceLifecycle } from './editorInstanceLifecycle'
import {
  EXTERNAL_FILE_CONTENT_SYNC_EVENT,
  type ExternalFileContentSyncPayload,
  markExternalFileConflict,
  releaseExternalFileChange,
} from './externalFileChanges'
import { fileSaveCoordinator } from './fileSaveCoordinator'
import { readStableFileSnapshot } from './fileSnapshot'
import { InstanceResourceRegistry, type ResourceRemoval } from './instanceResourceRegistry'
import { runReservedSaveAs, type SaveAsCollisionSet } from './runReservedSaveAs'
import { runQueuedFileWrite } from './runQueuedFileWrite'
import { runSaveOperation } from './runSaveOperation'
import { getSaveAsCollisionIds } from './saveAsCollision'
import { savePathCoordinator } from './savePathCoordinator'
import { useDebouncedAutosave } from './useDebouncedAutosave'
import { useRemoteImageResources } from './useRemoteImageResources'
import { PdfPrintController } from './pdf-print/PdfPrintController'
import { PandocExportController } from './pandoc-export/PandocExportController'
import { WarningHeader } from './styles'

const TEXT_EDITOR_CONTENT_SYNC_EVENT = 'editor_content_sync'
const EXPORT_RESOURCE_TIMEOUT_MS = 15_000
const editorInstanceLifecycle = new EditorInstanceLifecycle()
let textEditorInstanceSeq = 0
let html2canvasPromise: Promise<typeof html2canvas> | undefined

const capricornLocalization: CapricornLocalizationAdapter = {
  getDirection: () => (i18n.dir() === 'rtl' ? 'rtl' : 'ltr'),
  getLocale: () => i18n.resolvedLanguage || i18n.language || 'en',
  subscribe(listener) {
    i18n.on('languageChanged', listener)
    return () => i18n.off('languageChanged', listener)
  },
  translate: ({ defaultValue, key, values }) =>
    i18n.t(`capricorn.${key}`, { defaultValue, ...values }),
}

interface TextEditorContentSyncPayload {
  fileId: string
  sourceInstanceId: string
  content: string
}

interface PendingRmeEditorSnapshot {
  delegate: EditorDelegate
  doc: EditorChangeEventParams['state']['doc']
  kind: 'rme'
  mode: 'coalesced' | 'immediate'
}

interface PendingCapricornEditorSnapshot {
  documentSize: number
  getMarkdown: () => string
  kind: 'capricorn'
  mode: 'coalesced'
}

type PendingEditorSnapshot = PendingCapricornEditorSnapshot | PendingRmeEditorSnapshot

type TextEditorRef = EditorRef & {
  waitForPendingResources: () => Promise<void>
}

async function waitForEditorResourcesForExport(editor: TextEditorRef | null): Promise<void> {
  const pendingResources = editor?.waitForPendingResources()
  if (!pendingResources) {
    return
  }

  let timeoutHandle: number | undefined
  const timeout = new Promise<never>((_, reject) => {
    timeoutHandle = window.setTimeout(() => {
      reject(new Error('Timed out waiting for Preview images'))
    }, EXPORT_RESOURCE_TIMEOUT_MS)
  })

  try {
    await Promise.race([pendingResources, timeout])
  } finally {
    if (timeoutHandle !== undefined) {
      window.clearTimeout(timeoutHandle)
    }
  }
}

function collectTreeFiles(files: IFile[]): IFile[] {
  return files.flatMap((file) => [file, ...collectTreeFiles(file.children ?? [])])
}

function getPhysicalIdentityCandidates(path: string): { files: IFile[]; signature: string } {
  const editorStore = useEditorStore.getState()
  const identitySensitiveIds = new Set(editorStore.opened)
  useEditorStateStore.getState().idStateMap.forEach((state, fileId) => {
    if (state.hasUnsavedChanges) identitySensitiveIds.add(fileId)
  })
  const targetNameKey = getFileNameFromPath(path).normalize('NFC').toLocaleLowerCase('en-US')
  const files = [...getFileObjects(), ...collectTreeFiles(editorStore.folderData ?? [])].filter(
    (file) => {
      if (identitySensitiveIds.has(file.id)) return true
      if (!file.path) return false

      // Case/Unicode aliases share a filename key, while the backend identity
      // check remains the final authority and avoids false positives on a
      // case-sensitive POSIX volume.
      return (
        getFileNameFromPath(file.path).normalize('NFC').toLocaleLowerCase('en-US') === targetNameKey
      )
    },
  )

  const signature = Array.from(
    new Map(files.map((file) => [file.id, `${file.id}\0${file.path ?? ''}`])).values(),
  )
    .sort()
    .join('\0')
  return { files, signature }
}

function collectSaveAsReplaceIds(path: string, sourceId: string): string[] {
  const editorStore = useEditorStore.getState()
  return getSaveAsCollisionIds({
    cachedTargetId: getFileObjectByPath(path)?.id,
    pathTargetIds: getFileIdsByPathIdentity(path),
    sourceId,
    treeTargetId: editorStore.getFileNodeByPath(path)?.id,
  })
}

async function collectSaveAsCollisions(
  path: string,
  sourceId: string,
  comparePaths: PathRelationResolver,
): Promise<SaveAsCollisionSet> {
  let physicalCollisions: Awaited<ReturnType<typeof findPathCollisions>>

  while (true) {
    const candidates = getPhysicalIdentityCandidates(path)
    physicalCollisions = await findPathCollisions(path, candidates.files, comparePaths)
    if (getPhysicalIdentityCandidates(path).signature === candidates.signature) break
  }

  const replaceIds = Array.from(
    new Set([
      ...collectSaveAsReplaceIds(path, sourceId),
      ...physicalCollisions.replaceFiles.map((file) => file.id),
    ]),
  )
  return {
    protectedIds: Array.from(
      new Set([...replaceIds, ...physicalCollisions.protectedFiles.map((file) => file.id)]),
    ),
    replaceIds,
  }
}

function setTextEditorSaveHandler(
  fileId: string,
  instanceId: string,
  saveHandler: () => Promise<boolean>,
  shouldPromote: boolean,
) {
  const registration = textEditorSaveHandlerRegistry.register(fileId, instanceId, saveHandler)
  const current = shouldPromote
    ? textEditorSaveHandlerRegistry.promote(fileId, instanceId)
    : registration.currentChanged
      ? registration.current
      : undefined

  if (current) setSaveOpenedEditorEntries(fileId, current)
}

function deleteTextEditorSaveHandler(fileId: string, instanceId: string) {
  const removal = textEditorSaveHandlerRegistry.remove(fileId, instanceId)
  if (!removal.currentChanged) return

  if (removal.current) setSaveOpenedEditorEntries(fileId, removal.current)
  else delSaveOpenedEditorEntries(fileId)
}

const requestIdle = (callback: () => void): number => {
  if ('requestIdleCallback' in window) {
    return window.requestIdleCallback(callback, { timeout: 1000 }) as unknown as number
  }
  return setTimeout(callback, 0) as unknown as number
}

const cancelIdle = (handle: number) => {
  if ('cancelIdleCallback' in window) {
    window.cancelIdleCallback(handle)
    return
  }
  clearTimeout(handle)
}

type SaveHandlerParams = {
  /**
   * when active is true, saveHandler will save the file content to disk.
   * when active is false, saveHandler will save when editor is active.
   */
  active?: boolean
  autosave?: boolean
  expectedContent?: string
  onSuccess?: () => void
  onFinally?: () => void
}

enum TextEditorStatus {
  LOADING,
  SUCCESS,
  NOTEXIST,
  READERROR,
  BINARY,
}

export { sourceCodeCodemirrorViewMap } from './sourceCodeEditorRegistry'

const editorDelegateRegistry = new InstanceResourceRegistry<EditorDelegate<any>>()
const editorContextRegistry = new InstanceResourceRegistry<EditorContext>()
const textEditorSaveHandlerRegistry = new InstanceResourceRegistry<() => Promise<boolean>>()

function registerCompatibilityResource<T>(
  registry: InstanceResourceRegistry<T>,
  fileId: string,
  instanceId: string,
  resource: T,
  shouldPromote: boolean,
  setCurrent: (current: T) => void,
  groupId?: string,
) {
  const registration = registry.register(fileId, instanceId, resource, groupId)
  const current = shouldPromote
    ? registry.promote(fileId, instanceId)
    : registration.currentChanged
      ? registration.current
      : undefined

  if (current !== undefined) {
    setCurrent(current)
  }
}

function registerEditorDelegateResource(
  fileId: string,
  instanceId: string,
  delegate: EditorDelegate<any>,
  shouldPromote: boolean,
) {
  registerCompatibilityResource(
    editorDelegateRegistry,
    fileId,
    instanceId,
    delegate,
    shouldPromote,
    (current) => useEditorStore.getState().setEditorDelegate(fileId, current),
  )
}

function updateRmeKeybindings(
  context: EditorContext,
  keymap: Record<string, string | readonly string[]>,
) {
  for (const extension of context.manager.extensions) {
    if (extension.name === 'keyboardSettings') {
      const options = { shortcuts: keymap, createShortcutMatcher }
      extension.setOptions(options)
    }
    if (extension.name === 'codeMirror') {
      const options = {
        commandKeymapOptions: {
          createShortcutMatcher,
          disableAllBuildInShortcuts: true,
          overrideShortcutMap: keymap,
          clipboardReadFunction: clipboardRead,
          currentDateFormat: getCurrentEditorInsertDateFormat,
        },
      }
      extension.setOptions(options)
    }
  }
}

function registerEditorContextResource(
  fileId: string,
  instanceId: string,
  context: EditorContext,
  shouldPromote: boolean,
) {
  const keyboardState = useEditorKeybindingStore.getState()
  if (keyboardState.editorKeybindingsLoaded)
    updateRmeKeybindings(context, keyboardState.editorKeybingMap)
  registerCompatibilityResource(
    editorContextRegistry,
    fileId,
    instanceId,
    context,
    shouldPromote,
    (current) => useEditorStore.getState().setEditorCtx(fileId, current),
  )
}

function registerSourceCodeViewResource(
  fileId: string,
  instanceId: string,
  view: MfCodemirrorView,
  shouldPromote: boolean,
  groupId?: string,
) {
  registerCompatibilityResource(
    sourceCodeViewRegistry,
    fileId,
    instanceId,
    view,
    shouldPromote,
    (current) => setSourceCodeEditor(fileId, current),
    groupId,
  )
}

function registerCapricornEditorResource(
  fileId: string,
  instanceId: string,
  editor: CapricornRuntimeAdapter,
  shouldPromote: boolean,
  groupId?: string,
) {
  registerCompatibilityResource(
    capricornEditorInstanceRegistry,
    fileId,
    instanceId,
    editor,
    shouldPromote,
    (current) => setCapricornEditor(fileId, current),
    groupId,
  )
}

function promoteEditorInstanceResources(fileId: string, instanceId: string) {
  const store = useEditorStore.getState()
  const delegate = editorDelegateRegistry.promote(fileId, instanceId)
  const context = editorContextRegistry.promote(fileId, instanceId)
  const sourceCodeView = sourceCodeViewRegistry.promote(fileId, instanceId)
  const capricornEditor = capricornEditorInstanceRegistry.promote(fileId, instanceId)

  if (delegate === undefined) store.clearEditorDelegate(fileId)
  else store.setEditorDelegate(fileId, delegate)

  if (context === undefined) store.clearEditorCtx(fileId)
  else store.setEditorCtx(fileId, context)

  if (sourceCodeView === undefined) setSourceCodeEditor(fileId, undefined)
  else setSourceCodeEditor(fileId, sourceCodeView)

  setCapricornEditor(fileId, capricornEditor)

  const saveHandler = textEditorSaveHandlerRegistry.promote(fileId, instanceId)
  if (saveHandler === undefined) delSaveOpenedEditorEntries(fileId)
  else setSaveOpenedEditorEntries(fileId, saveHandler)
}

function syncResourceRemoval<T>(
  removal: ResourceRemoval<T>,
  setCurrent: (current: T) => void,
  clearCurrent: () => void,
) {
  if (!removal.currentChanged) return

  if (removal.current === undefined) {
    clearCurrent()
  } else {
    setCurrent(removal.current)
  }
}

function unregisterSourceCodeViewResource(fileId: string, instanceId: string) {
  const removal = sourceCodeViewRegistry.remove(fileId, instanceId)
  syncResourceRemoval(
    removal,
    (current) => setSourceCodeEditor(fileId, current),
    () => setSourceCodeEditor(fileId, undefined),
  )
}

function unregisterCapricornEditorResource(fileId: string, instanceId: string) {
  const removal = capricornEditorInstanceRegistry.remove(fileId, instanceId)
  syncResourceRemoval(
    removal,
    (current) => setCapricornEditor(fileId, current),
    () => setCapricornEditor(fileId, undefined),
  )
}

function clearSwitchingEditorContextResource(fileId: string, instanceId: string) {
  const switchingContext = editorContextRegistry.get(fileId, instanceId)
  const store = useEditorStore.getState()

  if (switchingContext && store.getEditorCtx(fileId) === switchingContext) {
    store.clearEditorCtx(fileId)
  }
}

function unregisterRmeEditorResources(fileId: string, instanceId: string) {
  const delegateRemoval = editorDelegateRegistry.remove(fileId, instanceId)
  const contextRemoval = editorContextRegistry.remove(fileId, instanceId)
  const store = useEditorStore.getState()

  syncResourceRemoval(
    delegateRemoval,
    (current) => store.setEditorDelegate(fileId, current),
    () => store.clearEditorDelegate(fileId),
  )
  syncResourceRemoval(
    contextRemoval,
    (current) => store.setEditorCtx(fileId, current),
    () => store.clearEditorCtx(fileId),
  )
}

function unregisterEditorInstanceResources(fileId: string, instanceId: string) {
  const delegateRemoval = editorDelegateRegistry.remove(fileId, instanceId)
  const contextRemoval = editorContextRegistry.remove(fileId, instanceId)
  const sourceCodeViewRemoval = sourceCodeViewRegistry.remove(fileId, instanceId)
  const capricornEditorRemoval = capricornEditorInstanceRegistry.remove(fileId, instanceId)

  const store = useEditorStore.getState()
  syncResourceRemoval(
    delegateRemoval,
    (current) => store.setEditorDelegate(fileId, current),
    () => store.clearEditorDelegate(fileId),
  )
  syncResourceRemoval(
    contextRemoval,
    (current) => store.setEditorCtx(fileId, current),
    () => store.clearEditorCtx(fileId),
  )
  syncResourceRemoval(
    sourceCodeViewRemoval,
    (current) => setSourceCodeEditor(fileId, current),
    () => setSourceCodeEditor(fileId, undefined),
  )
  syncResourceRemoval(
    capricornEditorRemoval,
    (current) => setCapricornEditor(fileId, current),
    () => setCapricornEditor(fileId, undefined),
  )
}

function canvasToExportDataUrl(canvas: HTMLCanvasElement) {
  return canvas.toDataURL('image/jpeg', 0.95)
}

async function loadHtml2Canvas() {
  html2canvasPromise ??= import('html2canvas')
    .then((module) => module.default)
    .catch((error) => {
      html2canvasPromise = undefined
      throw error
    })

  return html2canvasPromise
}

async function renderElementToImageDataUrl(element: HTMLElement) {
  const html2canvas = await loadHtml2Canvas()
  const canvas = await html2canvas(element, {
    allowTaint: false,
    foreignObjectRendering: false,
    imageTimeout: EXPORT_RESOURCE_TIMEOUT_MS,
    logging: false,
    useCORS: true,
    ignoreElements: (candidate: Element) => candidate.tagName.toLowerCase() === 'iframe',
    onclone: (doc, root) => {
      normalizeClonedExportColors(doc, root)
      preserveClonedArabicWords(root)
    },
  })
  return canvasToExportDataUrl(canvas)
}

const HtmlPreview = lazy(() => import('./preview/HtmlPreview'))

function TextEditor(props: TextEditorProps) {
  const { id, active, visible = active, fileTypeConfig, groupId, onLoadingChange } = props
  const isHtml = fileTypeConfig.type === 'html'
  const isCapricornView = useCallback(
    (mode: EditorViewTypeValue) =>
      fileTypeConfig.type === 'markdown' && isCapricornEditorView(mode),
    [fileTypeConfig.type],
  )
  const cachedFile = getFileObject(id)
  const lastKnownFileRef = useRef<IFile | undefined>(cachedFile)
  if (cachedFile) {
    lastKnownFileRef.current = cachedFile
  }
  const { name: currentFileName, path: currentFilePath } =
    cachedFile ?? lastKnownFileRef.current!
  const curFile = { id, name: currentFileName, path: currentFilePath }
  const filePath = useFileCacheStore((state) => state.entries[id]?.path)
  const workspacePath = useEditorStore((state) => state.folderData?.[0]?.path)
  const instanceIdRef = useRef<string | undefined>(undefined)
  if (!instanceIdRef.current) {
    textEditorInstanceSeq += 1
    instanceIdRef.current = `text-editor-${textEditorInstanceSeq}`
  }
  const editorWrapperRef = useRef<HTMLDivElement>(null)
  const automationHandleRef = useRef<EditorAutomationHandle | null>(null)
  const cliRuntimeErrorRef = useRef<string | undefined>(undefined)
  const [runtimePending, setRuntimePending] = useState(true)
  const [resumeSource, setResumeSource] = useState<MfCodemirrorView | null>(null)
  const [resumeCapricorn, setResumeCapricorn] = useState<CapricornRuntimeAdapter | null>(null)
  const activeRef = useRef(active)
  activeRef.current = active
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const getSavePathReservationSnapshot = useCallback(
    () => savePathCoordinator.isFileReserved(id, getFileObject(id)?.path),
    [id],
  )
  const savePathReserved = useSyncExternalStore(
    savePathCoordinator.subscribe,
    getSavePathReservationSnapshot,
    () => false,
  )
  const createDelegate = useCallback(
    (runtime: RmeRuntime, sourceCodeLanguage?: string) => {
      const currentSettingData = useAppSettingStore.getState().settingData
      return runtime.createSourceCodeDelegate({
        ...{ codemirrorOptions: resolveCodeEditorPreferences(currentSettingData).source },
        language: sourceCodeLanguage,
        disableAllBuildInShortcuts: true,
        overrideShortcutMap: useEditorKeybindingStore.getState().editorKeybingMap,
        clipboardReadFunction: clipboardRead,
        currentDateFormat: getCurrentEditorInsertDateFormat,
        onCodemirrorViewLoad: (cmView) => {
          updateSourceCodeSettings(
            cmView,
            resolveCodeEditorPreferences(useAppSettingStore.getState().settingData).source,
          )
          setResumeSource(cmView)
          registerSourceCodeViewResource(id, instanceIdRef.current!, cmView, activeRef.current, groupId)
          if (activeRef.current && fileTypeConfig.type === 'markdown' && commandRegistry.hasCommand('app:toc_refresh')) {
            commandRegistry.execute('app:toc_refresh')
          }
        },
        typewriterScroll: {
          enabled: currentSettingData.editor_typewriter_scroll,
        },
      })
    },
    [id, groupId, fileTypeConfig.type],
  )
  const [status, setStatus] = useState(TextEditorStatus.LOADING)
  useEffect(() => {
    if (active && status !== TextEditorStatus.LOADING && status !== TextEditorStatus.SUCCESS) {
      reportEditorSearchLoadFailure(id, groupId)
    }
  }, [active, status, id, groupId])

  const insertNodeToFolderData = useEditorStore((state) => state.insertNodeToFolderData)
  const { t } = useTranslation()
  const autosave = useAppSettingStore((state) => state.settingData.autosave)
  const dirtyForAutosave = useEditorStateStore(
    (state) => state.idStateMap.get(id)?.hasUnsavedChanges,
  )
  const codeBlockLineWrapping = useAppSettingStore(
    (state) => state.settingData.wysiwyg_editor_codemirror_line_wrap ?? true,
  )
  const codeEditorPreferences = useCodeEditorPreferences()
  const autosaveInterval = useAppSettingStore((state) => state.settingData.autosave_interval)
  const editorContentWidth = useAppSettingStore((state) => getEditorContentWidth(state.settingData))
  const editorCaretAnimation = useAppSettingStore(
    (state) => state.settingData.editor_caret_animation === true,
  )
  const editorFocusMode = useAppSettingStore(
    (state) => state.settingData.editor_focus_mode === true,
  )
  const linkEditMode = useAppSettingStore((state) =>
    state.settingData.editor_link_edit_mode === 'markdown' ? 'markdown' : 'popover',
  )
  const globalTextDirection = useAppSettingStore((state) =>
    normalizeEditorTextDirection(state.settingData.editor_text_direction),
  )
  const textDirectionKey = getFileTextDirectionKey(id, filePath)
  const textDirection = useFileTextDirectionStore(
    (state) => state.directions[textDirectionKey] ?? globalTextDirection,
  )
  const editorPlaceholder = useAppSettingStore((state) => state.settingData.editor_placeholder)
  const semanticTheme = useContext(SemanticThemeContext)
  const editorThemeConfig = useContext(EditorThemeContext)
  const theme = useContext(ThemeContext) ?? editorThemeConfig?.token
  const editorSourceFontSize = useAppSettingStore(
    (state) => state.settingData.editor_source_font_size,
  )
  const editorSourceLineHeight = useAppSettingStore(
    (state) => state.settingData.editor_source_line_height,
  )
  const editorRootFontSize = useAppSettingStore((state) => state.settingData.editor_root_font_size)
  const editorRootLineHeight = useAppSettingStore(
    (state) => state.settingData.editor_root_line_height,
  )
  const editorFirstLineIndent = useAppSettingStore(
    (state) => state.settingData.editor_first_line_indent === true,
  )
  const editorTypewriterScroll = useAppSettingStore(
    (state) => state.settingData.editor_typewriter_scroll,
  )
  const livePreviewBlockBehavior = useAppSettingStore((state) =>
    normalizeLivePreviewBlockBehavior(state.settingData.wysiwyg_editor_live_preview_block_behavior),
  )
  const sourceCodeEditorSpellcheck = useAppSettingStore(
    (state) => state.settingData.source_code_editor_spellcheck,
  )
  const wysiwygEditorSpellcheck = useAppSettingStore(
    (state) => state.settingData.wysiwyg_editor_spellcheck,
  )
  const editorColorScheme = useThemeStore((state) => state.curTheme.mode)
  const editorKeybingMap = useEditorKeybindingStore((state) => state.editorKeybingMap)
  const editorKeybindingsLoaded = useEditorKeybindingStore((state) => state.editorKeybindingsLoaded)
  const remoteImages = useRemoteImageResources(id)
  const delegateOptions = useMemo(
    () => createWysiwygDelegateOptions(id, remoteImages),
    // The factory reads stores directly; subscriptions invalidate its settings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      id,
      remoteImages,
      editorPlaceholder,
      editorTypewriterScroll,
      livePreviewBlockBehavior,
      editorKeybingMap,
      codeEditorPreferences.rmeEmbedded,
    ],
  )
  const resolveTypography = () => {
    const themeFontSize = semanticTheme?.['font.editor.size'] ?? `${editorRootFontSize ?? 16}px`
    const sourceFontSize = semanticTheme?.['font.source.size'] ?? `${editorSourceFontSize ?? 15}px`
    const sourceLineHeight =
      semanticTheme?.['font.source.lineHeight'] ?? (editorSourceLineHeight || '1.6')
    const rootLineHeight =
      semanticTheme?.['font.editor.lineHeight'] ?? (editorRootLineHeight || '1.7')
    const wysiwygRootLineHeight =
      semanticTheme?.['font.editor.lineHeight'] ?? (editorRootLineHeight || '1.7')

    return {
      themeFontSize,
      sourceFontSize,
      sourceLineHeight,
      rootLineHeight,
      wysiwygRootLineHeight,
    }
  }
  const { themeFontSize, sourceFontSize, sourceLineHeight, rootLineHeight, wysiwygRootLineHeight } =
    resolveTypography()

  const printStyleToken = useMemo(
    () => ({ id, rootFontSize: themeFontSize, rootLineHeight }),
    [id, themeFontSize, rootLineHeight],
  )

  const createMarkdownImageSurface = useCallback(
    (markdown: string) => {
      const source = editorWrapperRef.current
      if (!source) return Promise.reject(new Error('Editor is not ready.'))
      return createImageExportSurface({
        source,
        markdown,
        delegateOptions,
        styleToken: printStyleToken,
        firstLineIndent: editorFirstLineIndent,
        textDirection,
        theme: {
          ...theme,
          fontFamily: semanticTheme?.['font.editor.family'] ?? theme?.fontFamily,
          bgColor: semanticTheme?.['editor.background'] ?? theme?.bgColor,
          primaryFontColor: semanticTheme?.['editor.foreground'] ?? theme?.primaryFontColor,
        },
        semanticTheme,
        editorThemeConfig,
      })
    },
    [delegateOptions, printStyleToken, theme, semanticTheme, editorThemeConfig, editorFirstLineIndent, textDirection],
  )

  const externalChangeState = useExternalFileChangeStore((state) => {
    const notice = state.notices[id]
    if (notice?.kind !== 'conflict') return 'none'
    return notice.resolving ?? 'pending'
  })
  const externalChangeResolving =
    externalChangeState === 'reload' || externalChangeState === 'overwrite'
  const [currentViewType, setCurrentViewType] = useState<EditorViewTypeValue>(() => {
    const selected = selectEditorViewType(useEditorViewTypeStore.getState(), id, groupId)
    return selected && isSupportedMode(fileTypeConfig, selected)
      ? selected
      : fileTypeConfig.defaultMode
  })
  const currentViewTypeRef = useRef(currentViewType)
  currentViewTypeRef.current = currentViewType
  const needsRmeRuntime =
    !isCapricornView(currentViewType) && (!isHtml || currentViewType === EditorViewType.SOURCECODE)
  const {
    runtime: rmeRuntime,
    error: rmeLoadError,
    retry: retryRmeRuntime,
    prepare: prepareRmeRuntime,
  } = useRmeRuntime(needsRmeRuntime)
  const MfEditor = rmeRuntime?.Editor
  const [preparingMode, setPreparingMode] = useState<EditorViewTypeValue | null>(null)
  const modeRequestRef = useRef(0)
  const modeFocusRef = useRef<ReturnType<typeof captureEditorModeFocus>>(undefined)
  const modeTargetRef = useRef<EditorViewTypeValue | undefined>(undefined)
  const modeSelectionRef = useRef<{
    mode: EditorViewTypeValue
    markdown: string
    anchor: number
    head: number
  } | undefined>(undefined)
  useEffect(() => {
    if (!active || !visible) setPreparingMode(null)
    return () => {
      modeRequestRef.current += 1
      modeFocusRef.current?.cancel()
      modeFocusRef.current = undefined
      modeSelectionRef.current = undefined
      modeTargetRef.current = undefined
    }
  }, [active, visible])
  const [content, setContent] = useState<string | undefined>()
  const [delegate, setDelegate] = useState<ReturnType<typeof createDelegate> | null>(null)

  const debounceSaveHandlerCacheRef = useRef<DebouncedFunc<() => Promise<boolean>>>(null)
  const noFileSaveingRef = useRef(false)
  const editorRef = useRef<TextEditorRef>(null)
  const capricornEditorRef = useRef<CapricornEditorHandle>(null)
  const capricornRuntimeAdapterRef = useRef<CapricornRuntimeAdapter | null>(null)
  const stopFirstPaintObservationRef = useRef<(() => void) | undefined>(undefined)
  const editorContextRef = useRef<EditorChangeEventParams>(null)
  const counterIdleHandleRef = useRef<number | null>(null)
  const counterDocumentRef = useRef<EditorChangeEventParams['state']['doc'] | null>(null)
  const isApplyingRemoteContentRef = useRef(false)
  const needsMountedContentSyncRef = useRef(false)
  const latestContentRef = useRef<string | undefined>(undefined)
  const remoteContentResetHandleRef = useRef<number | null>(null)
  const rejectedReservedChangeRef = useRef(false)
  const wasSavePathReservedRef = useRef(false)
  const interactionStartedAtRef = useRef<number | undefined>(undefined)
  const interactionOpenRequestIdRef = useRef<string | undefined>(undefined)
  const isUnmountingRef = useRef(false)
  const publishEditorSnapshotRef = useRef<(snapshot: PendingEditorSnapshot) => boolean>(() => false)
  const hasVisibleSiblingRef = useRef(false)
  const snapshotDemandHandlerRef = useRef<(hasVisibleSibling: boolean) => void>(() => {})
  const wasActiveSnapshotRef = useRef(active)
  const compositionDirtyRef = useRef<{
    wasDirty: boolean
    documentChanged: boolean
    hadPending: boolean
    contentRevision: number
  } | null>(null)

  const capricornStatisticsScheduler = useMemo(
    () =>
      createCapricornStatisticsScheduler(
        (statistics) => {
          if (
            !activeRef.current ||
            !visibleRef.current ||
            !isCapricornView(currentViewTypeRef.current)
          )
            return
          useEditorCounterStore.getState().addEditorCounter({ id, data: statistics })
        },
        { onError: captureException },
      ),
    [id, isCapricornView],
  )

  const scheduleEditorCounter = useCallback(
    (params: EditorChangeEventParams) => {
      const { doc } = params.state
      // Selection transactions reuse the immutable document. Keep its pending
      // count instead of repeatedly traversing it or delaying the first result.
      if (counterDocumentRef.current === doc) return
      if (counterIdleHandleRef.current !== null) {
        cancelIdle(counterIdleHandleRef.current)
      }
      counterDocumentRef.current = doc
      counterIdleHandleRef.current = requestIdle(() => {
        counterIdleHandleRef.current = null
        useEditorCounterStore.getState().addEditorCounter({
          id,
          data: {
            characterCount: params.helpers.getCharacterCount(),
            nonWhitespaceCharacterCount: countNonWhitespaceCharacters(doc.textContent),
            wordCount: params.helpers.getWordCount(),
          },
        })
      })
    },
    [id],
  )

  useEffect(() => {
    if (active && !isCapricornView(currentViewType)) {
      if (editorContextRef.current) scheduleEditorCounter(editorContextRef.current)
      return
    }
    if (counterIdleHandleRef.current !== null) {
      cancelIdle(counterIdleHandleRef.current)
      counterIdleHandleRef.current = null
    }
    counterDocumentRef.current = null
  }, [active, currentViewType, scheduleEditorCounter, isCapricornView])

  const setMountedEditorContent = useCallback(
    (nextContent: string) => {
      capricornStatisticsScheduler.cancel()
      editorRef.current?.setContent(nextContent)
      capricornEditorRef.current?.setMarkdown(nextContent, fileSaveCoordinator.getRevision(id))
      // Host replacements suppress local change callbacks, so refresh counts
      // explicitly after the runtime has replaced its document.
      if (
        activeRef.current &&
        visibleRef.current &&
        isCapricornView(currentViewTypeRef.current)
      ) {
        capricornStatisticsScheduler.schedule(capricornRuntimeAdapterRef.current)
      }
    },
    [capricornStatisticsScheduler, id, isCapricornView],
  )
  const snapshotPublisher = useMemo(
    () =>
      createDeferredLatestPublisher(
        (snapshot: PendingEditorSnapshot) => publishEditorSnapshotRef.current(snapshot),
        () => getEditorSnapshotTiming(latestContentRef.current?.length ?? 0),
      ),
    [],
  )

  snapshotDemandHandlerRef.current = (hasVisibleSibling) => {
    hasVisibleSiblingRef.current = hasVisibleSibling
    if (currentViewType !== EditorViewType.WYSIWYG) return
    const canRead = editorSnapshotRegistry.canRead(id)
    if (hasVisibleSibling && canRead) {
      snapshotPublisher.resume()
    } else {
      snapshotPublisher.pause()
    }
    if (!canRead) debounceSave.cancel()
    else if (snapshotPublisher.hasPending() && autosave && getFileObject(id)?.path) {
      debounceSaveHandler()
    }
  }

  useEffect(() => {
    isUnmountingRef.current = false
    const unregister = editorSnapshotRegistry.register(id, instanceIdRef.current!, {
      canRead: () => !capricornEditorRef.current?.isComposing(),
      flush: () => snapshotPublisher.flush(),
      hasPending: () => snapshotPublisher.hasPending(),
      isVisible: () => activeRef.current || visibleRef.current,
      onSyncDemandChanged: (hasVisibleSibling) =>
        snapshotDemandHandlerRef.current(hasVisibleSibling),
    })
    return () => {
      isUnmountingRef.current = true
      snapshotPublisher.pause()
      if (editorSnapshotRegistry.flush(id)) snapshotPublisher.cancel()
      unregister()
      // The final snapshot can still read the file while cleanup runs.
      queueMicrotask(() => {
        if (!isUnmountingRef.current) return
        latestContentRef.current = undefined
        lastKnownFileRef.current = undefined
        automationHandleRef.current = null
      })
    }
  }, [id, snapshotPublisher])

  useEffect(() => {
    editorSnapshotRegistry.updateVisibility(id)
  }, [id, active, visible, currentViewType])

  useUnmount(() => {
    capricornStatisticsScheduler.cancel()
    if (counterIdleHandleRef.current !== null) {
      cancelIdle(counterIdleHandleRef.current)
      counterIdleHandleRef.current = null
    }
    if (remoteContentResetHandleRef.current !== null) {
      window.clearTimeout(remoteContentResetHandleRef.current)
      remoteContentResetHandleRef.current = null
    }
  })

  useEffect(() => {
    const instanceId = instanceIdRef.current!
    editorInstanceLifecycle.mount(id)

    return () => {
      unregisterEditorInstanceResources(id, instanceId)
      editorInstanceLifecycle.unmount(id, () => {
        void releaseClosedFileContent(id)
          .then((released) => {
            // Layout changes can unmount hidden tabs that are still open.
            // Retain their state, as well as unacknowledged closed drafts.
            if (!released) return
            return fileSaveCoordinator.releaseWhenIdle(
              id,
              () =>
                !useEditorStore.getState().opened.includes(id) &&
                !isDraftRecoveryPending(id) &&
                !editorInstanceLifecycle.hasInstances(id),
              () => {
                useEditorCounterStore.getState().deleteEditorCounter({ id })
                useEditorStateStore.getState().delIdStateMap(id)
                useEditorStore.getState().clearEditorResources(id)
                setSourceCodeEditor(id, undefined)
                releaseExternalFileChange(id)
              },
            )
          })
          .catch((error) => logger.error('Failed to release closed document', error))
      })
    }
  }, [id])

  useEffect(() => {
    if (active) {
      promoteEditorInstanceResources(id, instanceIdRef.current!)
    }
  }, [active, currentViewType, id])

  const updateCachedFileContent = useCallback(
    (nextContent: string) => {
      fileSaveCoordinator.recordContent(id, nextContent)
      const file = getFileObject(id)
      if (!file) return

      updateFileObject(id, {
        ...file,
        content: nextContent,
      })
    },
    [id],
  )

  const emitContentSync = useCallback(
    (nextContent: string) => {
      bus.emit(TEXT_EDITOR_CONTENT_SYNC_EVENT, undefined, {
        fileId: id,
        sourceInstanceId: instanceIdRef.current!,
        content: nextContent,
      } satisfies TextEditorContentSyncPayload)
    },
    [id],
  )

  const applySyncedContent = useCallback(
    (nextContent: string, force = false) => {
      // A newer local edit wins this race. Its pending publication will bring
      // the sibling instance back to the same content.
      if (!force && snapshotPublisher.hasPending()) return
      if (!force && latestContentRef.current === nextContent) return

      snapshotPublisher.cancel()
      if (remoteContentResetHandleRef.current !== null) {
        window.clearTimeout(remoteContentResetHandleRef.current)
        remoteContentResetHandleRef.current = null
      }

      isApplyingRemoteContentRef.current = true
      latestContentRef.current = nextContent
      setContent(nextContent)
      updateCachedFileContent(nextContent)

      // Capricorn treats content as a remount seed. Keep the shared host value
      // current without parsing every sibling edit into an invisible runtime.
      // Suppress late callbacks from its old document until it catches up.
      if (isCapricornView(currentViewType) && !activeRef.current && !visibleRef.current) {
        needsMountedContentSyncRef.current = true
        return
      }

      needsMountedContentSyncRef.current = false
      setMountedEditorContent(nextContent)
      remoteContentResetHandleRef.current = window.setTimeout(() => {
        isApplyingRemoteContentRef.current = false
        remoteContentResetHandleRef.current = null
      }, 0)
    },
    [
      currentViewType,
      setMountedEditorContent,
      snapshotPublisher,
      updateCachedFileContent,
      isCapricornView,
    ],
  )

  useLayoutEffect(() => {
    if (!active && !visible) return
    // Capricorn flushes its separate React root synchronously. Leave this
    // commit before replacing its document, then catch up before native input.
    let canceled = false
    queueMicrotask(() => {
      if (canceled || (!activeRef.current && !visibleRef.current)) return
      if (!editorSnapshotRegistry.flush(id)) return
      if (needsMountedContentSyncRef.current) {
        applySyncedContent(latestContentRef.current ?? '', true)
      }
    })
    return () => {
      canceled = true
    }
  }, [id, active, visible, applySyncedContent])

  useEffect(() => {
    latestContentRef.current = content
  }, [content])

  useEffect(() => {
    const wasActive = wasActiveSnapshotRef.current
    wasActiveSnapshotRef.current = active
    if (wasActive && !active) {
      editorSnapshotRegistry.flush(id)
    }
  }, [id, active])

  useEffect(() => {
    const wasReserved = wasSavePathReservedRef.current
    wasSavePathReservedRef.current = savePathReserved
    if (savePathReserved) {
      editorSnapshotRegistry.flush(id)
      return
    }
    if (!wasReserved) return
    if (!rejectedReservedChangeRef.current) return
    rejectedReservedChangeRef.current = false

    const cachedContent = getFileObject(id)?.content
    if (typeof cachedContent !== 'string') return

    latestContentRef.current = cachedContent
    setMountedEditorContent(cachedContent)
    setContent(cachedContent)
  }, [id, savePathReserved, setMountedEditorContent, snapshotPublisher])

  useEffect(() => {
    const handleContentSync = (payload: TextEditorContentSyncPayload) => {
      if (payload.fileId !== id) return
      if (payload.sourceInstanceId === instanceIdRef.current) return

      applySyncedContent(payload.content)
    }

    bus.on(TEXT_EDITOR_CONTENT_SYNC_EVENT, handleContentSync)

    return () => {
      bus.detach(TEXT_EDITOR_CONTENT_SYNC_EVENT, handleContentSync)
    }
  }, [applySyncedContent, id])

  useEffect(() => {
    const handleExternalContentSync = (payload: ExternalFileContentSyncPayload) => {
      if (payload.fileId !== id) return
      applySyncedContent(payload.content, true)
      setStatus(TextEditorStatus.SUCCESS)
    }

    bus.on(EXTERNAL_FILE_CONTENT_SYNC_EVENT, handleExternalContentSync)

    return () => {
      bus.detach(EXTERNAL_FILE_CONTENT_SYNC_EVENT, handleExternalContentSync)
    }
  }, [applySyncedContent, id])

  useEffect(() => {
    let canceled = false
    const readController = new AbortController()
    const file = getFileObject(id) ?? lastKnownFileRef.current
    if (!file || file.path !== filePath) return
    const openRequestId =
      getEditorOpenMeasurement(id, groupId) ??
      beginEditorOpenMeasurement(id, { viewId: groupId, origin: 'mount' })
    recordEditorOpenStage(openRequestId, 'host-content-start', {
      contentRevision: fileSaveCoordinator.getRevision(id),
      kind: 'open',
    })
    const contentRevision = fileSaveCoordinator.getRevision(id)
    const diskRevision = fileSaveCoordinator.getDiskRevision(id)

    // Loading a sibling or changing paths must not overwrite an edit or a
    // newer watcher/save publication that arrived while the read was pending.
    const keepNewerContent = () => {
      const currentFile = getFileObject(id)
      if (canceled || !currentFile || currentFile.path !== filePath) return true
      const currentState = useEditorStateStore.getState().idStateMap.get(id)
      if (
        (currentState?.hasUnsavedChanges && typeof currentFile.content === 'string') ||
        editorSnapshotRegistry.hasPending(id) ||
        !editorSnapshotRegistry.canRead(id) ||
        currentFile.content !== file.content ||
        fileSaveCoordinator.getRevision(id) !== contentRevision ||
        fileSaveCoordinator.getDiskRevision(id) !== diskRevision
      ) {
        if (typeof currentFile.content === 'string') {
          recordEditorOpenContent(openRequestId, currentFile.content)
          recordEditorOpenStage(openRequestId, 'host-content-ready', {
            contentRevision: fileSaveCoordinator.getRevision(id),
          })
          setContent(currentFile.content)
          setStatus(TextEditorStatus.SUCCESS)
        }
        return true
      }
      return false
    }

    const loadFilePath = async (path: string) => {
      recordEditorOpenStage(openRequestId, 'read-start')
      const startupRead = activeRef.current ? takeStartupDocumentRead(id, path) : undefined
      const preparedSnapshot = startupRead ? await startupRead : undefined
      if (canceled) return
      const snapshot =
        preparedSnapshot ??
        (await readStableFileSnapshot(path, {
          reuseInFlight: true,
          signal: readController.signal,
          scope: useEditorStore.getState().folderData?.[0],
          priority: activeRef.current ? 'foreground' : 'visible',
        }))
      recordEditorOpenStage(openRequestId, 'read-end')
      if (keepNewerContent()) return
      if (snapshot.status === 'unstable') {
        finishEditorOpenMeasurement(openRequestId, 'error')
        toast.error(i18n.t('external_file_change.read_failed'))
        return setStatus(TextEditorStatus.READERROR)
      }
      if (snapshot.status === 'success') {
        recordEditorOpenContent(openRequestId, snapshot.content)
        fileSaveCoordinator.loadSnapshot(id, snapshot)
        void observeHistoryFile(id, snapshot.content).catch((error) =>
          logger.error('History baseline failed', error),
        )
        setContent(snapshot.content)
        updateCachedFileContent(snapshot.content)
        recordEditorOpenStage(openRequestId, 'host-content-ready', {
          contentRevision: fileSaveCoordinator.getRevision(id),
        })
        return setStatus(TextEditorStatus.SUCCESS)
      }

      const res = snapshot.result
      finishEditorOpenMeasurement(openRequestId, 'error')
      if (res.code === FileResultCode.NotFound) {
        useRecentFilesStore.getState().removePath(path)
        return setStatus(TextEditorStatus.NOTEXIST)
      }
      if (String(res.code) === 'Binary') {
        return setStatus(TextEditorStatus.BINARY)
      }
      if (res.code !== FileResultCode.Success) {
        logger.error('Failed to read text file', res.content)
        toast.error(formatTextFileError(res.content, i18n.t, 'read'))
        return setStatus(TextEditorStatus.READERROR)
      }
      return setStatus(TextEditorStatus.SUCCESS)
    }

    const init = async () => {
      const editorState = useEditorStateStore.getState().idStateMap.get(file.id)

      if (
        (editorState?.hasUnsavedChanges ||
          editorSnapshotRegistry.hasPending(id) ||
          !editorSnapshotRegistry.canRead(id)) &&
        typeof file.content === 'string'
      ) {
        fileSaveCoordinator.recordContent(id, file.content)
        recordEditorOpenStage(openRequestId, 'cache-ready')
        recordEditorOpenContent(openRequestId, file.content)
        recordEditorOpenStage(openRequestId, 'host-content-ready', {
          contentRevision: fileSaveCoordinator.getRevision(id),
        })
        setContent(file.content)
        return setStatus(TextEditorStatus.SUCCESS)
      }

      if (file.path) return loadFilePath(file.path)
      if (file.content !== undefined) {
        if (canceled) return
        fileSaveCoordinator.recordContent(id, file.content)
        recordEditorOpenStage(openRequestId, 'cache-ready')
        recordEditorOpenContent(openRequestId, file.content)
        recordEditorOpenStage(openRequestId, 'host-content-ready', {
          contentRevision: fileSaveCoordinator.getRevision(id),
        })
        setContent(file.content)
      }

      return setStatus(TextEditorStatus.SUCCESS)
    }
    void init().catch((error) => {
      if (keepNewerContent()) return
      finishEditorOpenMeasurement(openRequestId, 'error')
      logger.error('Failed to read file snapshot', error)
      toast.error(i18n.t('external_file_change.read_failed'))
      setStatus(TextEditorStatus.READERROR)
    })

    return () => {
      canceled = true
      readController.abort()
    }
  }, [filePath, groupId, id, updateCachedFileContent])

  useLayoutEffect(() => {
    const store = useEditorViewTypeStore.getState()
    // Publish the committed mode of this pane. Global consumers follow only
    // the active pane; another visible pane may finish a targeted switch later.
    if (groupId) store.setEditorViewType(id, currentViewType, groupId)
    if (active || !groupId || !store.editorViewTypeMap.has(id)) {
      store.setEditorViewType(id, currentViewType)
    }
  }, [active, currentViewType, groupId, id])

  useEffect(() => {
    if (
      status !== TextEditorStatus.SUCCESS ||
      currentViewType !== EditorViewType.SOURCECODE ||
      delegate ||
      !rmeRuntime
    )
      return
    const newDelegate = createDelegate(rmeRuntime, fileTypeConfig.type)
    setDelegate(newDelegate)
    registerEditorDelegateResource(id, instanceIdRef.current!, newDelegate, activeRef.current)
  }, [status, id, currentViewType, delegate, rmeRuntime, fileTypeConfig.type, createDelegate])

  const saveHandler = useCallback(
    async (params: SaveHandlerParams = {}) => {
      return runSaveOperation(async () => {
        const canBeginSave = () => {
          if (!active && !params.active) return false
          if (
            params.autosave &&
            (!useAppSettingStore.getState().settingData.autosave ||
              isHistoryAutosavePaused(id) ||
              fileSaveCoordinator.getTextMetadata(id).decoding.needsConfirmation ||
              !getFileObject(id)?.path)
          )
            return false
          return true
        }
        if (!canBeginSave()) return false
        if (!params.autosave && groupId) useEditorStore.getState().keepFileOpen(groupId, id)

        const fileBeforeFlush = getFileObject(id) ?? lastKnownFileRef.current
        if (!fileBeforeFlush) return false

        const curEditorState = useEditorStateStore.getState().idStateMap.get(fileBeforeFlush.id)

        if (!editorSnapshotRegistry.canRead(id)) return false
        if (!curEditorState?.hasUnsavedChanges) {
          if (!params.autosave) await endHistoryBatch(id)
          // Editing can resume while the native batch boundary is being committed.
          if (!useEditorStateStore.getState().idStateMap.get(id)?.hasUnsavedChanges) {
            historyFileSaved(id)
            return true
          }
        }
        if (isExternalFileSaveBlocked(id)) return false

        if (!editorSnapshotRegistry.flush(id)) return false
        if (
          params.expectedContent !== undefined &&
          useEditorStore.getState().getEditorContent(id) !== params.expectedContent
        )
          return false
        const initialFile = getFileObject(id) ?? fileBeforeFlush
        const readSharedContent = () => {
          return typeof initialFile.content === 'string'
            ? initialFile.content
            : editorContextRef.current?.state.doc && delegate
              ? delegate.docToString(editorContextRef.current.state.doc)
              : undefined
        }
        const sharedContent = readSharedContent()
        if (typeof sharedContent !== 'string') return false

        fileSaveCoordinator.recordContent(id, sharedContent)
        let selectedSaveAsPath: string | undefined

        return fileSaveCoordinator.saveLatest(
          id,
          async (saveSnapshot) => {
            const { content: fileContent, textOptions } = saveSnapshot
            if (isExternalFileSaveBlocked(id)) return false

            const fileToSave = getFileObject(id) ?? initialFile
            if (!fileToSave || typeof fileContent !== 'string') return false

            if (!useEditorStateStore.getState().idStateMap.get(id)?.hasUnsavedChanges) {
              return true
            }

            const saveNewFile = async () => {
              if (!selectedSaveAsPath) {
                if (noFileSaveingRef.current) return false

                noFileSaveingRef.current = true
                let selectedPath: string | null
                try {
                  selectedPath = await save({
                    title: t('file.save_dialog_title'),
                    defaultPath: fileToSave.name ?? `${t('file.untitled')}.md`,
                  })
                } finally {
                  noFileSaveingRef.current = false
                }

                if (!selectedPath) return false
                selectedSaveAsPath = selectedPath
              }

              const targetPath = selectedSaveAsPath
              const comparePaths = memoizePathRelationResolver(comparePathRelation)
              let blockedByDirtyTarget = false
              let expectedRevision: string | undefined
              let writeConflict = false
              let writtenRevision: string | undefined
              const saved = await runReservedSaveAs({
                applyReservationUpdate: (update) => flushSync(update),
                collectCollisions: () => collectSaveAsCollisions(targetPath, id, comparePaths),
                collectPostWriteReplaceIds: () => collectSaveAsReplaceIds(targetPath, id),
                coordinator: savePathCoordinator,
                isDirty: (fileId) => {
                  const dirty = !!useEditorStateStore.getState().idStateMap.get(fileId)
                    ?.hasUnsavedChanges
                  blockedByDirtyTarget ||= dirty
                  return dirty
                },
                ownerFileId: id,
                onUnexpectedDirty: () => {
                  toast.error('The target changed during saving and was kept open.')
                },
                path: targetPath,
                prepareWrite: async () => {
                  expectedRevision = await getFileWriteRevision(targetPath)
                },
                replaceCollisions: (collisionIds) => {
                  const editorStore = useEditorStore.getState()
                  const editorStateStore = useEditorStateStore.getState()
                  collisionIds.forEach((collisionId) => {
                    editorStore.delOpenedFile(collisionId)
                    editorStateStore.delIdStateMap(collisionId)
                    deleteFileObject(collisionId)
                  })

                  const filename = getFileNameFromPath(targetPath)
                  const savedFile = getFileObject(fileToSave.id)
                    ? updateFile({
                        id: fileToSave.id,
                        path: targetPath,
                        name: filename,
                      })
                    : updateFile({
                        ...fileToSave,
                        content: fileContent,
                        path: targetPath,
                        name: filename,
                      })
                  insertNodeToFolderData(savedFile, collisionIds)
                },
                syncProtectedAliases: (aliasIds) => {
                  const editorStore = useEditorStore.getState()
                  closeCleanPhysicalAliases({
                    aliasIds: aliasIds.filter((aliasId) => editorStore.opened.includes(aliasId)),
                    closeTab: editorStore.delOpenedFile,
                    content: fileContent,
                    getFile: getFileObject,
                    updateFile: (file) => {
                      updateFile(file)
                    },
                  })
                },
                write: async () => {
                  if (!expectedRevision) return false
                  const writeResult = await conditionalWriteExpectedIfAllowed(
                    targetPath,
                    fileContent,
                    expectedRevision,
                    () =>
                      !isExternalFileSaveBlocked(id) &&
                      (!params.autosave ||
                        (useAppSettingStore.getState().settingData.autosave &&
                          !isHistoryAutosavePaused(id))) &&
                      (params.expectedContent === undefined ||
                        useEditorStore.getState().getEditorContent(id) === params.expectedContent),
                    undefined,
                    params.autosave ? 'autosave' : 'save',
                    { ...textOptions, originalFormat: undefined },
                    historyWorkspaceForPath(targetPath),
                  )
                  if (writeResult.status === 'blocked') return false
                  if (writeResult.status === 'conflict') {
                    writeConflict = true
                    return false
                  }
                  writtenRevision = writeResult.revision
                  return true
                },
              })

              if (saved && writtenRevision) {
                fileSaveCoordinator.acknowledgeSaved(id, saveSnapshot, writtenRevision)
              }

              if (!saved && blockedByDirtyTarget) {
                toast.error('Save the target file before overwriting it.')
              } else if (!saved && writeConflict) {
                toast.error('The target changed in another window. Save again to retry.')
              }
              return saved
            }
            const saveExistingFile = async (path: string) => {
              const expectedRevision = fileSaveCoordinator.getDiskRevision(id)
              if (!expectedRevision) {
                const diskSnapshot = await readStableFileSnapshot(path)
                if (diskSnapshot.status === 'success') {
                  markExternalFileConflict(id, diskSnapshot.revision)
                } else {
                  toast.error(t('external_file_change.read_failed'))
                }
                return false
              }

              const queuedWrite = await runQueuedFileWrite({
                coordinator: savePathCoordinator,
                getCurrentPath: () => getFileObject(id)?.path,
                write: (currentPath) =>
                  conditionalWriteExpectedIfAllowed(
                    currentPath,
                    fileContent,
                    expectedRevision,
                    () =>
                      !isExternalFileSaveBlocked(id) &&
                      (!params.autosave ||
                        (useAppSettingStore.getState().settingData.autosave &&
                          !isHistoryAutosavePaused(id))) &&
                      (params.expectedContent === undefined ||
                        useEditorStore.getState().getEditorContent(id) === params.expectedContent),
                    undefined,
                    params.autosave ? 'autosave' : 'save',
                    textOptions,
                  ),
              })
              if (queuedWrite.status === 'missing-path') return false
              if (queuedWrite.value.status === 'blocked') return false
              if (queuedWrite.value.status === 'conflict') {
                markExternalFileConflict(id, queuedWrite.value.revision)
                return false
              }
              fileSaveCoordinator.acknowledgeSaved(id, saveSnapshot, queuedWrite.value.revision)
              return true
            }

            try {
              if (!fileToSave.path) return await saveNewFile()
              return await saveExistingFile(fileToSave.path)
            } catch (error) {
              const message = String(error)
              const notify =
                !getTextFileErrorCode(error) || fileSaveCoordinator.recordSaveError(id, message)
              if (!params.autosave || notify) {
                logger.error('Failed to save text file', error)
                toast.error(formatTextFileError(error, t, 'save'))
              }
              return false
            }
          },
          (snapshot) => {
            if (typeof snapshot.content === 'string') {
              const latestCachedFile = getFileObject(id)
              if (latestCachedFile) {
                updateFileObject(id, {
                  ...latestCachedFile,
                  content: snapshot.content,
                })
              } else {
                updateFile({
                  ...initialFile,
                  content: snapshot.content,
                })
              }
              if (!isUnmountingRef.current) {
                latestContentRef.current = snapshot.content
                setContent(snapshot.content)
              }
            }
            useEditorStateStore.getState().setIdStateMap(id, {
              hasUnsavedChanges: false,
            })
            historyFileSaved(id)
          },
          {
            canAttempt: () =>
              (params.expectedContent === undefined ||
                useEditorStore.getState().getEditorContent(id) === params.expectedContent) &&
              (!params.autosave ||
                (useAppSettingStore.getState().settingData.autosave &&
                  !isHistoryAutosavePaused(id))) &&
              !isExternalFileSaveBlocked(id) &&
              editorSnapshotRegistry.canRead(id) &&
              !editorSnapshotRegistry.hasPending(id),
          },
        )
      }, params)
    },
    [active, groupId, id, delegate, t, insertNodeToFolderData],
  )

  const debounceSave = useDebouncedAutosave(() => saveHandler({ active: true, autosave: true }), {
    active,
    flushOnDeactivate: autosave && Boolean(getFileObject(id)?.path),
    enabled: autosave,
    dirty: dirtyForAutosave,
    wait: autosaveInterval,
  })

  const debounceRefreshToc = useMemo(
    () =>
      debounce(() => {
        if (activeRef.current && fileTypeConfig.type === 'markdown' && commandRegistry.hasCommand('app:toc_refresh')) {
          commandRegistry.execute('app:toc_refresh')
        }
      }, 1000),
    [fileTypeConfig.type],
  )

  useEffect(() => {
    return () => {
      if (debounceSaveHandlerCacheRef.current === debounceSave) {
        debounceSaveHandlerCacheRef.current = null
      }
    }
  }, [debounceSave])

  useEffect(() => {
    if (externalChangeState !== 'none') {
      debounceSave.cancel()
      if (debounceSaveHandlerCacheRef.current === debounceSave) {
        debounceSaveHandlerCacheRef.current = null
      }
    }
  }, [debounceSave, externalChangeState])

  const debounceSaveHandler = useCallback(() => {
    if (debounceSave && !isExternalFileSaveBlocked(id)) {
      debounceSaveHandlerCacheRef.current = debounceSave
      debounceSave()
    }
  }, [debounceSave, id])

  useEffect(() => {
    const instanceId = instanceIdRef.current!
    setTextEditorSaveHandler(id, instanceId, () => saveHandler({ active: true }), activeRef.current)

    return () => {
      deleteTextEditorSaveHandler(id, instanceId)
    }
  }, [id, saveHandler])

  const setContentHandler = useCallback(
    (newContent: string) => {
      if (!active || savePathReserved || externalChangeResolving) return
      snapshotPublisher.cancel()
      setMountedEditorContent(newContent)
      setContent(newContent)
      latestContentRef.current = newContent
      updateCachedFileContent(newContent)

      // Set save state to unsaved after content change
      const { setIdStateMap } = useEditorStateStore.getState()
      setIdStateMap(id, {
        hasUnsavedChanges: true,
      })
      emitContentSync(newContent)
      protectLocalEdit(id)
    },
    [
      active,
      emitContentSync,
      externalChangeResolving,
      id,
      savePathReserved,
      setMountedEditorContent,
      snapshotPublisher,
      updateCachedFileContent,
    ],
  )

  const editorTypeSwitchingRef = useRef(false)

  useEffect(() => {
    if (!active) return
    const ctx = useEditorStore.getState().getEditorCtx(id)
    if (ctx?.commands?.toggleTypewriterScroll) {
      ctx.commands.toggleTypewriterScroll(editorTypewriterScroll)
    }
  }, [editorTypewriterScroll, delegate, id, active])

  useEffect(() => {
    if (!active) return
    const ctx = useEditorStore.getState().getEditorCtx(id)
    if (ctx?.commands?.togglePlaceholder) {
      ctx.commands.togglePlaceholder(editorPlaceholder)
    }
  }, [editorPlaceholder, delegate, id, active])

  useEffect(() => {
    const ctx = editorContextRegistry.get(id, instanceIdRef.current!)
    if (ctx?.commands?.setLivePreviewBlockBehavior) {
      ctx.commands.setLivePreviewBlockBehavior(livePreviewBlockBehavior)
    }
  }, [delegate, id, livePreviewBlockBehavior])

  useEffect(() => {
    if (!editorKeybindingsLoaded) return
    const context = editorContextRegistry.get(id, instanceIdRef.current!)
    if (context) updateRmeKeybindings(context, editorKeybingMap)
  }, [id, delegate, editorKeybingMap, editorKeybindingsLoaded])

  useEffect(() => {
    if (resumeSource && !resumeSource.isDestroyed) {
      updateSourceCodeSettings(resumeSource, codeEditorPreferences.source)
    }
    if (isHtml || currentViewType === EditorViewType.SOURCECODE || !rmeRuntime) return
    const context = editorContextRegistry.get(id, instanceIdRef.current!)
    if (context) updateEmbeddedCodeSettings(rmeRuntime, context, codeEditorPreferences.rmeEmbedded)
  }, [id, delegate, resumeSource, rmeRuntime, currentViewType, isHtml, codeEditorPreferences])

  const switchHtmlView = useCallback(
    (mode: EditorViewTypeValue) => {
      if (!isHtml || (mode !== EditorViewType.PREVIEW && mode !== EditorViewType.SOURCECODE)) return
      if (!editorSnapshotRegistry.flush(id)) return
      if (currentViewType === EditorViewType.SOURCECODE && resumeSource) {
        if (resumeSource.cm.compositionStarted) return
        setContent(resumeSource.content)
      }
      if (mode === EditorViewType.SOURCECODE) {
        if (delegate && resumeSource) {
          registerSourceCodeViewResource(
            id,
            instanceIdRef.current!,
            resumeSource,
            activeRef.current,
            groupId,
          )
        }
      } else {
        unregisterSourceCodeViewResource(id, instanceIdRef.current!)
      }
      setCurrentViewType(mode)
    },
    [currentViewType, delegate, groupId, id, isHtml, resumeSource],
  )

  const requestViewType = useCallback(
    async (payload: EditorViewTypeValue) => {
      if (!fileTypeConfig.supportedModes.includes(payload)) return
      // An IME may start before its first edit, or while we prepare or save.
      // Check this instance only, so another pane can keep composing.
      const sourceIsComposing = () =>
        currentViewType === EditorViewType.SOURCECODE &&
        sourceCodeViewRegistry.get(curFile.id, instanceIdRef.current!)?.cm.compositionStarted
      // Selecting the current view also cancels a switch waiting on a save.
      if (currentViewType === payload || sourceIsComposing()) {
        modeRequestRef.current += 1
        modeFocusRef.current?.cancel()
        modeFocusRef.current = undefined
        modeSelectionRef.current = undefined
        modeTargetRef.current = undefined
        setPreparingMode(null)
        return
      }
      if (editorTypeSwitchingRef.current) return
      const request = ++modeRequestRef.current
      modeFocusRef.current?.cancel()
      modeSelectionRef.current = undefined
      modeTargetRef.current = undefined
      const focusRequest =
        payload !== EditorViewType.PREVIEW &&
        activeRef.current &&
        visibleRef.current &&
        editorWrapperRef.current
          ? captureEditorModeFocus(editorWrapperRef.current)
          : undefined
      modeFocusRef.current = focusRequest
      const wasActive = activeRef.current
      const wasVisible = visibleRef.current
      const isCurrentRequest = () =>
        request === modeRequestRef.current &&
        wasActive === activeRef.current &&
        wasVisible === visibleRef.current
      setPreparingMode(null)

      let preparedRuntime = rmeRuntime
      const needsRuntime =
        !isCapricornView(payload) && (!isHtml || payload === EditorViewType.SOURCECODE)
      const needsCapricornRuntime = isCapricornView(payload) && !getLoadedCapricornRuntimeFactory()
      if ((needsRuntime && !preparedRuntime) || needsCapricornRuntime) {
        setPreparingMode(payload)
        try {
          if (needsCapricornRuntime) await loadCapricornRuntimeFactory()
          else preparedRuntime = await prepareRmeRuntime()
        } catch (error) {
          focusRequest?.cancel()
          if (isCurrentRequest()) {
            setPreparingMode(null)
            logger.error('Unable to prepare editor mode', error)
            toast.error(t('document_preview.load_failed'))
          }
          return
        }
        // Another mode, tab or document may have been selected during the import.
        if (!isCurrentRequest() || sourceIsComposing()) {
          focusRequest?.cancel()
          if (request === modeRequestRef.current) setPreparingMode(null)
          return
        }
      }

      if (isHtml) {
        switchHtmlView(payload)
        setPreparingMode(null)
        return
      }

      editorTypeSwitchingRef.current = true
      let switched = false
      let saveSucceeded = false
      const finishSwitch = () => {
        editorTypeSwitchingRef.current = false
        if (!switched) focusRequest?.cancel()
        if (request === modeRequestRef.current) {
          if (!switched) modeSelectionRef.current = undefined
          setPreparingMode(null)
        }
      }
      const completeSwitch = async () => {
        if (!isCurrentRequest() || sourceIsComposing()) return
        // Capture after loading and saving: the user can keep editing and moving
        // the caret while either operation is pending.
        if (fileTypeConfig.type === 'markdown') {
          if (currentViewType === EditorViewType.SOURCECODE && payload === EditorViewType.WYSIWYG) {
            const source = sourceCodeViewRegistry.get(curFile.id, instanceIdRef.current!)
            if (source && !source.isDestroyed) {
              const { anchor, head } = source.cm.state.selection.main
              modeSelectionRef.current = {
                mode: payload,
                markdown: source.cm.state.doc.toString(),
                anchor,
                head,
              }
            }
          } else if (currentViewType === EditorViewType.WYSIWYG && payload === EditorViewType.SOURCECODE) {
            const selection = await capricornRuntimeAdapterRef.current?.markdownSelection?.capture()
            if (!isCurrentRequest()) return
            if (selection) modeSelectionRef.current = { mode: payload, ...selection }
          }
        }
        if (!isCurrentRequest()) return
        let sourceCodeDelegate: ReturnType<typeof createDelegate> | undefined
        try {
          if (payload === EditorViewType.SOURCECODE && preparedRuntime) {
            sourceCodeDelegate = createDelegate(preparedRuntime, fileTypeConfig.type)
          }
        } catch (error) {
          logger.error('Unable to prepare source editor', error)
          toast.error(t('document_preview.load_failed'))
          return
        }
        clearSwitchingEditorContextResource(curFile.id, instanceIdRef.current!)
        if (payload !== EditorViewType.SOURCECODE) {
          unregisterSourceCodeViewResource(curFile.id, instanceIdRef.current!)
        }
        const switchingFromCapricorn = isCapricornView(currentViewType)
        if (isCapricornView(payload)) {
          unregisterRmeEditorResources(curFile.id, instanceIdRef.current!)
          editorContextRef.current = null
          setDelegate(null)
        } else if (sourceCodeDelegate) {
          registerEditorDelegateResource(
            curFile.id,
            instanceIdRef.current!,
            sourceCodeDelegate,
            activeRef.current,
          )
          setResumeSource(null)
          setDelegate(sourceCodeDelegate)
        } else if (payload === EditorViewType.PREVIEW) {
          debounceRefreshToc()
        }
        modeTargetRef.current = payload === EditorViewType.PREVIEW ? undefined : payload
        setCurrentViewType(payload)
        switched = true
        if (!switchingFromCapricorn && !isCapricornView(payload)) {
          editorRef.current?.toggleType(payload)
        }
      }
      // Save only after preparation: the current editor remains usable while
      // loading, and any edits made during that time must reach the new mode.
      // A toolbar menu can address a visible pane after another pane becomes active.
      void saveHandler({
        active: true,
        onSuccess: () => {
          saveSucceeded = true
          void completeSwitch().catch((error) => {
            logger.error('Unable to switch editor mode', error)
          }).finally(finishSwitch)
        },
        onFinally: () => {
          if (!saveSucceeded) finishSwitch()
        },
      })
    },
    [
      createDelegate,
      curFile.id,
      currentViewType,
      debounceRefreshToc,
      fileTypeConfig.supportedModes,
      fileTypeConfig.type,
      isCapricornView,
      isHtml,
      prepareRmeRuntime,
      rmeRuntime,
      saveHandler,
      switchHtmlView,
      t,
    ],
  )

  useEffect(() => {
    const cb = (payload: EditorViewTypeValue, target?: EditorViewTarget) => {
      const matchesTarget = target
        ? visible && id === target.editorId && (target.groupId ? groupId === target.groupId : active)
        : active
      if (matchesTarget) void requestViewType(payload)
    }
    bus.on('editor_toggle_type', cb)
    return () => {
      bus.detach('editor_toggle_type', cb)
    }
  }, [active, groupId, id, requestViewType, visible])

  useEffect(() => {
    const exportImageHandler = async () => {
      if (!active) {
        return
      }

      const file = getFileObject(id)
      if (!file) return

      const releaseImages = remoteImages.retain()
      try {
        const markdown = useEditorStore.getState().getEditorContent(id)
        const path = await save({
          title: t('contextmenu.editor_tab.export_image'),
          defaultPath: file.name.split('.')?.[0] + '.jpg',
        })
        if (!path) return

        const n = toast.loading(t('contextmenu.editor_tab.export_image') + '...')
        let restoreExportResources: (() => void) | undefined
        let disposeExportSurface: (() => void) | undefined

        try {
          let exportElement: HTMLElement | null
          if (fileTypeConfig.type === 'markdown') {
            const surface = await createMarkdownImageSurface(markdown)
            disposeExportSurface = surface.dispose
            exportElement = surface.element
          } else {
            await waitForEditorResourcesForExport(editorRef.current)
            exportElement = document.getElementById(id)
          }
          if (!exportElement) {
            throw new Error('Editor element not found')
          }

          restoreExportResources = await prepareResourcesForExport(
            exportElement,
            getFolderPathFromPath(getFileObject(id)?.path ?? file.path),
          )
          const image = await renderElementToImageDataUrl(exportElement)
          const data = canvasDataToBinary(image)
          const res = await invoke<FileSysResult>('write_u8_array_to_file', {
            filePath: path,
            content: data,
          })

          if (res.code !== FileResultCode.Success) {
            throw new Error(res.content)
          }

          toast.success('Exported to ' + path)
        } catch (error) {
          logger.error('Failed to export image:', error)
          toast.error(String(error))
        } finally {
          try {
            restoreExportResources?.()
          } finally {
            disposeExportSurface?.()
            toast.dismiss(n)
          }
        }
      } catch (error) {
        toast.error(String(error))
      } finally {
        releaseImages()
      }
    }

    const exportHtmlHandler = async () => {
      if (!active) return
      const file = getFileObject(id)
      if (!file) return
      const releaseImages = remoteImages.retain()
      let dispose: (() => void) | undefined
      let loading: ReturnType<typeof toast.loading> | undefined
      try {
        editorSnapshotRegistry.flushForRead(id)
        const markdown = useEditorStore.getState().getEditorContent(id) ?? ''
        const path = await save({
          title: t('contextmenu.editor_tab.export_html'),
          defaultPath: file.name.split('.')?.[0] + '.html',
        })
        if (!path) return
        loading = toast.loading(t('contextmenu.editor_tab.export_html') + '...')
        let element: HTMLElement | null = editorWrapperRef.current
        let rendered: string | undefined
        if (fileTypeConfig.type === 'markdown') {
          const surface = await createMarkdownImageSurface(markdown)
          dispose = surface.dispose
          element = surface.element
          rendered = surface.element.innerHTML
        } else {
          await waitForEditorResourcesForExport(editorRef.current)
          rendered = await editorRef.current?.exportHtml()
        }
        if (typeof rendered !== 'string') throw new Error('Editor is not ready.')
        const html = await exportHtmlDocument(
          rendered,
          element,
          file.name,
          getFolderPathFromPath(file.path),
        )
        await invoke('export_html_to_path', { str: html, path })
        toast.success('Exported to ' + path)
      } catch (error) {
        toast.error(String(error))
      } finally {
        try {
          dispose?.()
        } finally {
          releaseImages()
          if (loading !== undefined) toast.dismiss(loading)
        }
      }
    }

    bus.on('editor_export_html', exportHtmlHandler)
    bus.on('editor_export_image', exportImageHandler)
    bus.on('editor_set_content', setContentHandler)

    return () => {
      bus.detach('editor_export_html', exportHtmlHandler)
      bus.detach('editor_export_image', exportImageHandler)
      bus.detach('editor_set_content', setContentHandler)
    }
  }, [
    active,
    currentViewType,
    id,
    remoteImages,
    setContentHandler,
    t,
    isCapricornView,
    fileTypeConfig.type,
    createMarkdownImageSurface,
  ])

  useEffect(() => {
    if (active && commandRegistry.hasCommand('app:toc_refresh')) debounceRefreshToc()
    return () => debounceRefreshToc.cancel()
  }, [active, delegate, debounceRefreshToc])

  useEffect(() => {
    if (active) {
      const disposable = commandRegistry.registerCommand({
        id: 'app_save',
        handler: () => {
          saveHandler()
        },
      })

      return () => disposable.dispose()
    }
  }, [active, saveHandler])

  useEffect(() => {
    const callback = (hooks: SaveHandlerParams) => {
      if (!active) {
        return
      }
      saveHandler({ onSuccess: hooks?.onSuccess, onFinally: hooks?.onFinally })
    }

    bus.on(EVENT.app_save, callback)

    return () => {
      bus.detach(EVENT.app_save, callback)
    }
  }, [active, saveHandler])

  const handleWrapperClick: React.MouseEventHandler<HTMLDivElement> = useCallback(
    (e) => {
      if (currentViewType === EditorViewType.WYSIWYG) {
        if (
          e.target === e.currentTarget ||
          (e.target as HTMLElement).parentElement === e.currentTarget
        ) {
          capricornEditorRef.current?.focus()
        }
        return
      }
      if (currentViewType === EditorViewType.PREVIEW || !delegate || !delegate.manager.mounted) {
        return
      }
      if (
        (e.target as HTMLElement)?.id === 'editorarea-wrapper' ||
        (e.target as HTMLElement).parentElement?.id === 'editorarea-wrapper'
      ) {
        delegate.manager.view.focus()
      }
    },
    [currentViewType, delegate],
  )

  const editorProps: MfEditorProps = useMemo(
    () => ({
      initialType: isHtml ? EditorViewType.SOURCECODE : currentViewType,
      content: content!,
      delegate: delegate ?? undefined,
      editable: !savePathReserved && !externalChangeResolving,
      style: {
        height: '100%',
      },
      wysiwygTextContainerProps: {
        spellCheck: wysiwygEditorSpellcheck,
      },
      sourceCodeTextContainerProps: {
        spellCheck: sourceCodeEditorSpellcheck,
      },
      offset: { top: 10, left: 16 },
      styleToken: {
        id,
        rootFontSize:
          isHtml || currentViewType === EditorViewType.SOURCECODE ? sourceFontSize : themeFontSize,
        rootLineHeight:
          isHtml || currentViewType === EditorViewType.SOURCECODE
            ? sourceLineHeight
            : rootLineHeight,
      },
      onContextMounted: (context: EditorContext) => {
        registerEditorContextResource(id, instanceIdRef.current!, context, activeRef.current)
        if (rmeRuntime && !isHtml && currentViewType !== EditorViewType.SOURCECODE) {
          updateEmbeddedCodeSettings(
            rmeRuntime,
            context,
            resolveCodeEditorPreferences(useAppSettingStore.getState().settingData).rmeEmbedded,
          )
        }
      },
      delegateOptions,
      wysiwygToolBarOptions: {
        enable: false,
      },
      errorHandler: {
        onError(params) {
          if (params.error) {
            captureException(params.error)
          }
        },
      },
    }),
    [
      content,
      delegate,
      delegateOptions,
      id,
      sourceCodeEditorSpellcheck,
      wysiwygEditorSpellcheck,
      currentViewType,
      themeFontSize,
      rootLineHeight,
      sourceFontSize,
      sourceLineHeight,
      savePathReserved,
      externalChangeResolving,
      isHtml,
      rmeRuntime,
    ],
  )
  publishEditorSnapshotRef.current = (snapshot) =>
    editorSnapshotRegistry.publish(id, instanceIdRef.current!, () => {
      try {
        const serialize =
          snapshot.kind === 'capricorn'
            ? snapshot.getMarkdown
            : () => snapshot.delegate.docToString(snapshot.doc)
        const shouldMeasure = snapshot.kind === 'capricorn' || snapshot.delegate.view === 'Wysiwyg'
        const documentSize =
          snapshot.kind === 'capricorn' ? snapshot.documentSize : snapshot.doc.content.size
        const nextContent = shouldMeasure
          ? measureEditorSnapshot(id, documentSize, snapshot.mode, serialize)
          : serialize()

        latestContentRef.current = nextContent
        if (!isUnmountingRef.current) {
          setContent(nextContent)
        }
        updateCachedFileContent(nextContent)
        emitContentSync(nextContent)

        if (!isUnmountingRef.current) {
          // Capricorn's heading subscription already publishes actual outline
          // changes; plain text snapshots must not rebuild its full directory.
          if (activeRef.current && snapshot.kind !== 'capricorn') {
            debounceRefreshToc()
          }

          const latestFile = getFileObject(id)
          if (snapshot.kind !== 'capricorn' && autosave && latestFile?.path) {
            debounceSaveHandler()
          }
        }
        return true
      } catch (error) {
        captureException(error)
        return false
      }
    })

  const handleBeforeInputCapture = useCallback(() => {
    interactionStartedAtRef.current = startEditorInteractionMeasurement()
    interactionOpenRequestIdRef.current = getEditorOpenMeasurement(id, groupId)
  }, [groupId, id])

  const handleChange: EditorChangeHandler = useCallback(
    (params) => {
      const { tr, helpers } = params
      editorContextRef.current = params

      if (savePathReserved && tr?.docChanged) {
        snapshotPublisher.flush()
        const cachedContent = getFileObject(id)?.content
        const changedContent = delegate?.docToString(params.state.doc)
        if (typeof cachedContent === 'string' && changedContent !== cachedContent) {
          rejectedReservedChangeRef.current = true
          queueMicrotask(() => {
            latestContentRef.current = cachedContent
            setMountedEditorContent(cachedContent)
            setContent(cachedContent)
            rejectedReservedChangeRef.current = false
          })
        }
        interactionStartedAtRef.current = undefined
        interactionOpenRequestIdRef.current = undefined
        return
      }

      if (active) {
        scheduleEditorCounter(params)
      }

      if (tr?.docChanged && !tr.getMeta('APPLY_MARKS')) {
        if (isApplyingRemoteContentRef.current || !delegate) {
          interactionStartedAtRef.current = undefined
          interactionOpenRequestIdRef.current = undefined
          return
        }

        useEditorStateStore.getState().setIdStateMap(id, {
          hasUnsavedChanges: true,
          undoDepth: helpers.undoDepth(),
        })
        editorSnapshotRegistry.changed(id, instanceIdRef.current!)
        protectLocalEdit(id)

        const coalesce = delegate.view === 'Wysiwyg' && shouldCoalesceEditorSnapshots()
        const snapshot: PendingEditorSnapshot = {
          delegate,
          doc: params.state.doc,
          kind: 'rme',
          mode: coalesce ? 'coalesced' : 'immediate',
        }

        snapshotPublisher.schedule(snapshot)
        if (!coalesce) {
          snapshotPublisher.flush()
        }

        recordEditorInteractionMeasurement(
          id,
          interactionStartedAtRef.current,
          groupId,
          'visual-feedback',
          interactionOpenRequestIdRef.current,
        )
        interactionStartedAtRef.current = undefined
        interactionOpenRequestIdRef.current = undefined
      }
    },
    [
      id,
      groupId,
      delegate,
      active,
      savePathReserved,
      scheduleEditorCounter,
      setMountedEditorContent,
      snapshotPublisher,
    ],
  )

  const handleCapricornChange = useCallback(
    (event?: CapricornEditorChangeEvent) => {
      if (isApplyingRemoteContentRef.current || isUnmountingRef.current) {
        interactionStartedAtRef.current = undefined
        interactionOpenRequestIdRef.current = undefined
        return
      }

      if (savePathReserved || externalChangeResolving) {
        const cachedContent = getFileObject(id)?.content
        if (typeof cachedContent === 'string') {
          capricornEditorRef.current?.setMarkdown(
            cachedContent,
            fileSaveCoordinator.getRevision(id),
          )
        }
        interactionStartedAtRef.current = undefined
        interactionOpenRequestIdRef.current = undefined
        return
      }

      const finishUnchangedComposition = (
        composition: NonNullable<typeof compositionDirtyRef.current>,
      ) => {
        snapshotPublisher.cancel()
        if (
          !composition.wasDirty &&
          !editorSnapshotRegistry.hasPending(id) &&
          composition.contentRevision === fileSaveCoordinator.getRevision(id)
        ) {
          useEditorStateStore.getState().setIdStateMap(id, { hasUnsavedChanges: false })
        }
        editorSnapshotRegistry.updateVisibility(id)
        if (
          autosave &&
          getFileObject(id)?.path &&
          useEditorStateStore.getState().idStateMap.get(id)?.hasUnsavedChanges
        )
          debounceSaveHandler()
        interactionStartedAtRef.current = undefined
        interactionOpenRequestIdRef.current = undefined
      }

      const handleComposition = () => {
        if (event?.composing && !compositionDirtyRef.current) {
          compositionDirtyRef.current = {
            wasDirty: useEditorStateStore.getState().idStateMap.get(id)?.hasUnsavedChanges ?? false,
            documentChanged: false,
            hadPending: snapshotPublisher.hasPending(),
            contentRevision: fileSaveCoordinator.getRevision(id),
          }
        }
        if (event?.documentChanged !== false && compositionDirtyRef.current) {
          compositionDirtyRef.current.documentChanged = true
        }
        if (event?.composing === false && compositionDirtyRef.current) {
          const composition = compositionDirtyRef.current
          compositionDirtyRef.current = null
          if (!composition.documentChanged && !composition.hadPending) {
            finishUnchangedComposition(composition)
            return true
          }
        }
        return false
      }
      if (handleComposition()) return

      if (event?.documentChanged === false && !event.composing && !snapshotPublisher.hasPending()) {
        interactionStartedAtRef.current = undefined
        interactionOpenRequestIdRef.current = undefined
        return
      }

      const recordDocumentChange = () => {
        if (event?.documentChanged !== false || event?.composing) {
          useEditorStateStore.getState().setIdStateMap(id, {
            hasUnsavedChanges: true,
          })
        }
        if (event?.documentChanged !== false) {
          editorSnapshotRegistry.changed(id, instanceIdRef.current!)
          protectLocalEdit(id)
        }
        if (event?.documentChanged !== false && activeRef.current) {
          capricornStatisticsScheduler.schedule(capricornRuntimeAdapterRef.current)
        }
      }
      recordDocumentChange()
      const publishSnapshot = () => {
        // React detaches imperative refs before the parent's final snapshot flush.
        const editor = capricornEditorRef.current
        const snapshot: PendingEditorSnapshot = {
          documentSize: latestContentRef.current?.length ?? 0,
          getMarkdown: () => {
            if (editor?.isComposing()) throw new Error('Finish composing before using this action.')
            return editor?.getMarkdown() ?? latestContentRef.current ?? ''
          },
          kind: 'capricorn',
          mode: 'coalesced',
        }
        snapshotPublisher.stage(snapshot)
        if (event?.composing || editor?.isComposing()) {
          debounceSave.cancel()
        } else {
          if (!event?.pending && hasVisibleSiblingRef.current) snapshotPublisher.resume()
          if (autosave && getFileObject(id)?.path) debounceSaveHandler()
        }
      }
      publishSnapshot()
      if (event?.composing !== undefined) editorSnapshotRegistry.updateVisibility(id)
      // Visible feedback is measured from the editor DOM mutation. Retain the
      // same start separately until the intentionally debounced model commit.
      if (!event?.pending) {
        recordEditorInteractionMeasurement(
          id,
          interactionStartedAtRef.current,
          groupId,
          'commit',
          interactionOpenRequestIdRef.current,
        )
        interactionStartedAtRef.current = undefined
        interactionOpenRequestIdRef.current = undefined
      }
    },
    [
      autosave,
      debounceSave,
      debounceSaveHandler,
      externalChangeResolving,
      groupId,
      id,
      savePathReserved,
      snapshotPublisher,
      capricornStatisticsScheduler,
    ],
  )

  const { library: snippetLibrary } = useSnippetLibrary()
  const snippetOptions = useMemo(
    () => ({
      items: getVisibleSnippets(snippetLibrary, (key) => t(key)),
      onManage: (kind: CapricornSnippetKind) => {
        void commandRegistry.execute(EVENT.app_openSetting, {
          category: 'snippets',
          snippetKind: kind,
        })
      },
    }),
    [snippetLibrary, t],
  )

  const capricornRuntimeOptions = useMemo<
    Omit<CapricornRuntimeOptions, 'autoFocus' | 'markdown' | 'onError'>
  >(() => {
    const hostOptions = delegateOptions
    const generateCopilotText = hostOptions.ai?.copilot?.generateText

    return {
      caretAnimation: editorCaretAnimation,
      focusMode: editorFocusMode,
      snippets: snippetOptions,
      clipboard: capricornClipboard,
      commands: capricornClipboardCommands,
      keybindingConfiguration: createCapricornKeybindingConfiguration(
        editorKeybingMap,
        editorKeybindingsLoaded,
      ),
      onClipboardResult: handleCapricornClipboardResult,
      colorScheme: editorColorScheme,
      copilot: generateCopilotText
        ? {
            generateText: ({ currentBlockAfter, currentBlockBefore, nextBlock, previousBlock }) =>
              generateCopilotText({
                context: {
                  nextParagraph: nextBlock || null,
                  nodeType: 'paragraph',
                  prevParagraph: previousBlock || null,
                  textAfter: currentBlockAfter,
                  textBefore: currentBlockBefore,
                },
              }),
          }
        : false,
      density: 'compact',
      codeBlockLineWrapping,
      codeEditor: codeEditorPreferences.embedded,
      linkEditMode,
      textDirection,
      handleLinkClick: async (href) => {
        const opened = await openEditorLink(href, curFile.id)
        if (!opened) toast.warning(i18n.t('link_editing.open_failed'))
      },
      handleViewImgSrcUrl: hostOptions.handleViewImgSrcUrl,
      imageInsertHandler: hostOptions.imageInsertHandler,
      imagePasteHandler: hostOptions.imagePasteHandler,
      localization: capricornLocalization,
      mode: currentViewType === EditorViewType.PREVIEW ? 'preview' : 'edit',
      placeholder: {
        enabled: editorPlaceholder,
        placeholder: filePath
          ? undefined
          : ({ isEditorEmpty }) =>
              isEditorEmpty && isPristineDocument(curFile.id)
                ? i18n.t('capricorn.placeholder.startup')
                : i18n.t('capricorn.placeholder.default'),
      },
      readOnly: savePathReserved || externalChangeResolving,
      spellCheck: wysiwygEditorSpellcheck,
      style: {
        ...paragraphIndentationStyle(editorFirstLineIndent),
        '--cap-editor-content-width': 'var(--mf-reader-content-width)',
        fontSize: themeFontSize,
        lineHeight: wysiwygRootLineHeight,
        // Preserve the runtime's 14px code / 16px body ratio as text scales.
        '--cap-code-font-size': codeEditorPreferences.fontSize ?? `calc(${themeFontSize} * 0.875)`,
        '--cap-code-line-height': codeEditorPreferences.lineHeight,
      },
      typewriter: { enabled: editorTypewriterScroll },
      uploadImageHandler:
        hostOptions.uploadImageHandler as CapricornRuntimeOptions['uploadImageHandler'],
      virtualize: CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS,
    }
  }, [
    editorCaretAnimation,
    editorFocusMode,
    editorFirstLineIndent,
    snippetOptions,
    delegateOptions,
    linkEditMode,
    textDirection,
    codeBlockLineWrapping,
    codeEditorPreferences,
    curFile.id,
    filePath,
    currentViewType,
    editorColorScheme,
    editorKeybingMap,
    editorKeybindingsLoaded,
    editorPlaceholder,
    themeFontSize,
    wysiwygRootLineHeight,
    editorTypewriterScroll,
    externalChangeResolving,
    savePathReserved,
    wysiwygEditorSpellcheck,
  ])

  const handleCapricornError = useCallback(
    (error: unknown) => {
      if (activeRef.current && visibleRef.current) markStartupInteractive('error')
      cliRuntimeErrorRef.current = String(error)
      if (activeRef.current) reportEditorSearchLoadFailure(id, groupId)
      finishEditorOpenMeasurement(getEditorOpenMeasurement(id, groupId), 'error')
      captureException(error)
      logger.error('Capricorn editor runtime error', error)
    },
    [groupId, id],
  )

  const handleCapricornOpenProgress = useCallback(
    (progress: CapricornRuntimeProgress, identity: CapricornRuntimeRequestIdentity) => {
      if (currentViewTypeRef.current !== EditorViewType.WYSIWYG) return
      // The file-read, tab-switch or retry path owns measurement creation.
      // Late progress from the pane's previously visible file must not cancel
      // and replace the newer file's request.
      const requestId = getEditorOpenMeasurement(id, groupId)
      if (identity.contentRevision !== fileSaveCoordinator.getRevision(id)) return
      if (progress.stage === 'module-ready') {
        recordEditorOpenContent(requestId, latestContentRef.current ?? '', { onlyIfMissing: true })
      }
      recordEditorOpenStage(requestId, progress.stage, {
        contentRevision: identity.contentRevision,
        mode: EditorViewType.WYSIWYG,
        runtimeVersion: capricornRuntimeVersion,
        runtimeEntrySha256: capricornRuntimeEntrySha256,
        runtimeElapsedMs: progress.elapsedMs,
        durationMs: progress.durationMs,
        ...(progress.moduleState !== undefined ? { moduleState: progress.moduleState } : {}),
        ...(progress.blockCount !== undefined ? { blockCount: progress.blockCount } : {}),
      })
    },
    [groupId, id],
  )

  const handleCapricornRuntimeReady = useCallback(
    (container: HTMLElement, identity: CapricornRuntimeRequestIdentity) => {
      cliRuntimeErrorRef.current = undefined
      if (!visibleRef.current) return
      if (activeRef.current) {
        capricornStatisticsScheduler.schedule(capricornRuntimeAdapterRef.current)
      }
      if (currentViewTypeRef.current !== EditorViewType.WYSIWYG) return
      const requestId = getEditorOpenMeasurement(id, groupId)
      recordEditorOpenContent(requestId, latestContentRef.current ?? '', { onlyIfMissing: true })
      recordEditorOpenStage(requestId, 'runtime-ready', {
        contentRevision: identity.contentRevision,
        mode: EditorViewType.WYSIWYG,
        runtimeVersion: capricornRuntimeVersion,
        runtimeEntrySha256: capricornRuntimeEntrySha256,
      })
      stopFirstPaintObservationRef.current?.()
      stopFirstPaintObservationRef.current = observeEditorFirstPaint({
        requestId,
        fileId: id,
        container,
        isCurrent: () =>
          visibleRef.current &&
          getEditorOpenMeasurement(id, groupId) === requestId &&
          container.dataset.mfCapricornRuntimeRequest === String(identity.runtimeRequestSequence),
        onBeforeInput: () => {
          interactionStartedAtRef.current = startEditorInteractionMeasurement()
          interactionOpenRequestIdRef.current = requestId
        },
      })
    },
    [capricornStatisticsScheduler, groupId, id],
  )

  const handleCapricornRetry = useCallback(() => {
    cliRuntimeErrorRef.current = undefined
    beginEditorOpenMeasurement(id, {
      viewId: groupId,
      origin: 'command',
      kind: 'open',
    })
  }, [groupId, id])

  useEffect(() => {
    if (!active || !visible || !isCapricornView(currentViewType)) {
      capricornStatisticsScheduler.cancel()
    }
  }, [active, capricornStatisticsScheduler, currentViewType, visible, isCapricornView])

  useEffect(() => {
    if (!visible) {
      interactionStartedAtRef.current = undefined
      interactionOpenRequestIdRef.current = undefined
      stopFirstPaintObservationRef.current?.()
      finishEditorOpenMeasurement(getEditorOpenMeasurement(id, groupId), 'canceled')
    } else if (currentViewType !== EditorViewType.WYSIWYG) {
      const requestId = getEditorOpenMeasurement(id, groupId)
      recordEditorOpenStage(requestId, 'outside-wysiwyg-scope', { mode: currentViewType })
      finishEditorOpenMeasurement(requestId, 'unverified')
    }
  }, [active, currentViewType, groupId, id, visible])

  useEffect(
    () => () => {
      stopFirstPaintObservationRef.current?.()
      finishEditorOpenMeasurement(getEditorOpenMeasurement(id, groupId), 'canceled')
    },
    [groupId, id],
  )

  const handleCapricornUnavailable = useCallback(
    (error: unknown) => {
      handleCapricornError(error)
      if (activeRef.current) {
        bus.emit('editor_toggle_type', undefined, EditorViewType.SOURCECODE)
      }
    },
    [handleCapricornError],
  )

  const handleCapricornEditorChange = useCallback(
    (editor: CapricornRuntimeAdapter | null) => {
      const instanceId = instanceIdRef.current!
      capricornRuntimeAdapterRef.current = editor
      setResumeCapricorn(editor)
      if (editor) {
        registerCapricornEditorResource(id, instanceId, editor, activeRef.current, groupId)
      } else {
        capricornStatisticsScheduler.cancel()
        unregisterCapricornEditorResource(id, instanceId)
      }
    },
    [capricornStatisticsScheduler, groupId, id],
  )

  useEffect(() => {
    if (!filePath || !visible || status !== TextEditorStatus.SUCCESS) return
    const options = {
      path: filePath,
      group: groupId ?? '',
      isVisible: () => visibleRef.current,
      shouldRestore: () => {
        if (modeSelectionRef.current?.mode === currentViewType) return false
        const navigation = useEditorSearchStore.getState().navigation
        return navigation?.fileId !== id || navigation.groupId !== groupId
      },
    }
    if (currentViewType === EditorViewType.SOURCECODE && resumeSource?.cm?.dom.isConnected) {
      return bindSourceEditorResume(resumeSource.cm, options)
    }
    const resume = resumeCapricorn?.resume
    const container = editorWrapperRef.current?.querySelector<HTMLElement>(
      '[data-mf-capricorn-runtime]',
    )
    if (!isCapricornView(currentViewType)) {
      if (currentViewType !== EditorViewType.PREVIEW || !editorWrapperRef.current) return
      return bindEditorResume({
        ...options,
        container: editorWrapperRef.current,
        mode: 'preview',
        isComposing: () => false,
        captureSelection: () => undefined,
        restoreSelection: () => {},
        subscribeSelection: () => () => {},
      })
    }
    if (!resume || !container) return
    return bindEditorResume({
      ...options,
      container,
      mode: currentViewType === EditorViewType.PREVIEW ? 'preview' : 'edit',
      isComposing: () => resumeCapricorn.isComposing(),
      getExternalInput: () => getCapricornRuntimeInput(container),
      captureViewport: resume.captureViewport,
      restoreViewport: resume.restoreViewport,
      captureSelection: () =>
        currentViewType === EditorViewType.PREVIEW ? undefined : resume.capture(),
      restoreSelection: (selection) => {
        if (currentViewType !== EditorViewType.PREVIEW) resume.restore(selection)
      },
      subscribeSelection: resume.subscribe,
      waitForResources: () => resumeCapricorn.waitForResources(),
    })
  }, [
    currentViewType,
    filePath,
    groupId,
    id,
    resumeCapricorn,
    resumeSource,
    status,
    visible,
    isCapricornView,
  ])

  useEffect(() => {
    const focusRequest = modeFocusRef.current
    const selection = modeSelectionRef.current
    if ((!focusRequest && !selection && modeTargetRef.current !== currentViewType) || !active || !visible) return
    let canceled = false
    const request = modeRequestRef.current
    const isCurrent = () => !canceled && request === modeRequestRef.current
    const canRestoreSelection = () => {
      const navigation = useEditorSearchStore.getState().navigation
      return navigation?.fileId !== id || navigation.groupId !== groupId
    }
    const finish = (focus: () => void) => {
      modeSelectionRef.current = undefined
      modeFocusRef.current = undefined
      modeTargetRef.current = undefined
      focusRequest?.restore(focus)
    }
    if (currentViewType === EditorViewType.SOURCECODE && resumeSource?.cm.dom.isConnected) {
      const initialSelection = resumeSource.cm.state.selection
      const frame = requestAnimationFrame(() => {
        if (!isCurrent() || resumeSource.isDestroyed) return
        if (
          canRestoreSelection() &&
          resumeSource.cm.state.selection === initialSelection &&
          selection?.mode === currentViewType && selection.markdown === resumeSource.content
        ) {
          resumeSource.cm.dispatch({
            selection: {
              anchor: resumeSource.toCodeMirrorPosition(selection.anchor),
              head: resumeSource.toCodeMirrorPosition(selection.head),
            },
            scrollIntoView: true,
          })
        }
        finish(() => resumeSource.cm.focus())
      })
      return () => cancelAnimationFrame(frame)
    }
    if (currentViewType !== EditorViewType.WYSIWYG || !resumeCapricorn || runtimePending) return
    void (async () => {
      if (canRestoreSelection() && selection?.mode === currentViewType) {
        const mapped = await resumeCapricorn.markdownSelection?.resolve(selection.markdown, selection)
        if (!isCurrent()) return
        if (mapped && canRestoreSelection()) resumeCapricorn.resume?.restore(mapped)
      }
      if (isCurrent()) finish(() => resumeCapricorn.focus())
    })().catch((error) => {
      logger.error('Unable to restore editor mode selection', error)
      if (isCurrent()) finish(() => resumeCapricorn.focus())
    })
    return () => { canceled = true }
  }, [active, visible, currentViewType, resumeSource, resumeCapricorn, runtimePending, id, groupId])

  const getOpeningState = () => {
    const openingFailed =
      !!rmeLoadError || (status !== TextEditorStatus.LOADING && status !== TextEditorStatus.SUCCESS)
    const openingPending =
      !openingFailed &&
      (preparingMode !== null ||
        typeof content !== 'string' ||
        (needsRmeRuntime && !rmeRuntime) ||
        (isCapricornView(currentViewType)
          ? runtimePending
          : currentViewType === EditorViewType.SOURCECODE
            ? !resumeSource
            : false))
    return { openingFailed, openingPending }
  }
  const { openingFailed, openingPending } = getOpeningState()
  useLayoutEffect(() => {
    onLoadingChange?.(openingPending)
  }, [onLoadingChange, openingPending])

  useEffect(() => {
    if (!active || !visible || openingPending) return
    if (openingFailed) {
      markStartupInteractive('error')
      return
    }
    if (currentViewType === EditorViewType.PREVIEW) {
      markStartupInteractive('preview')
      return
    }
    const container = editorWrapperRef.current
    if (!container) return
    return observeStartupEditable(
      container,
      () =>
        activeRef.current && visibleRef.current && currentViewTypeRef.current === currentViewType,
      () =>
        recordStartupEditor({
          fileId: id,
          viewId: groupId,
          mode: currentViewType,
          openRequestId: getEditorOpenMeasurement(id, groupId),
        }),
      !latestContentRef.current?.trim(),
    )
  }, [active, currentViewType, groupId, id, openingFailed, openingPending, visible])

  useLayoutEffect(() => {
    const isRuntimeReady = () =>
      isCapricornView(currentViewType)
        ? !!capricornRuntimeAdapterRef.current
        : currentViewType === EditorViewType.SOURCECODE
          ? !!resumeSource &&
            sourceCodeViewRegistry.get(id, instanceIdRef.current!) === resumeSource &&
            resumeSource.cm.dom.isConnected
          : (isHtml || !!editorRef.current) &&
            !!editorWrapperRef.current?.querySelector('.mf-preview-content') &&
            !editorWrapperRef.current?.querySelector('.mf-preview-loading') &&
            (!isHtml ||
              !!editorWrapperRef.current?.querySelector(
                '[data-slot="html-preview"][aria-busy="false"]',
              ))
    automationHandleRef.current = {
      save: (expectedContent) => saveHandler({ active: true, expectedContent }),
      inspect: () => ({
        active: activeRef.current,
        visible:
          visibleRef.current &&
          !!editorWrapperRef.current?.isConnected &&
          document.visibilityState !== 'hidden',
        ready:
          !openingPending &&
          !openingFailed &&
          !needsMountedContentSyncRef.current &&
          isRuntimeReady(),
        mode: currentViewType,
        error: rmeLoadError
          ? rmeLoadError.message
          : openingFailed
            ? `File loading failed (${TextEditorStatus[status]}).`
            : isCapricornView(currentViewType)
              ? cliRuntimeErrorRef.current
              : editorWrapperRef.current?.querySelector('.mf-preview-error')?.textContent ||
                undefined,
      }),
      readContent: () => {
        editorSnapshotRegistry.flushForRead(id)
        if (isCapricornView(currentViewType)) {
          if (!capricornRuntimeAdapterRef.current) throw new Error('Editor is not ready.')
          return capricornRuntimeAdapterRef.current.getMarkdown()
        }
        if (currentViewType === EditorViewType.SOURCECODE) {
          if (!resumeSource) throw new Error('Source editor is not ready.')
          return resumeSource.content
        }
        if (typeof content !== 'string') throw new Error('Preview is not ready.')
        return content
      },
      preview: () => {
        if (currentViewType === EditorViewType.PREVIEW) return
        if (!fileTypeConfig.supportedModes.includes(EditorViewType.PREVIEW))
          throw new Error('Preview is unavailable for this file type.')
        if (isHtml) {
          switchHtmlView(EditorViewType.PREVIEW)
          return
        }
        editorSnapshotRegistry.flushForRead(id)
        const markdown = automationHandleRef.current!.readContent()
        clearSwitchingEditorContextResource(id, instanceIdRef.current!)
        unregisterSourceCodeViewResource(id, instanceIdRef.current!)
        if (isCapricornView(EditorViewType.PREVIEW)) {
          unregisterRmeEditorResources(id, instanceIdRef.current!)
          editorContextRef.current = null
          setDelegate(null)
        } else {
          editorRef.current?.toggleType(EditorViewType.PREVIEW)
        }
        setContent(markdown)
        setCurrentViewType(EditorViewType.PREVIEW)
      },
      render: async (format) => {
        const markdown = automationHandleRef.current!.readContent()
        if (format === 'markdown') return new TextEncoder().encode(markdown)
        const capricorn = isCapricornView(currentViewType) ? capricornEditorRef.current : null
        if (format === 'text' || format === 'json') {
          if (!capricorn)
            throw new Error('This export format requires the Markdown preview or editor.')
          return new TextEncoder().encode(await capricorn.export(format))
        }
        if (format === 'html') {
          const releaseImages = remoteImages.retain()
          let dispose: (() => void) | undefined
          try {
            let element: HTMLElement | null = editorWrapperRef.current
            let html: string | undefined
            if (fileTypeConfig.type === 'markdown') {
              const surface = await createMarkdownImageSurface(markdown)
              dispose = surface.dispose
              element = surface.element
              html = surface.element.innerHTML
            } else {
              if (capricorn) await capricorn.waitForResources()
              else await waitForEditorResourcesForExport(editorRef.current)
              html = capricorn
                ? await capricorn.export('html')
                : await editorRef.current?.exportHtml()
            }
            if (typeof html !== 'string') throw new Error('HTML renderer is unavailable.')
            return new TextEncoder().encode(
              await exportHtmlDocument(
                html,
                element,
                curFile.name,
                getFolderPathFromPath(curFile.path),
              ),
            )
          } finally {
            try {
              dispose?.()
            } finally {
              releaseImages()
            }
          }
        }
        let dispose: (() => void) | undefined
        let restore: (() => void) | undefined
        const releaseImages = remoteImages.retain()
        try {
          let element: HTMLElement | null
          if (fileTypeConfig.type === 'markdown') {
            const surface = await createMarkdownImageSurface(markdown)
            element = surface.element
            dispose = surface.dispose
          } else {
            await waitForEditorResourcesForExport(editorRef.current)
            element = editorWrapperRef.current
          }
          if (!element) throw new Error('Image renderer is unavailable.')
          restore = await prepareResourcesForExport(
            element,
            getFolderPathFromPath(getFileObject(id)?.path),
          )
          return new Uint8Array(canvasDataToBinary(await renderElementToImageDataUrl(element)))
        } finally {
          try {
            restore?.()
          } finally {
            try {
              dispose?.()
            } finally {
              releaseImages()
            }
          }
        }
      },
    }
  })

  useEffect(
    () =>
      editorAutomationRegistry.register(id, instanceIdRef.current!, {
        save: (expectedContent) => automationHandleRef.current!.save!(expectedContent),
        inspect: () => automationHandleRef.current!.inspect(),
        readContent: () => automationHandleRef.current!.readContent(),
        preview: () => automationHandleRef.current!.preview(),
        render: (format) => automationHandleRef.current!.render(format),
      }),
    [id],
  )

  const getExportContent = useCallback(() => {
    return useEditorStore.getState().getEditorContent(id)
  }, [id])

  const renderContent = () => {
    if (status === TextEditorStatus.NOTEXIST) {
      return <WarningHeader>{t('file.not_found')}</WarningHeader>
    }

    if (status === TextEditorStatus.READERROR) {
      return <WarningHeader>{t('file.read_failed')}</WarningHeader>
    }

    if (status === TextEditorStatus.BINARY) {
      return <WarningHeader>{t('file.binary_not_openable')}</WarningHeader>
    }

    if (rmeLoadError) {
      return (
        <AsyncSurface
          retryLabel={t('common.retry')}
          state={{
            status: 'error',
            title: t('document_preview.load_failed'),
            description: rmeLoadError.message,
            retry: retryRmeRuntime,
          }}
        >
          {() => null}
        </AsyncSurface>
      )
    }

    if (typeof content !== 'string') {
      return null
    }
    if (
      (needsRmeRuntime && !rmeRuntime) ||
      (!delegate && currentViewType === EditorViewType.SOURCECODE)
    ) {
      // The editor-level loading owner covers module and delegate preparation.
      return null
    }

    const cls = classNames(EDITOR_CSS_SCOPE_CLASS, 'markdown-body', {
      'editor-active': active,
    })

    const renderEditorSurface = () => (
      <AppEditorThemeProvider>
        {isHtml ? (
          <>
            {delegate && MfEditor && rmeRuntime ? (
              <div
                style={{
                  display: currentViewType === EditorViewType.SOURCECODE ? undefined : 'none',
                }}
              >
                <RmeThemeProvider runtime={rmeRuntime}>
                  <AppEditorThemeProvider>
                    <MfEditor ref={editorRef} onChange={handleChange} {...editorProps} />
                  </AppEditorThemeProvider>
                </RmeThemeProvider>
              </div>
            ) : null}
            {currentViewType === EditorViewType.PREVIEW && visible ? (
              <PreviewBoundary>
                <HtmlPreview content={content} filePath={filePath} workspacePath={workspacePath} />
              </PreviewBoundary>
            ) : null}
          </>
        ) : isCapricornView(currentViewType) ? (
          <CapricornEditor
            active={active}
            autoFocus={modeTargetRef.current !== currentViewType && !searchPreviewOwnsFocus(id, groupId)}
            contentRevision={fileSaveCoordinator.getRevision(id)}
            visible={visible}
            editorId={id}
            initialMarkdown={content}
            onLoadingChange={setRuntimePending}
            onChange={handleCapricornChange}
            onError={handleCapricornError}
            onOpenProgress={handleCapricornOpenProgress}
            onRetry={handleCapricornRetry}
            onRuntimeReady={handleCapricornRuntimeReady}
            onEditorChange={handleCapricornEditorChange}
            onUnavailable={handleCapricornUnavailable}
            options={capricornRuntimeOptions}
            ref={capricornEditorRef}
          />
        ) : MfEditor && rmeRuntime ? (
          <RmeThemeProvider runtime={rmeRuntime}>
            <AppEditorThemeProvider>
              <MfEditor ref={editorRef} onChange={handleChange} {...editorProps} />
            </AppEditorThemeProvider>
          </RmeThemeProvider>
        ) : null}
      </AppEditorThemeProvider>
    )

    return (
      <>
        <EditorWrapper
          ref={editorWrapperRef}
          id='editorarea-wrapper'
          data-mf-editor-mode={currentViewType}
          className={cls}
          $editorViewType={currentViewType}
          $fileType={fileTypeConfig.type}
          $contentWidth={editorContentWidth}
          $rootLineHeight={wysiwygRootLineHeight}
          $visible={visible}
          $codeFontSize={codeEditorPreferences.fontSize}
          $codeLineHeight={codeEditorPreferences.lineHeight}
          onBeforeInputCapture={handleBeforeInputCapture}
          onClick={handleWrapperClick}
        >
          {renderEditorSurface()}
        </EditorWrapper>
        <PdfPrintController
          active={active}
          textDirection={textDirection}
          enabled={fileTypeConfig.type === 'markdown'}
          fileName={curFile.name}
          filePath={curFile.path}
          getContent={getExportContent}
          delegateOptions={editorProps.delegateOptions!}
          styleToken={printStyleToken}
        />
        <PandocExportController
          active={active}
          enabled={fileTypeConfig.type === 'markdown'}
          fileName={curFile.name}
          filePath={curFile.path}
          getContent={getExportContent}
        />
      </>
    )
  }
  return renderContent()
}

export interface TextEditorProps {
  onLoadingChange?: (pending: boolean) => void
  id: string
  groupId?: string
  active: boolean
  visible?: boolean
  fileTypeConfig: FileTypeConfig
  onSave?: () => void
}

export default memo(TextEditor)
