import { scheduleActiveEditorFocus } from '@/components/EditorArea/focusActiveEditor'
import { useTranslation } from '@/i18n'
import useLayoutStore, {
  isDockPanelAvailable,
  type DockPanelId,
  type DockSide,
} from '@/stores/useLayoutStore'
import { StatusBarButton } from '@/components/StatusBar/StatusBarButton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import useFileCacheStore from '@/helper/files'
import { getContainingWorkspaceFolder } from '@/helper/pathIdentity'
import useOpen from '@/hooks/useOpen'
import { getDockPanelDefinition } from './dockPanels'
import useEditorStore from '@/stores/useEditorStore'
import { useContext, useEffect, useRef, useState } from 'react'
import { DockPanelContextMenu } from './DockPanelMenu'
import {
  clearDockDrag,
  hasDockPanelDragData,
  readDockPanelDragData,
  useDockDragStore,
  writeDockPanelDragData,
} from './dockDragData'
import { moveDockPanel } from './dockActions'
import { useDockDropTarget } from './useDockDropTarget'
import { DockViewportContext, getVisibleDockPanel } from './dockViewport'

export function scheduleDockFocus(side: DockSide): void {
  window.requestAnimationFrame(() => {
    const dock = document.querySelector<HTMLElement>(
      `[data-mf-dock-side="${side}"][data-mf-dock-visible="true"]`,
    )
    if (!dock) return

    const focusTarget = dock.querySelector<HTMLElement>(
      '[data-mf-dock-initial-focus], input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )
    ;(focusTarget ?? dock).focus({ preventScroll: true })
  })
}

function OpenContainingFolder() {
  const { t } = useTranslation()
  const { openFolder } = useOpen()
  const activeId = useEditorStore((state) => state.activeId)
  const path = useFileCacheStore((state) => (activeId ? state.entries[activeId]?.path : undefined))
  const folder = getContainingWorkspaceFolder(path)
  const [opening, setOpening] = useState(false)
  if (!folder) return null

  const label = t('sidebar.open_containing_folder')
  const Icon = getDockPanelDefinition('explorer').icon
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <StatusBarButton
          aria-label={label}
          className='mf-dock-switcher__button'
          disabled={opening}
          format='icon'
          onClick={async () => {
            setOpening(true)
            try {
              await openFolder(folder)
            } finally {
              setOpening(false)
            }
          }}
        >
          <Icon aria-hidden='true' size={14} strokeWidth={1.75} />
        </StatusBarButton>
      </TooltipTrigger>
      <TooltipContent side='top'>
        {label}
        <span className='block max-w-[min(24rem,80vw)] truncate text-ui-caption text-content-muted' dir='ltr'>
          {folder}
        </span>
      </TooltipContent>
    </Tooltip>
  )
}

export function DockSwitcher({ side }: { side: DockSide }) {
  const { t } = useTranslation()
  const dock = useLayoutStore((state) => (side === 'left' ? state.leftBar : state.rightBar))
  const viewport = useContext(DockViewportContext)
  const visiblePanel = getVisibleDockPanel(viewport, side, dock)
  const toggleDockPanel = useLayoutStore((state) => state.toggleDockPanel)
  const hasWorkspace = useEditorStore((state) => Boolean(state.folderData?.[0]?.path))
  const panelOrder = useLayoutStore((state) => state.panelOrder)
  const draggedPanelId = useDockDragStore((state) => state.panelId)
  const dragging = draggedPanelId !== null
  const [insertion, setInsertion] = useState<{
    panelId: DockPanelId
    index: number
    edge: 'before' | 'after'
  } | null>(null)
  const suppressClickUntil = useRef(0)
  const dropTarget = useDockDropTarget(side)
  useEffect(() => {
    if (!dragging) setInsertion(null)
  }, [dragging])

  const handleSelect = (panelId: DockPanelId) => {
    if (viewport) {
      viewport.toggle(side, panelId)
      return
    }
    const isClosing = visiblePanel === panelId
    toggleDockPanel(side, panelId)

    if (isClosing) {
      scheduleActiveEditorFocus()
    } else {
      scheduleDockFocus(side)
    }
  }

  return (
    <div
      aria-label={t(side === 'left' ? 'sidebar.leftDock' : 'sidebar.rightDock')}
      className={`mf-dock-switcher${dragging && dropTarget.over ? ' mf-dock-drop-active' : ''}`}
      role='group'
      {...dropTarget.handlers}
      onDragOver={(event) => {
        if (hasDockPanelDragData(event.dataTransfer)) setInsertion(null)
        dropTarget.handlers.onDragOver(event)
      }}
      onDragLeave={(event) => {
        dropTarget.handlers.onDragLeave(event)
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          setInsertion(null)
      }}
    >
      {panelOrder[side].map((id, index) => {
        if (!isDockPanelAvailable(id, hasWorkspace)) {
          return id === 'explorer' ? <OpenContainingFolder key={id} /> : null
        }
        const panel = getDockPanelDefinition(id)
        const label = t(panel.labelKey, { defaultValue: panel.fallbackLabel })
        const pressed = visiblePanel === panel.id
        const tooltipLabel = pressed
          ? `${t('common.close')} · ${t(side === 'left' ? 'sidebar.leftDock' : 'sidebar.rightDock')}`
          : label
        const Icon = panel.icon

        return (
          <span
            className='mf-dock-switcher__item'
            key={panel.id}
            data-drop-edge={
              dragging && insertion?.panelId === panel.id ? insertion.edge : undefined
            }
            onDragOver={(event) => {
              if (!hasDockPanelDragData(event.dataTransfer)) return
              event.preventDefault()
              event.stopPropagation()
              event.dataTransfer.dropEffect = 'move'
              const rect = event.currentTarget.getBoundingClientRect()
              const after = event.clientX >= rect.left + rect.width / 2
              setInsertion({
                panelId: panel.id,
                index: index + (after ? 1 : 0),
                edge: after ? 'after' : 'before',
              })
            }}
            onDrop={(event) => {
              if (!hasDockPanelDragData(event.dataTransfer)) return
              event.preventDefault()
              event.stopPropagation()
              const panelId = readDockPanelDragData(event.dataTransfer)
              if (panelId)
                moveDockPanel(
                  panelId,
                  side,
                  insertion?.panelId === panel.id ? insertion.index : index,
                )
              setInsertion(null)
              clearDockDrag()
            }}
          >
            <DockPanelContextMenu
              panelId={panel.id}
              tooltip={
                <>
                  {tooltipLabel}
                  <span className='block text-ui-caption text-content-muted'>
                    {t('sidebar.drag_hint')}
                  </span>
                </>
              }
            >
              <StatusBarButton
                aria-label={label}
                aria-pressed={pressed}
                className='mf-dock-switcher__button'
                data-mf-dock-panel-id={panel.id}
                data-drag-source={draggedPanelId === panel.id ? '' : undefined}
                format='icon'
                draggable
                onDragStart={(event) => {
                  suppressClickUntil.current = Date.now() + 150
                  writeDockPanelDragData(event.dataTransfer, panel.id)
                }}
                onDragEnd={() => {
                  suppressClickUntil.current = Date.now() + 150
                  clearDockDrag()
                  setInsertion(null)
                }}
                onClick={() => {
                  if (!dragging && Date.now() >= suppressClickUntil.current) handleSelect(panel.id)
                }}
              >
                <Icon
                  aria-hidden='true'
                  className={pressed ? 'text-primary' : undefined}
                  size={14}
                  strokeWidth={1.75}
                />
              </StatusBarButton>
            </DockPanelContextMenu>
          </span>
        )
      })}
    </div>
  )
}
