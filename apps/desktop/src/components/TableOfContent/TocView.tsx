import { commandRegistry } from '@/commands'
import { EditorViewType, isCapricornView } from '@/constants/editorViewType'
import { getHeadingValue } from '@/helper/string'
import { logger } from '@/helper/logger'
import { dialog } from '@/services/dialog'
import { useEditorStore } from '@/stores'
import useEditorViewTypeStore from '@/stores/useEditorViewTypeStore'
import useFileTypeConfigStore from '@/stores/useFileTypeConfigStore'
import useLayoutStore from '@/stores/useLayoutStore'
import { TableOfContents } from '@markflowy/interface'
import type { IHeadingData, TableOfContentsRef } from '@markflowy/interface'
import { useTranslation } from '@/i18n'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { DropdownMenuItemPrimitive } from '@/components/ui/dropdown-menu'
import { useCommandShortcut } from '@/commands/useCommandShortcut'
import { DockPanelMenu } from '@/components/SideBar/DockPanelMenu'
import { ListIcon } from 'lucide-react'
import { createStore } from 'zustand/vanilla'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { MapMode, type ChangeDesc } from '@codemirror/state'
import type { MfCodemirrorView } from 'rme'
import { getLoadedRmeRuntime, type RmeRuntime } from '../EditorArea/rmeRuntime'
import {
  getCapricornEditor,
  subscribeCapricornEditors,
} from '../EditorArea/capricornEditorRegistry'
import type {
  CapricornHeading,
  CapricornRuntimeAdapter,
} from '../EditorArea/capricornRuntimeAdapter'
import {
  sourceCodeCodemirrorViewMap,
  subscribeSourceCodeEditors,
} from '../EditorArea/sourceCodeEditorRegistry'
import { getCapricornRuntimeInput } from '../EditorArea/capricornRuntimeDom'
import SideBarHeader from '../SideBar/SideBarHeader'
import { renderHeadingTitle } from './HeadingTitle'
import { OutlineHeadingPicker } from './OutlineHeadingPicker'
import { TocViewContainer } from './styles'
import { scheduleOutlineAfterPaint } from './scheduleOutlineAfterPaint'
import { findSourceViewportHeading } from './sourceViewportHeading'
import { subscribeOutlineScrollIntent, subscribeSourceOutline } from './outlineTracking'
import { getOutlineSession, releaseOutlineSession, type OutlineSession, type OutlineSnapshot } from './outlineSession'
import { OUTLINE_COLLAPSE_ALL, OUTLINE_EXPAND_ALL, registerOutlineCommands } from './outlineCommands'

const emptyOutlineSnapshot: OutlineSnapshot = { collapsedIds: new Set(), headingCount: 0 }

function acquireOutlineSession(owner: object, fileId: string, mode: string, source?: MfCodemirrorView) {
  const session = getOutlineSession(owner, fileId, mode, source)
  session.watchLifetime((listener) => {
    const unsubscribeEditor = source ? subscribeSourceCodeEditors(listener) : subscribeCapricornEditors(listener)
    const unsubscribeMode = useEditorViewTypeStore.subscribe?.(listener)
    return () => { unsubscribeEditor(); unsubscribeMode?.() }
  }, () => useEditorViewTypeStore.getState().editorViewTypeMap.get(fileId) === mode &&
    (source ? sourceCodeCodemirrorViewMap.get(fileId) : getCapricornEditor(fileId)) === owner,
  () => releaseOutlineSession(owner))
  return session
}

type SourceHeadingInfo = {
  pos: number
  depth: number
  value: string
  id: string
}

type PendingCapricornOutline = {
  activeId: string
  editor: CapricornRuntimeAdapter
  deferred: boolean
  snapshot?: CapricornHeading[]
  cancel: () => void
}

const isMarkdownFile = (id: string) =>
  useFileTypeConfigStore.getState().fileTypeConfigMap.get(id)?.type === 'markdown'

const getHeadingChapterData = (
  headings: readonly { depth: number; value: string }[],
  runtime: RmeRuntime,
): { chapter?: string; value: string }[] => {
  const { analyzeHeadingNumbering } = runtime as RmeRuntime & {
    analyzeHeadingNumbering: (inputs: readonly { level: number; text: string }[]) => {
      complete: boolean
      entries: { prefix: string | null; title: string }[]
    }
  }
  const analysis = analyzeHeadingNumbering(
    headings.map((heading) => ({ level: heading.depth, text: heading.value })),
  )

  if (!analysis.complete) {
    return headings.map((heading) => ({ value: heading.value }))
  }

  return analysis.entries.map((entry) => ({
    chapter: entry.prefix ?? undefined,
    value: entry.title,
  }))
}

const getActiveEditorScrollEl = (activeId: string): HTMLElement | null => {
  const activeEditor =
    Array.from(
      document.querySelectorAll<HTMLElement>('[data-editor-active="true"][data-editor-id]'),
    ).find((element) => element.dataset.editorId === activeId) ?? null

  return (
    (activeEditor?.querySelector('[data-overlayscrollbars-viewport]') as HTMLElement | null) ||
    (activeEditor?.querySelector('.os-viewport') as HTMLElement | null) ||
    activeEditor
  )
}

function isJumpTargetVisible(viewport: HTMLElement, heading: CapricornHeading) {
  for (const element of viewport.getElementsByTagName(`h${heading.level}`)) {
    if (element.getAttribute('data-cap-key') !== heading.id) continue
    const rect = element.getBoundingClientRect()
    const bounds = viewport.getBoundingClientRect()
    return rect.height > 0 && rect.bottom > bounds.top && rect.top < bounds.bottom
  }
  return false
}

const resolveSourceScrollEl = (activeId: string, codemirrorScrollEl: HTMLElement) => {
  if (codemirrorScrollEl.scrollHeight > codemirrorScrollEl.clientHeight + 1) {
    return codemirrorScrollEl
  }

  return getActiveEditorScrollEl(activeId) ?? codemirrorScrollEl
}

type TocViewProps = {
  variant?: 'sidebar' | 'editor'
}

export const TocView = ({ variant = 'sidebar' }: TocViewProps) => {
  const { t } = useTranslation()
  const tocRef = useRef<TableOfContentsRef>(null)
  // Only the open picker subscribes. Ordinary typing does not re-render the
  // whole panel to keep a second list up to date.
  const [headingList] = useState(() => createStore<IHeadingData[]>(() => []))
  const showGeneratedNumbers = useLayoutStore((state) => state.showOutlineGeneratedNumbers)
  const refreshTocHeadings = useCallback((headings: IHeadingData[]) => {
    headingList.setState(headings, true)
    // An undefined chapter uses the generated number. Explicit chapters came from the document.
    tocRef.current?.refreshByHeadings({
      newHeadings: useLayoutStore.getState().showOutlineGeneratedNumbers
        ? headings
        : headings.map((heading) =>
            heading.chapter === undefined ? { ...heading, chapter: null } : heading,
          ),
    })
  }, [headingList])
  const [outlineSession, setOutlineSession] = useState<OutlineSession | null>(null)
  const outlineSessionRef = useRef<OutlineSession | null>(null)
  const outlineSnapshot = useSyncExternalStore(
    useCallback((listener) => outlineSession?.subscribe(listener) ?? (() => {}), [outlineSession]),
    useCallback(() => outlineSession?.getSnapshot() ?? emptyOutlineSnapshot, [outlineSession]),
  )
  const collapseShortcut = useCommandShortcut(OUTLINE_COLLAPSE_ALL)
  const expandShortcut = useCommandShortcut(OUTLINE_EXPAND_ALL)
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null)
  const [editorPanelEl, setEditorPanelEl] = useState<HTMLElement | null>(null)
  const [outlineSource, setOutlineSource] = useState<{
    id: string
    editor: CapricornRuntimeAdapter
    numberingComplete: boolean
  } | null>(null)
  const confirmingNumbering = useRef(false)
  const sourceHeadingsRef = useRef<SourceHeadingInfo[]>([])
  const sourceOutlineRef = useRef<{
    id: string
    editor: MfCodemirrorView
    document: MfCodemirrorView['cm']['state']['doc'] | null
    chapters: ReturnType<typeof getHeadingChapterData>
    changes: ChangeDesc | null
  } | null>(null)
  const [sourceOutlineEditor, setSourceOutlineEditor] = useState<MfCodemirrorView | null>(null)
  const activeHeadingSourceRef = useRef<
    'viewport' | 'selection' | { id: string; index: number; scrollTop: number }
  >('viewport')
  const headingIntentRef = useRef(0)
  const capricornOutlineRef = useRef<{
    id: string
    editor: CapricornRuntimeAdapter
    headings: CapricornHeading[]
  } | null>(null)
  const wysiwygScrollElRef = useRef<HTMLElement | null>(null)
  const [wysiwygScrollEl, setWysiwygScrollEl] = useState<HTMLElement | null>(null)
  const sourceScrollElRef = useRef<HTMLElement | null>(null)
  const [sourceScrollEl, setSourceScrollEl] = useState<HTMLElement | null>(null)
  const rafRef = useRef<number | null>(null)
  const sourceRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const capricornRefreshRef = useRef<PendingCapricornOutline | null>(null)
  const scheduleActiveHeadingUpdateRef = useRef<() => void>(() => {})
  const activeId = useEditorStore((state) => state.activeId)
  const activeIsMarkdown = useFileTypeConfigStore(
    (state) => state.fileTypeConfigMap.get(activeId ?? '')?.type === 'markdown',
  )
  const activeViewType = useEditorViewTypeStore((state) =>
    activeId ? state.editorViewTypeMap.get(activeId) : undefined,
  )
  const getCapricornSnapshot = useCallback(
    () => (activeId && activeIsMarkdown ? getCapricornEditor(activeId) : undefined),
    [activeId, activeIsMarkdown],
  )
  const capricornEditor = useSyncExternalStore(
    subscribeCapricornEditors,
    getCapricornSnapshot,
    getCapricornSnapshot,
  )
  const getSourceSnapshot = useCallback(
    () => (activeId && activeIsMarkdown ? sourceCodeCodemirrorViewMap.get(activeId) : undefined),
    [activeId, activeIsMarkdown],
  )
  const sourceEditor = useSyncExternalStore(
    subscribeSourceCodeEditors,
    getSourceSnapshot,
    getSourceSnapshot,
  )

  useEffect(() => {
    activeHeadingSourceRef.current = 'viewport'
    headingIntentRef.current++
  }, [activeId, activeViewType, capricornEditor, sourceEditor])

  useEffect(() => () => {
    if (!activeId) return
    const mode = useEditorViewTypeStore.getState().editorViewTypeMap.get(activeId)
    if (sourceEditor && (mode !== activeViewType || sourceCodeCodemirrorViewMap.get(activeId) !== sourceEditor)) {
      releaseOutlineSession(sourceEditor)
    }
    if (capricornEditor && (mode !== activeViewType || getCapricornEditor(activeId) !== capricornEditor)) {
      releaseOutlineSession(capricornEditor)
    }
  }, [activeId, activeViewType, sourceEditor, capricornEditor])

  const clearOutline = useCallback(() => {
    if (sourceRefreshTimerRef.current !== null) {
      clearTimeout(sourceRefreshTimerRef.current)
      sourceRefreshTimerRef.current = null
    }
    capricornRefreshRef.current?.cancel()
    capricornRefreshRef.current = null
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    refreshTocHeadings([])
    outlineSessionRef.current = null
    setOutlineSession(null)
    setActiveHeadingId(null)
    capricornOutlineRef.current = null
    setOutlineSource(null)
    wysiwygScrollElRef.current = null
    setWysiwygScrollEl(null)
    sourceHeadingsRef.current = []
    sourceOutlineRef.current = null
    setSourceOutlineEditor(null)
    activeHeadingSourceRef.current = 'viewport'
    headingIntentRef.current++
    sourceScrollElRef.current = null
    setSourceScrollEl(null)
  }, [refreshTocHeadings])

  useEffect(() => registerOutlineCommands({
    isCurrent: () => {
      const id = useEditorStore.getState().activeId
      if (!id || !isMarkdownFile(id)) return false
      const mode = useEditorViewTypeStore.getState().editorViewTypeMap.get(id)
      const session = outlineSessionRef.current
      if (!session || session.fileId !== id || session.mode !== mode || !session.getSnapshot().headingCount) return false
      if (mode === EditorViewType.SOURCECODE) {
        const outline = sourceOutlineRef.current
        return outline?.id === id && outline.editor === sourceCodeCodemirrorViewMap.get(id)
      }
      const outline = capricornOutlineRef.current
      return isCapricornView(mode) && outline?.id === id && outline.editor === getCapricornEditor(id)
    },
    collapseAll: () => tocRef.current?.collapseAll(),
    expandAll: () => tocRef.current?.expandAll(),
  }), [])

  useEffect(() => {
    const outline = capricornOutlineRef.current
    if (
      outline &&
      (outline.id !== activeId ||
        outline.editor !== capricornEditor ||
        !isCapricornView(activeViewType))
    ) {
      capricornOutlineRef.current = null
      setActiveHeadingId(null)
    }
  }, [activeId, activeViewType, capricornEditor])

  const calculateActiveHeadingId = useCallback(() => {
    const currentActiveId = useEditorStore.getState().activeId
    if (!currentActiveId || !isMarkdownFile(currentActiveId)) return null

    const editorViewTypeMap = useEditorViewTypeStore.getState().editorViewTypeMap
    const viewType = editorViewTypeMap.get(currentActiveId)

    if (isCapricornView(viewType)) {
      const outline = capricornOutlineRef.current
      const scrollEl = wysiwygScrollElRef.current
      if (
        !outline ||
        outline.id !== currentActiveId ||
        !scrollEl ||
        getCapricornEditor(currentActiveId) !== outline.editor
      )
        return null
      const source = activeHeadingSourceRef.current
      // Measuring virtual blocks can change scrollTop after a successful jump.
      // Reading gestures release the target separately, before the next scroll.
      if (typeof source === 'object') {
        const target = outline.headings[source.index]
        if (target?.id === source.id) {
          if (scrollEl.scrollTop === source.scrollTop) return source.id
          if (isJumpTargetVisible(scrollEl, target)) {
            source.scrollTop = scrollEl.scrollTop
            return source.id
          }
        }
        activeHeadingSourceRef.current = 'viewport'
      }
      return source === 'selection' && viewType === EditorViewType.WYSIWYG
        ? (outline.editor.getSelectionHeadingId?.(outline.headings) ?? null)
        : (outline.editor.getActiveHeadingId?.(outline.headings, scrollEl) ?? null)
    }

    if (viewType === EditorViewType.SOURCECODE) {
      const codemirrorView = sourceCodeCodemirrorViewMap.get(currentActiveId)
      const outline = sourceOutlineRef.current
      if (!codemirrorView || outline?.id !== currentActiveId || outline.editor !== codemirrorView) {
        return null
      }
      const position = (pos: number) => outline.changes?.mapPos(pos, 1) ?? pos
      if (activeHeadingSourceRef.current === 'selection') {
        const head = codemirrorView.cm.state.selection.main.head
        const headings = sourceHeadingsRef.current
        let start = 0
        let end = headings.length
        while (start < end) {
          const middle = (start + end) >>> 1
          if (position(headings[middle].pos) <= head) start = middle + 1
          else end = middle
        }
        return headings[start - 1]?.id ?? null
      }

      const cmEditorEl = codemirrorView.cm.dom
      const viewportEl = sourceScrollElRef.current
      if (!cmEditorEl || !viewportEl || sourceHeadingsRef.current.length === 0) return null
      const viewport = viewportEl.getBoundingClientRect()
      const origin = (viewportEl === codemirrorView.cm.scrollDOM
        ? viewport.top : cmEditorEl.getBoundingClientRect().top) - codemirrorView.cm.scrollDOM.scrollTop
      return findSourceViewportHeading(
        sourceHeadingsRef.current, viewport.top + 16 - origin, viewport.bottom - origin,
        (pos) => codemirrorView.cm.lineBlockAt(position(pos)),
      )
    }

    return null
  }, [])

  const updateActiveHeadingId = useCallback(() => {
    const nextActiveId = calculateActiveHeadingId()
    setActiveHeadingId((currentActiveId) =>
      currentActiveId === nextActiveId ? currentActiveId : nextActiveId,
    )
  }, [calculateActiveHeadingId])

  const scheduleActiveHeadingUpdate = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
    }

    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null
      updateActiveHeadingId()
    })
  }, [updateActiveHeadingId])

  useEffect(() => {
    scheduleActiveHeadingUpdateRef.current = scheduleActiveHeadingUpdate
  }, [scheduleActiveHeadingUpdate])

  const scheduleCapricornHeadingRefresh = useCallback(
    (currentActiveId: string, editor: CapricornRuntimeAdapter, snapshot?: CapricornHeading[]) => {
      const isCurrentEditor = () =>
        useEditorStore.getState().activeId === currentActiveId &&
        isMarkdownFile(currentActiveId) &&
        isCapricornView(useEditorViewTypeStore.getState().editorViewTypeMap.get(currentActiveId)) &&
        getCapricornEditor(currentActiveId) === editor
      // An already queued old-editor notification must not cancel the new
      // editor's valid deferred initial scan after subscription cleanup.
      if (!isCurrentEditor()) return
      const pending = capricornRefreshRef.current
      if (pending?.activeId === currentActiveId && pending.editor === editor) {
        // A notification arriving before first paint replaces the pending
        // snapshot, but must not pull outline work back onto the opening path.
        if (pending.deferred || snapshot === undefined) {
          if (snapshot !== undefined) pending.snapshot = snapshot
          return
        }
      }
      pending?.cancel()
      const refresh: PendingCapricornOutline = {
        activeId: currentActiveId,
        editor,
        deferred: snapshot === undefined,
        snapshot,
        cancel: () => {},
      }
      capricornRefreshRef.current = refresh
      // A burst only renders its latest outline. The runtime already analyzed a
      // notification snapshot, so reading it again would rescan the whole file.
      const run = () => {
        if (capricornRefreshRef.current !== refresh) return
        capricornRefreshRef.current = null
        if (!isCurrentEditor()) return
        const currentEditorPanelEl = document.querySelector('#editor-panel') as HTMLElement | null
        const nextScrollEl = getActiveEditorScrollEl(currentActiveId) ?? currentEditorPanelEl
        wysiwygScrollElRef.current = nextScrollEl
        setWysiwygScrollEl(nextScrollEl)
        setEditorPanelEl(currentEditorPanelEl)

        sourceHeadingsRef.current = []
        sourceOutlineRef.current = null
        setSourceOutlineEditor(null)
        sourceScrollElRef.current = null
        setSourceScrollEl(null)

        const currentHeadings = refresh.snapshot ?? editor.headings.getAll()
        capricornOutlineRef.current = { id: currentActiveId, editor, headings: currentHeadings }
        const headings = currentHeadings.map((heading, index) => {
          return {
            depth: heading.level,
            value: heading.title || heading.text,
            chapter: heading.number ?? undefined,
            id: heading.id,
            htmlNode: null,
            onClick: () => {
              if (!isCurrentEditor()) return
              activeHeadingSourceRef.current = 'viewport'
              const intent = ++headingIntentRef.current
              void editor.headings.jumpTo(heading.id, { offset: 100 }).then((jumped) => {
                if (!isCurrentEditor() || intent !== headingIntentRef.current) return
                const scrollEl = wysiwygScrollElRef.current
                if (jumped && scrollEl) {
                  activeHeadingSourceRef.current = { id: heading.id, index, scrollTop: scrollEl.scrollTop }
                }
                scheduleActiveHeadingUpdateRef.current()
              })
            },
          } as IHeadingData
        })

        const mode = useEditorViewTypeStore.getState().editorViewTypeMap.get(currentActiveId)!
        const session = acquireOutlineSession(editor, currentActiveId, mode)
        session.refresh(headings)
        outlineSessionRef.current = session
        setOutlineSession(session)
        refreshTocHeadings(headings)
        const numberingComplete =
          currentHeadings.length > 0 && currentHeadings.every((heading) => heading.number !== null)
        setOutlineSource((current) =>
          current?.id === currentActiveId && current.editor === editor &&
          current.numberingComplete === numberingComplete
            ? current
            : { id: currentActiveId, editor, numberingComplete },
        )
        scheduleActiveHeadingUpdateRef.current()
      }
      if (refresh.deferred) {
        refresh.cancel = scheduleOutlineAfterPaint(run)
      } else {
        const timer = setTimeout(run, 0)
        refresh.cancel = () => clearTimeout(timer)
      }
    },
    [refreshTocHeadings],
  )

  useEffect(() => {
    const disposable = commandRegistry.registerCommand({
      id: 'app:toc_refresh',
      handler: () => {
        if (sourceRefreshTimerRef.current !== null) {
          clearTimeout(sourceRefreshTimerRef.current)
          sourceRefreshTimerRef.current = null
        }
        const currentActiveId = useEditorStore.getState().activeId
        const editorViewTypeMap = useEditorViewTypeStore.getState().editorViewTypeMap

        // Preview and Source Code modes are also used by non-Markdown files.
        // Only the active file's classification grants outline ownership.
        if (!currentActiveId || !isMarkdownFile(currentActiveId)) {
          clearOutline()
          return
        }

        const viewType = editorViewTypeMap.get(currentActiveId)

        if (viewType === EditorViewType.SOURCECODE) {
          const codemirrorView = sourceCodeCodemirrorViewMap.get(currentActiveId)
          if (!codemirrorView) {
            // TextEditor publishes another refresh when CodeMirror finishes
            // loading. Avoid an unowned retry loop after a tab closes or its
            // mode changes.
            return
          }

          sourceRefreshTimerRef.current = setTimeout(() => {
            sourceRefreshTimerRef.current = null
            if (
              useEditorStore.getState().activeId !== currentActiveId ||
              !isMarkdownFile(currentActiveId) ||
              useEditorViewTypeStore.getState().editorViewTypeMap.get(currentActiveId) !==
                EditorViewType.SOURCECODE ||
              sourceCodeCodemirrorViewMap.get(currentActiveId) !== codemirrorView
            ) {
              return
            }
            // A registered source view has already loaded the engine. The
            // Capricorn outline never needs to import or initialize RME.
            const runtime = getLoadedRmeRuntime()
            if (!runtime) return
            // Older runtime declarations only describe the full scan; the
            // range is an optional, backwards-compatible optimization.
            const readHeadings: (
              view: MfCodemirrorView['cm'], range?: { from: number; to: number },
            ) => { from: number; type: string; value: string }[] = runtime.extractMatches
            // Reuse only parsed data for the same immutable CodeMirror document.
            // Refresh click ownership each time and retry empty scans, which can
            // mean the syntax tree was not ready yet.
            const previous = sourceOutlineRef.current
            const reuse =
              previous?.id === currentActiveId &&
              previous.editor === codemirrorView &&
              previous.document === codemirrorView.cm.state.doc &&
              sourceHeadingsRef.current.length > 0
            const sourceHeadings: SourceHeadingInfo[] = reuse
              ? sourceHeadingsRef.current
              : readHeadings(codemirrorView.cm).map((match) => ({
                  depth: Number(match.type.split('ATXHeading')?.[1]) || 1,
                  value: getHeadingValue(match.value),
                  pos: match.from,
                  id: `heading-${match.from}`,
                }))
            const chapterData = reuse ? previous.chapters : getHeadingChapterData(sourceHeadings, runtime)
            sourceHeadingsRef.current = sourceHeadings
            const snapshot: NonNullable<typeof sourceOutlineRef.current> = {
              id: currentActiveId,
              editor: codemirrorView,
              document: codemirrorView.cm.state.doc,
              chapters: chapterData,
              changes: null,
            }
            sourceOutlineRef.current = snapshot
            setSourceOutlineEditor(codemirrorView)
            const nextScrollEl = resolveSourceScrollEl(currentActiveId, codemirrorView.cm.scrollDOM)
            sourceScrollElRef.current = nextScrollEl
            setSourceScrollEl(nextScrollEl)
            wysiwygScrollElRef.current = null
            setWysiwygScrollEl(null)

            const headings: IHeadingData[] = sourceHeadings.map((heading, index) => {
              return {
                depth: heading.depth,
                value: chapterData[index]?.value ?? heading.value,
                chapter: chapterData[index]?.chapter,
                id: heading.id,
                htmlNode: null,
                onClick: () => {
                  // The previous outline can remain visible until the new editor's scan.
                  if (
                    useEditorStore.getState().activeId !== currentActiveId ||
                    !isMarkdownFile(currentActiveId) ||
                    useEditorViewTypeStore.getState().editorViewTypeMap.get(currentActiveId) !== EditorViewType.SOURCECODE ||
                    sourceCodeCodemirrorViewMap.get(currentActiveId) !== codemirrorView ||
                    sourceOutlineRef.current !== snapshot
                  ) return
                  let pos = heading.pos
                  if (snapshot.changes) {
                    // The original opening '#' must survive and still belong
                    // to an actual Markdown heading, not a paragraph or fence.
                    const mapped = snapshot.changes.mapPos(pos, 1, MapMode.TrackAfter)
                    if (mapped === null) return
                    const match = readHeadings(codemirrorView.cm, { from: mapped, to: mapped + 1 })
                      .find((item) => {
                        const level = Number(/^ATXHeading([1-6])$/.exec(item.type)?.[1])
                        return item.from <= mapped && mapped < item.from + level
                      })
                    if (!match) return
                    pos = match.from
                  }
                  codemirrorView.cm.dispatch({
                    selection: {
                      anchor: pos,
                      head: pos,
                    },
                    scrollIntoView: true,
                  })
                  codemirrorView.cm.focus()
                  activeHeadingSourceRef.current = 'selection'
                  headingIntentRef.current++
                  scheduleActiveHeadingUpdateRef.current()
                },
              }
            })
            const session = acquireOutlineSession(codemirrorView, currentActiveId, EditorViewType.SOURCECODE, codemirrorView)
            session.refresh(headings, new Map(sourceHeadings.map((heading) => [heading.id, heading.pos])))
            outlineSessionRef.current = session
            setOutlineSession(session)
            refreshTocHeadings(headings)
            scheduleActiveHeadingUpdateRef.current()
          }, 0)
          return
        }

        if (isCapricornView(viewType)) {
          const editor = getCapricornEditor(currentActiveId)
          if (!editor) {
            // The Capricorn registry subscription below schedules the initial
            // outline once the exact active runtime is ready.
            return
          }

          scheduleCapricornHeadingRefresh(currentActiveId, editor)
          return
        }

        clearOutline()
      },
    })

    return () => disposable.dispose()
  }, [clearOutline, refreshTocHeadings, scheduleCapricornHeadingRefresh])

  useEffect(() => {
    const currentEditorPanelEl = document.querySelector('#editor-panel') as HTMLElement | null
    const scrollEl = activeId && activeIsMarkdown ? getActiveEditorScrollEl(activeId) : null
    setEditorPanelEl(currentEditorPanelEl)
    if (!scrollEl) {
      wysiwygScrollElRef.current = null
      setWysiwygScrollEl(null)
      return
    }

    wysiwygScrollElRef.current = scrollEl
    setWysiwygScrollEl(scrollEl)
  }, [activeId, activeIsMarkdown])

  useEffect(() => {
    if (!wysiwygScrollEl) return
    const handleScroll = () => scheduleActiveHeadingUpdate()
    const unsubscribeIntent = subscribeOutlineScrollIntent(wysiwygScrollEl, () => {
      activeHeadingSourceRef.current = 'viewport'
      headingIntentRef.current++
    })
    wysiwygScrollEl.addEventListener('scroll', handleScroll, { passive: true })
    // Virtualized blocks may mount after the scroll frame. Re-evaluate the
    // visible anchor then, using the same cached outline.
    const content = wysiwygScrollEl.querySelector('[data-cap-content]')
    const observer = new MutationObserver(handleScroll)
    if (content) observer.observe(content, { childList: true, subtree: true })
    const resizeObserver = new ResizeObserver(handleScroll)
    if (content) resizeObserver.observe(content)
    handleScroll()

    return () => {
      wysiwygScrollEl.removeEventListener('scroll', handleScroll)
      unsubscribeIntent()
      observer.disconnect()
      resizeObserver.disconnect()
    }
  }, [wysiwygScrollEl, scheduleActiveHeadingUpdate, capricornEditor, activeViewType])

  useEffect(() => {
    if (!sourceScrollEl) return

    const handleScroll = () => scheduleActiveHeadingUpdate()
    const currentActiveId = useEditorStore.getState().activeId
    const codemirrorView = currentActiveId ? sourceCodeCodemirrorViewMap.get(currentActiveId) : null
    const scrollTargets = Array.from(
      new Set([sourceScrollEl, codemirrorView?.cm.scrollDOM].filter(Boolean)),
    ) as HTMLElement[]

    scrollTargets.forEach((scrollTarget) => {
      scrollTarget.addEventListener('scroll', handleScroll, { passive: true })
    })
    const unsubscribeIntents = scrollTargets.map((target) =>
      subscribeOutlineScrollIntent(target, () => {
        activeHeadingSourceRef.current = 'viewport'
        headingIntentRef.current++
      }),
    )
    handleScroll()

    return () => {
      unsubscribeIntents.forEach((unsubscribe) => unsubscribe())
      scrollTargets.forEach((scrollTarget) => {
        scrollTarget.removeEventListener('scroll', handleScroll)
      })
    }
  }, [sourceScrollEl, sourceEditor, scheduleActiveHeadingUpdate])

  useEffect(() => {
    if (
      !activeId ||
      !activeIsMarkdown ||
      activeViewType !== EditorViewType.WYSIWYG ||
      !capricornEditor?.resume
    )
      return
    let disposed = false
    let selectionFrame: number | null = null
    let pendingSelectionIntent: number | null = null
    let previous = JSON.stringify(capricornEditor.resume.capture())
    const isCurrentEditor = () =>
      !disposed &&
      useEditorStore.getState().activeId === activeId &&
      isMarkdownFile(activeId) &&
      useEditorViewTypeStore.getState().editorViewTypeMap.get(activeId) ===
        EditorViewType.WYSIWYG &&
      getCapricornEditor(activeId) === capricornEditor
    const ownsEditorTarget = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return false
      const pane = getActiveEditorScrollEl(activeId)
      if (!pane) return false
      if (target === getCapricornRuntimeInput(pane)) return true
      const content = pane.querySelector('[data-cap-content]')
      if (!content || target.closest('[data-cap-content]') !== content) return false
      // Embedded code editors live inside a non-editable block; their actual
      // input still belongs to this document. Block tools and nested runtimes do not.
      if (target.closest('.cm-content[contenteditable="true"]')) return true
      return !target.closest(
        '[data-cap-not-editable], [data-cap-avoid-click-focus], [data-cap-selection-ignore], button, input, select, textarea, [role="button"], [role="combobox"]',
      )
    }
    const cancelPendingSelection = () => {
      pendingSelectionIntent = null
      if (selectionFrame !== null) cancelAnimationFrame(selectionFrame)
      selectionFrame = null
    }
    const scheduleSelection = (intent: number) => {
      if (selectionFrame !== null) cancelAnimationFrame(selectionFrame)
      selectionFrame = requestAnimationFrame(() => {
        selectionFrame = null
        if (
          !isCurrentEditor() ||
          pendingSelectionIntent !== intent ||
          headingIntentRef.current !== intent
        ) {
          pendingSelectionIntent = null
          return
        }
        // WebKit can transfer focus after this frame. Keep the same intent for
        // focusin to retry, so a newer wheel/scrollbar gesture can still cancel it.
        if (!ownsEditorTarget(document.activeElement)) return
        pendingSelectionIntent = null
        if (!capricornEditor.resume?.capture()) return
        activeHeadingSourceRef.current = 'selection'
        updateActiveHeadingId()
      })
    }
    const followSelection = () => {
      if (!isCurrentEditor()) return
      pendingSelectionIntent = ++headingIntentRef.current
      scheduleSelection(pendingSelectionIntent)
    }
    const unsubscribe = capricornEditor.resume.subscribe(() => {
      if (!isCurrentEditor()) return
      const next = JSON.stringify(capricornEditor.resume?.capture())
      if (previous === next) return
      previous = next
      followSelection()
    })
    const onFocusIn = (event: FocusEvent) => {
      if (!isCurrentEditor() || !ownsEditorTarget(event.target)) {
        cancelPendingSelection()
        return
      }
      // Runtime selection repair also blurs/refocuses its input. Focus alone
      // must not switch a manually scrolled document back to caret following.
      if (pendingSelectionIntent !== null) scheduleSelection(pendingSelectionIntent)
    }
    const onClick = (event: MouseEvent) => {
      if (ownsEditorTarget(event.target)) followSelection()
      else cancelPendingSelection()
    }
    // Capture also sees events stopped by embedded editors. Read selection in
    // the next frame, after the runtime's click handler has finished updating it.
    document.addEventListener('focusin', onFocusIn, true)
    document.addEventListener('click', onClick, true)
    return () => {
      disposed = true
      cancelPendingSelection()
      unsubscribe()
      document.removeEventListener('focusin', onFocusIn, true)
      document.removeEventListener('click', onClick, true)
    }
  }, [activeId, activeIsMarkdown, activeViewType, capricornEditor, updateActiveHeadingId])

  useEffect(() => {
    if (
      !activeId ||
      !activeIsMarkdown ||
      activeViewType !== EditorViewType.SOURCECODE ||
      !sourceEditor ||
      sourceOutlineEditor !== sourceEditor
    )
      return
    let disposed = false
    const unsubscribe = subscribeSourceOutline(sourceEditor, (update) => {
      if (
        disposed ||
        useEditorStore.getState().activeId !== activeId ||
        !isMarkdownFile(activeId) ||
        useEditorViewTypeStore.getState().editorViewTypeMap.get(activeId) !==
          EditorViewType.SOURCECODE ||
        sourceCodeCodemirrorViewMap.get(activeId) !== sourceEditor
      )
        return
      const outline = sourceOutlineRef.current
      if (update.docChanged && outline?.editor === sourceEditor) {
        outline.document = null
        outline.changes = outline.changes?.composeDesc(update.changes.desc) ?? update.changes.desc
      }
      if (
        update.view.hasFocus &&
        (update.docChanged || !update.startState.selection.eq(update.state.selection))
      ) {
        activeHeadingSourceRef.current = 'selection'
        headingIntentRef.current++
        scheduleActiveHeadingUpdate()
      }
    })
    return () => {
      disposed = true
      unsubscribe()
    }
  }, [
    activeId,
    activeIsMarkdown,
    activeViewType,
    sourceEditor,
    sourceOutlineEditor,
    scheduleActiveHeadingUpdate,
  ])

  useEffect(() => {
    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current)
      }
      if (sourceRefreshTimerRef.current !== null) {
        clearTimeout(sourceRefreshTimerRef.current)
        sourceRefreshTimerRef.current = null
      }
      capricornRefreshRef.current?.cancel()
      capricornRefreshRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!activeId || !activeIsMarkdown) {
      clearOutline()
      return
    }
    if (isCapricornView(activeViewType)) return
    const timer = setTimeout(() => {
      commandRegistry.execute('app:toc_refresh')
    }, 300)
    return () => clearTimeout(timer)
  }, [activeId, activeViewType, activeIsMarkdown, sourceEditor, clearOutline])

  useEffect(() => {
    if (!activeId || !activeIsMarkdown || !capricornEditor || !isCapricornView(activeViewType))
      return

    scheduleCapricornHeadingRefresh(activeId, capricornEditor)
    const unsubscribe = capricornEditor.headings.subscribe((headings) => {
      scheduleCapricornHeadingRefresh(activeId, capricornEditor, headings)
    })
    return () => {
      unsubscribe()
      capricornRefreshRef.current?.cancel()
      capricornRefreshRef.current = null
    }
  }, [activeId, activeViewType, activeIsMarkdown, capricornEditor, scheduleCapricornHeadingRefresh])

  const numberingSource =
    activeIsMarkdown &&
    activeViewType === EditorViewType.WYSIWYG &&
    outlineSource?.id === activeId &&
    outlineSource?.editor === capricornEditor ? outlineSource : null
  const numberingLabel = t(numberingSource?.numberingComplete
    ? 'sidebar.heading_numbering_remove'
    : 'sidebar.heading_numbering_add')

  const confirmNumbering = async () => {
    if (!numberingSource || confirmingNumbering.current) return
    const { id, editor, numberingComplete } = numberingSource
    const isCurrent = () =>
      useEditorStore.getState().activeId === id &&
      isMarkdownFile(id) &&
      useEditorViewTypeStore.getState().editorViewTypeMap.get(id) === EditorViewType.WYSIWYG &&
      getCapricornEditor(id) === editor
    if (!isCurrent() || editor.getUiState().readOnly) return

    confirmingNumbering.current = true
    try {
      const action = await dialog.confirm({
        title: numberingLabel,
        content: t('sidebar.heading_numbering_description'),
        actions: [
          { id: 'cancel', label: t('common.cancel'), autoFocus: true },
          { id: 'confirm', label: t('common.confirm'), primary: true },
        ],
      })
      if (action !== 'confirm' || !isCurrent() || editor.getUiState().readOnly) return
      const { complete, hasHeadings } = editor.headings.getNumbering()
      if (!hasHeadings || complete !== numberingComplete) return
      if (numberingComplete) editor.headings.removeNumbering()
      else editor.headings.applyNumbering()
      editor.focus()
    } catch (error) {
      logger.error('Failed to update document heading numbering', error)
    } finally {
      confirmingNumbering.current = false
    }
  }

  const canFold = Boolean(activeIsMarkdown && outlineSession && outlineSession.fileId === activeId &&
    outlineSession.mode === activeViewType && outlineSnapshot.headingCount > 0)

  const pickerOwner = canFold && (activeViewType === EditorViewType.SOURCECODE
    ? sourceOutlineEditor === sourceEditor && sourceEditor
    : outlineSource?.id === activeId && outlineSource?.editor === capricornEditor && capricornEditor)

  return (
    <TocViewContainer variant={variant}>
      <SideBarHeader
        actions={<>
          {pickerOwner ? <OutlineHeadingPicker headings={headingList} owner={pickerOwner} /> : null}
          <DockPanelMenu panelId='toc'>
            <DropdownMenuItemPrimitive disabled={!canFold} onSelect={() => { void commandRegistry.execute(OUTLINE_COLLAPSE_ALL) }}>
              {t('sidebar.outline_collapse_all')}
              <span className='ml-auto pl-4 text-ui-caption text-muted-foreground'>{collapseShortcut}</span>
            </DropdownMenuItemPrimitive>
            <DropdownMenuItemPrimitive disabled={!canFold} onSelect={() => { void commandRegistry.execute(OUTLINE_EXPAND_ALL) }}>
              {t('sidebar.outline_expand_all')}
              <span className='ml-auto pl-4 text-ui-caption text-muted-foreground'>{expandShortcut}</span>
            </DropdownMenuItemPrimitive>
            <DropdownMenuItemPrimitive
              onSelect={() => {
                useLayoutStore.getState().toggleOutlineGeneratedNumbers()
                refreshTocHeadings(headingList.getState())
              }}
            >
              {t(showGeneratedNumbers
                ? 'sidebar.outline_hide_generated_numbers'
                : 'sidebar.outline_show_generated_numbers')}
            </DropdownMenuItemPrimitive>
            {numberingSource ? (
              <DropdownMenuItemPrimitive disabled={!canFold} onSelect={() => { void confirmNumbering() }}>
                {numberingLabel}
              </DropdownMenuItemPrimitive>
            ) : null}
          </DockPanelMenu>
        </>}
        name={t('sidebar.table_of_contents')}
        title={t('sidebar.table_of_contents')}
      />
      <div
        style={{
          height: 'calc(100% - 32px)',
          boxSizing: 'border-box',
        }}
      >
        <TableOfContents
          ref={tocRef}
          renderTitle={renderHeadingTitle}
          containerEl={editorPanelEl ?? undefined}
          scrollEl={editorPanelEl ?? undefined}
          variant={variant}
          compact={false}
          pinned
          activeId={activeHeadingId ?? undefined}
          toolbarFixed
          collapsible
          collapsedHeadingIds={outlineSnapshot.collapsedIds}
          onCollapsedHeadingIdsChange={outlineSession?.setCollapsedIds}
          collapseLabel={t('sidebar.outline_collapse')}
          expandLabel={t('sidebar.outline_expand')}
          Empty={
            activeId ? (
              <Empty role='status'>
                <EmptyHeader>
                  <EmptyMedia>
                    <ListIcon aria-hidden='true' className='size-5' strokeWidth={1.5} />
                  </EmptyMedia>
                  <EmptyTitle>{t('sidebar.no_heading_lines')}</EmptyTitle>
                </EmptyHeader>
              </Empty>
            ) : null
          }
        />
      </div>
    </TocViewContainer>
  )
}
