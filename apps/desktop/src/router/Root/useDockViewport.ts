import { scheduleActiveEditorFocus } from '@/components/EditorArea/focusActiveEditor'
import {
  DOCK_SEPARATOR_WIDTH,
  getDockWidths,
  MIN_EDITOR_WIDTH,
  type DockViewport,
  type RequestedDock,
} from '@/components/SideBar/dockViewport'
import { scheduleDockFocus } from '@/components/SideBar/DockSwitcher'
import useLayoutStore, {
  isDockPanelAvailable,
  type DockPanelId,
  type DockProfile,
  type DockSide,
} from '@/stores/useLayoutStore'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { GroupImperativeHandle, Layout } from 'react-resizable-panels'
import useResizeObserver from 'use-resize-observer'

function canShowDock(width: number | undefined, profile: DockProfile, side: DockSide) {
  const key = side === 'left' ? 'leftBar' : 'rightBar'
  return getDockWidths(width, { ...profile, [key]: { ...profile[key], visible: true } })[side] > 0
}

export function useDockViewport(rootPath: string | undefined, zenModeActive: boolean) {
  const leftBar = useLayoutStore((state) => state.leftBar)
  const rightBar = useLayoutStore((state) => state.rightBar)
  const panelOrder = useLayoutStore((state) => state.panelOrder)
  const groupRef = useRef<GroupImperativeHandle>(null)
  const groupElement = useRef<HTMLDivElement | null>(null)
  const { ref: observeGroup, width } = useResizeObserver<HTMLDivElement>({ box: 'border-box' })
  const [requestedDock, setRequestedDock] = useState<RequestedDock | null>(null)
  const applyingLayout = useRef(false)
  const appliedWidth = useRef<number | undefined>(undefined)
  const initialWidths = useRef(getDockWidths(undefined, useLayoutStore.getState()))
  const profile = { leftBar, rightBar }
  const requested = requestedDock &&
    panelOrder[requestedDock.side].includes(requestedDock.panel) &&
    isDockPanelAvailable(requestedDock.panel, Boolean(rootPath)) &&
    !canShowDock(width, profile, requestedDock.side)
    ? requestedDock
    : null
  const { left: leftWidth, right: rightWidth } = getDockWidths(width, profile, requested)
  const visibleLeft = leftWidth > 0 ? requested?.panel ?? leftBar.activePanelId : null
  const visibleRight = rightWidth > 0 ? requested?.panel ?? rightBar.activePanelId : null
  const availableWidth = width
    ? width - (Number(leftWidth > 0) + Number(rightWidth > 0)) * DOCK_SEPARATOR_WIDTH
    : undefined
  const editorMinWidth = availableWidth === undefined
    ? MIN_EDITOR_WIDTH
    : Math.min(MIN_EDITOR_WIDTH, Math.max(0, availableWidth - leftWidth - rightWidth))
  const canResize = !requested

  const measureGroup = useCallback((element: HTMLDivElement | null) => {
    groupElement.current = element
    observeGroup(element)
  }, [observeGroup])

  useLayoutEffect(() => {
    setRequestedDock(null)
  }, [rootPath])

  useLayoutEffect(() => {
    if (requestedDock && !requested && width) setRequestedDock(null)
  }, [requestedDock, requested, width])

  useLayoutEffect(() => {
    const group = groupRef.current
    if (!group || !availableWidth || !width || zenModeActive) return
    const left = leftWidth / availableWidth * 100
    const right = rightWidth / availableWidth * 100
    const applyLayout = () => {
      // Write the three sizes together so one dock cannot consume the other's budget.
      applyingLayout.current = true
      try {
        const layout = group.setLayout({
          ...group.getLayout(),
          'root-left': left,
          'root-center': 100 - left - right,
          'root-right': right,
        })
        appliedWidth.current = width
        return layout
      } finally {
        applyingLayout.current = false
      }
    }

    const layout = applyLayout()
    if (canResize || (
      Math.round(layout['root-left'] / 100 * availableWidth) === leftWidth &&
      Math.round(layout['root-right'] / 100 * availableWidth) === rightWidth
    )) return

    // The group re-registers changed panel constraints in a follow-up render.
    // Retry if the previous editor minimum clamped the temporary dock.
    const frame = requestAnimationFrame(applyLayout)
    return () => cancelAnimationFrame(frame)
  }, [availableWidth, canResize, groupRef, leftWidth, rightWidth, width, zenModeActive])

  const onLayoutChanged = useCallback((layout: Layout) => {
    // The library reports its own container-resize layout before React applies our
    // widths. In either case the resize must not become a saved dock preference.
    if (zenModeActive || !canResize || applyingLayout.current || !availableWidth ||
      groupElement.current?.offsetWidth !== appliedWidth.current) return
    const { syncDockPanelFromResize } = useLayoutStore.getState()
    const left = Math.round(layout['root-left'] / 100 * availableWidth)
    const right = Math.round(layout['root-right'] / 100 * availableWidth)
    if (visibleLeft && left !== leftWidth) syncDockPanelFromResize('left', left)
    if (visibleRight && right !== rightWidth) syncDockPanelFromResize('right', right)
  }, [availableWidth, canResize, leftWidth, rightWidth, visibleLeft, visibleRight, zenModeActive])

  const toggle = useCallback((side: DockSide, panel: DockPanelId) => {
    const state = useLayoutStore.getState()
    if (state.zenModeActive || !state.panelOrder[side].includes(panel) ||
      !isDockPanelAvailable(panel, state.hasWorkspace)) return
    if (requested?.side === side && requested.panel === panel) {
      setRequestedDock(null)
      scheduleActiveEditorFocus()
      return
    }
    const current = side === 'left' ? state.leftBar : state.rightBar
    const groupWidth = groupElement.current?.offsetWidth
    const wasVisible = getDockWidths(groupWidth, state, requested)[side] > 0 &&
      (requested?.panel ?? current.activePanelId) === panel
    if (!wasVisible && !canShowDock(groupWidth, state, side)) {
      setRequestedDock({ side, panel })
    } else {
      setRequestedDock(null)
      if (wasVisible || !current.visible || current.activePanelId !== panel)
        state.toggleDockPanel(side, panel)
    }
    if (wasVisible) scheduleActiveEditorFocus()
    else scheduleDockFocus(side)
  }, [requested])

  const toggleSide = useCallback((side: DockSide) => {
    const state = useLayoutStore.getState()
    const dock = side === 'left' ? state.leftBar : state.rightBar
    const panel = requested?.side === side ? requested.panel : dock.activePanelId
    if (panel) toggle(side, panel)
  }, [requested, toggle])

  const viewport = useMemo<DockViewport>(
    () => ({ left: visibleLeft, right: visibleRight, toggle }),
    [visibleLeft, visibleRight, toggle],
  )
  return {
    groupRef,
    measureGroup,
    viewport,
    toggleSide,
    leftWidth,
    rightWidth,
    initialWidths: initialWidths.current,
    editorMinWidth,
    canResize,
    onLayoutChanged,
  }
}
