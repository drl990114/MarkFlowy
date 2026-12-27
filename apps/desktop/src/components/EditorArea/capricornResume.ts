import type { ResumePoint, ResumeSelection, ResumeViewport } from '@/stores/editorResumeStore'
import { getCapricornViewportBlock } from './capricornHeadingViewport'
import type { CapricornRuntimeSession } from './capricornRuntimeAdapter'

type Point = { key: string; offset?: number; edge?: 'before' | 'after' }
interface ResumeController {
  isVirtualizeActive?: boolean
  view: { getPath: (key: string) => readonly number[] | null | undefined }
  virtualizeManager?: {
    workflowToScrollToNode?: (index: number, offset: number, isCurrent: () => boolean) => Promise<boolean>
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
    selector: (state: { value$?: ResumeController['value'] }) => unknown,
    listener: () => void,
    fireImmediately: boolean,
  ) => (() => void) | { unsubscribe: () => void }
}

// Use the same isolated Controller.query callback bridge as capricornHeadingViewport.
// Model paths survive new session keys; no DOM selection or full Markdown export is needed.
function query<T>(session: CapricornRuntimeSession, read: (controller: ResumeController) => T) {
  const run = session.query as unknown as
    | ((read: (controller: ResumeController) => T) => T)
    | undefined
  return run?.call(session, read)
}

export function createCapricornResumeApi(session: CapricornRuntimeSession) {
  return {
    captureViewport(container: HTMLElement, viewport: HTMLElement): ResumeViewport | undefined {
      if (viewport.scrollTop <= 0) return
      return query(session, (controller) => {
        if (!controller.isVirtualizeActive) return
        const rect = viewport.getBoundingClientRect()
        if (!rect.height) return
        const block = getCapricornViewportBlock(container, rect.top + 16)
        const key = block?.getAttribute('data-cap-key')
        if (!block || !key) return
        const path = controller.value.document.getPath(key)
        if (path?.length !== 1) return
        const bounds = block.getBoundingClientRect()
        if (!bounds.height || bounds.bottom <= rect.top || bounds.top >= rect.bottom) return
        const scale = viewport.offsetHeight ? rect.height / viewport.offsetHeight : 1
        return {
          blockIndex: path[0],
          offset: (rect.top - bounds.top) / scale + viewport.clientTop,
        }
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
        return controller.virtualizeManager?.workflowToScrollToNode?.(index, anchor.offset, isCurrent)
      })
    },
    capture(): ResumeSelection | undefined {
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
        return anchor && focus ? { kind: 'capricorn' as const, anchor, focus } : undefined
      })
    },
    restore(selection: ResumeSelection): boolean {
      if (selection.kind !== 'capricorn') return false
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
    subscribe(listener: () => void): () => void {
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
