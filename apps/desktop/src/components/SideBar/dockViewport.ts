import { createContext } from 'react'
import {
  MIN_LEFT_DOCK_SIZE,
  MIN_RIGHT_DOCK_SIZE,
  type DockPanelId,
  type DockProfile,
  type DockSide,
} from '@/stores/useLayoutStore'

export const MIN_EDITOR_WIDTH = 320
export const DOCK_SEPARATOR_WIDTH = 1
const dockMinimums = { left: MIN_LEFT_DOCK_SIZE, right: MIN_RIGHT_DOCK_SIZE }

export interface DockViewport {
  left: DockPanelId | null
  right: DockPanelId | null
  toggle: (side: DockSide, panel: DockPanelId) => void
}

export const DockViewportContext = createContext<DockViewport | null>(null)

export interface RequestedDock {
  side: DockSide
  panel: DockPanelId
}

export function getDockWidths(width: number | undefined, profile: DockProfile, requested?: RequestedDock | null) {
  const { leftBar, rightBar } = profile
  const preferred = {
    left: leftBar.visible ? leftBar.size : 0,
    right: rightBar.visible ? rightBar.size : 0,
  }
  if (!width) return preferred

  const available = width - MIN_EDITOR_WIDTH
  if (requested) {
    const { side } = requested
    const preferredWidth = side === 'left' ? leftBar.size : rightBar.size
    const inline = available - DOCK_SEPARATOR_WIDTH
    const usable = inline >= dockMinimums[side]
      ? inline
      : Math.floor((width - DOCK_SEPARATOR_WIDTH) / 2)
    return { left: 0, right: 0, [side]: Math.max(0, Math.min(preferredWidth, usable)) }
  }

  if (preferred.left && preferred.right &&
    available >= MIN_LEFT_DOCK_SIZE + MIN_RIGHT_DOCK_SIZE + 2 * DOCK_SEPARATOR_WIDTH) {
    const left = Math.min(preferred.left, available - MIN_RIGHT_DOCK_SIZE - 2 * DOCK_SEPARATOR_WIDTH)
    return { left, right: Math.min(preferred.right, available - left - 2 * DOCK_SEPARATOR_WIDTH) }
  }

  const inline = available - DOCK_SEPARATOR_WIDTH
  if (preferred.left && inline >= MIN_LEFT_DOCK_SIZE)
    return { left: Math.min(preferred.left, inline), right: 0 }
  if (preferred.right && inline >= MIN_RIGHT_DOCK_SIZE)
    return { left: 0, right: Math.min(preferred.right, inline) }
  return { left: 0, right: 0 }
}

export function getVisibleDockPanel(
  viewport: DockViewport | null,
  side: DockSide,
  dock: DockProfile['leftBar'],
): DockPanelId | null {
  return viewport ? viewport[side] : dock.visible ? dock.activePanelId : null
}
