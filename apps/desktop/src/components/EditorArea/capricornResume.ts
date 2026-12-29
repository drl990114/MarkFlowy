import type { ResumeSelection, ResumeViewport } from '@/stores/editorResumeStore'
import { getCapricornViewportBlock } from './capricornHeadingViewport'
import { getCapricornNavigation } from './capricornNavigation'
import type { CapricornRuntimeSession } from './capricornRuntimeAdapter'

export function createCapricornResumeApi(session: CapricornRuntimeSession) {
  const navigation = getCapricornNavigation(session)
  return {
    captureViewport(container: HTMLElement, viewport: HTMLElement): ResumeViewport | undefined {
      if (viewport.scrollTop <= 0) return
      const rect = viewport.getBoundingClientRect()
      if (!rect.height) return
      const block = getCapricornViewportBlock(container, rect.top + 16)
      const key = block?.getAttribute('data-cap-key')
      if (!block || !key) return
      const bounds = block.getBoundingClientRect()
      if (!bounds.height || bounds.bottom <= rect.top || bounds.top >= rect.bottom) return
      const scale = viewport.offsetHeight ? rect.height / viewport.offsetHeight : 1
      const offset = (rect.top - bounds.top) / scale + viewport.clientTop
      return navigation.captureViewport(key, offset)
    },
    restoreViewport(anchor: ResumeViewport, isCurrent: () => boolean) {
      return navigation.restoreViewport(anchor, isCurrent)
    },
    capture(): ResumeSelection | undefined {
      const range = navigation.captureSelection()
      return range && { kind: 'capricorn', anchor: range.anchor, focus: range.focus }
    },
    restore(selection: ResumeSelection): boolean {
      return selection.kind === 'capricorn' && navigation.restoreSelection(selection)
    },
    subscribe(listener: () => void): () => void {
      return navigation.subscribeSelection(listener)
    },
  }
}
