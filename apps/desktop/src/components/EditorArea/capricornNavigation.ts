import type { ResumePoint, ResumeViewport } from '@/stores/editorResumeStore'
import type { CapricornRuntimeSession } from './capricornRuntimeAdapter'

// Keep controller access isolated for legacy sessions without session.navigation.
type Point = { key: string; offset?: number; edge?: 'before' | 'after' }
interface LegacyController {
  isVirtualizeActive?: boolean
  view: { getPath: (key: string) => readonly number[] | null | undefined }
  virtualizeManager?: {
    resizeViewport: (bufferRange: number) => Promise<unknown> | void
    workflowToScrollToNode?: (
      index: number,
      offset: number,
      isCurrent: () => boolean,
    ) => Promise<boolean>
  }
  value: {
    selection: { anchor: Point; focus: Point } | null
    document: {
      getPath: (key: string) => number[] | null
      getNodeByPath: (path: number[]) => { key: string; text: string; isText: () => boolean } | null
    }
  }
  withoutSaving: (operation: () => void) => void
  command: (name: string, selection: { anchor: Point; focus: Point }) => { flush: () => void }
  subscribe: (
    selector: (state: { value$?: LegacyController['value'] }) => unknown,
    listener: () => void,
    fireImmediately: boolean,
  ) => (() => void) | { unsubscribe: () => void }
}

function query<T>(session: CapricornRuntimeSession, read: (controller: LegacyController) => T) {
  const run = session.query as unknown as
    | ((read: (controller: LegacyController) => T) => T)
    | undefined
  return run?.call(session, read)
}

export interface CapricornNavigationApi {
  captureSelection: () => { anchor: ResumePoint; focus: ResumePoint } | undefined
  restoreSelection: (selection: { anchor: ResumePoint; focus: ResumePoint }) => boolean
  subscribeSelection: (listener: () => void) => () => void
  resizeViewport: (bufferRange: number) => Promise<unknown>
  captureViewport: (key: string, offset: number) => ResumeViewport | undefined
  restoreViewport: (
    anchor: ResumeViewport,
    isCurrent: () => boolean,
  ) => Promise<boolean> | undefined
  getSelectionHeadingId: (headings: readonly { id: string }[]) => string | null
  getViewportHeadingId: (key: string, headings: readonly { id: string }[]) => string | null
}

function headingAt(
  paths: LegacyController['view'],
  key: string,
  headings: readonly { id: string }[],
  includeFirst: boolean,
) {
  const target = paths.getPath(key)?.[0]
  if (target === undefined) return null
  let start = 0
  let end = headings.length
  while (start < end) {
    const middle = (start + end) >>> 1
    const index = paths.getPath(headings[middle].id)?.[0]
    if (index === undefined) return null
    if (index <= target) start = middle + 1
    else end = middle
  }
  return headings[start === 0 && includeFirst ? 0 : start - 1]?.id ?? null
}

const legacyNavigation = new WeakMap<CapricornRuntimeSession, CapricornNavigationApi>()

export function getCapricornNavigation(session: CapricornRuntimeSession): CapricornNavigationApi {
  if (session.navigation) return session.navigation
  let api = legacyNavigation.get(session)
  if (!api) {
    api = createLegacyNavigation(session)
    legacyNavigation.set(session, api)
  }
  return api
}

function createLegacyNavigation(session: CapricornRuntimeSession): CapricornNavigationApi {
  return {
    resizeViewport(bufferRange) {
      const resized = query(session, ({ virtualizeManager }) =>
        virtualizeManager?.resizeViewport(bufferRange),
      )
      return Promise.resolve(resized)
    },
    getSelectionHeadingId(headings) {
      return (
        query(session, ({ value }) => {
          const focus = value.selection?.focus
          return focus ? headingAt(value.document, focus.key, headings, false) : null
        }) ?? null
      )
    },
    getViewportHeadingId(key, headings) {
      return query(session, ({ view }) => headingAt(view, key, headings, true)) ?? null
    },
    captureViewport(key, offset) {
      return query(session, (controller) => {
        if (!controller.isVirtualizeActive) return
        const path = controller.value.document.getPath(key)
        if (path?.length === 1) return { blockIndex: path[0], offset }
      })
    },
    restoreViewport(anchor: ResumeViewport, isCurrent: () => boolean) {
      return query(session, (controller) => {
        if (!controller.isVirtualizeActive) return
        // Session keys and folded view indices can both change across opens.
        const node = controller.value.document.getNodeByPath([anchor.blockIndex])
        const index = node && controller.view.getPath(node.key)?.[0]
        if (index == null) return
        // Capricorn prewarms unmounted blocks, then aligns after measuring them.
        return controller.virtualizeManager?.workflowToScrollToNode?.(
          index,
          anchor.offset,
          isCurrent,
        )
      })
    },
    captureSelection() {
      return query(session, ({ value }) => {
        const selection = value.selection
        if (!selection) return undefined
        const convert = (point: Point): ResumePoint | undefined => {
          const path = value.document.getPath(point.key)
          if (!path) return undefined
          return typeof point.offset === 'number'
            ? { path, offset: point.offset }
            : { path, edge: point.edge }
        }
        const anchor = convert(selection.anchor)
        const focus = convert(selection.focus)
        return anchor && focus ? { anchor, focus } : undefined
      })
    },
    restoreSelection(selection) {
      return (
        query(session, (controller) => {
          const convert = (point: ResumePoint): Point | undefined => {
            const node = controller.value.document.getNodeByPath(point.path)
            if (!node) return undefined
            if (typeof point.offset === 'number') {
              if (!node.isText()) return undefined
              return { key: node.key, offset: Math.min(point.offset, node.text.length) }
            }
            return point.edge ? { key: node.key, edge: point.edge } : undefined
          }
          const anchor = convert(selection.anchor)
          const focus = convert(selection.focus)
          if (!anchor || !focus) return false
          controller.withoutSaving(() => controller.command('select', { anchor, focus }).flush())
          return true
        }) ?? false
      )
    },
    subscribeSelection(listener) {
      return (
        query(session, (controller) => {
          const unsubscribe = controller.subscribe(
            (state) => state.value$?.selection,
            listener,
            false,
          )
          return () =>
            typeof unsubscribe === 'function' ? unsubscribe() : unsubscribe.unsubscribe()
        }) ?? (() => {})
      )
    },
  }
}
