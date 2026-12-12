import { EVENT } from '@/constants'
import useFileCacheStore from '@/helper/files'
import { checkUnsavedFiles, getUnsavedFileIds, saveUnsavedFiles } from '@/services/checkUnsavedFiles'
import { useEditorStateStore, useEditorStore } from '@/stores'
import { memo, type DragEvent, useCallback, useEffect, useRef } from 'react'
import { ArrowLeftIcon, ArrowRightIcon, XIcon } from 'lucide-react'
import { useTranslation } from '@/i18n'
import styled from 'styled-components'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { createDocumentLocationActions } from '../documentLocation'
import { showContextMenu } from '../ui-v2/ContextMenu'
import { EditorAreaHeader } from './EditorAreaHeader'
import { EditorAreaActionButton } from './EditorAreaAction'
import {
  hasEditorTabDragData,
  readEditorTabDragData,
  writeEditorTabDragData,
} from './editorDragData'
import { Dot, TabItem } from './styles'
import { getEditorTabId } from './editorTabIds'
import { closeEditorTab } from './closeEditorTab'

const Container = styled.div<{ $compact: boolean }>`
  display: flex;
  flex: 0 0 auto;
  height: 32px;
  min-width: 0;
  background-color: ${(props) => props.theme.editorTabBgColor};

  .tab-items {
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;

    &::-webkit-scrollbar {
      -webkit-appearance: none;
      display: none;
    }

    &__icon {
      margin: 0 2px;
    }

    &__right {
      margin-left: ${(props) => props.theme.spaceXs};
    }
  }

  .tab-control {
    display: flex;
    align-items: center;
    height: 100%;
    padding: 0 ${(props) => props.theme.spaceXs};
    box-sizing: border-box;
    border-bottom: 1px solid ${(props) => props.theme.borderColor};
    border-right: 1px solid ${(props) => props.theme.borderColor};
  }

  .tab-navigation {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .tab-filling {
    position: relative;
    flex: 1 1 ${(props) => (props.$compact ? '0' : '24px')};
    height: 100%;
    min-width: 0;
    box-sizing: border-box;
    border-bottom: 1px solid ${(props) => props.theme.borderColor};
    border-left: 1px solid ${(props) => props.theme.borderColor};

    &.mf-tab-drop-before::before {
      position: absolute;
      inset: 3px auto 3px -1px;
      width: 2px;
      border-radius: 1px;
      background: var(--mf-control-focus, ${(props) => props.theme.accentColor});
      content: '';
      pointer-events: none;
    }
  }
`
interface EditorAreaTabsProps {
  compact?: boolean
  groupId: string
}

interface EditorAreaTabProps {
  active: boolean
  close: (ev: React.MouseEvent<HTMLElement, MouseEvent> | undefined, id: string) => void
  compact: boolean
  groupId: string
  handleDragEnd: (e: DragEvent<HTMLElement>) => void
  handleDragOver: (e: DragEvent<HTMLElement>) => void
  handleDrop: (e: DragEvent<HTMLElement>) => void
  id: string
  index: number
  preview: boolean
  onSelect: (id: string) => void
}

type TabDropSide = 'before' | 'after'

const TAB_DRAG_SCROLL_EDGE = 32
const TAB_DRAG_SCROLL_MAX_SPEED = 12

export function getEditorTabDropIndex(
  tabIndex: number,
  pointerX: number,
  tabLeft: number,
  tabWidth: number,
) {
  return pointerX <= tabLeft + tabWidth / 2 ? tabIndex : tabIndex + 1
}

export function getEditorTabScrollAdjustment(
  containerLeft: number,
  containerRight: number,
  tabLeft: number,
  tabRight: number,
) {
  if (tabRight - tabLeft > containerRight - containerLeft) return tabLeft - containerLeft
  if (tabRight > containerRight) return tabRight - containerRight
  if (tabLeft < containerLeft) return tabLeft - containerLeft
  return 0
}

function getTabButton(container: HTMLElement | null, id: string) {
  return Array.from(container?.querySelectorAll<HTMLElement>('[data-mf-editor-tab-id]') ?? []).find(
    (tab) => tab.dataset.mfEditorTabId === id,
  )
}

function getTabRoot(tabButton: HTMLElement) {
  return tabButton.closest<HTMLElement>('[data-mf-editor-tab-index]') ?? tabButton
}

function revealTab(container: HTMLElement | null, tabButton: HTMLElement | undefined) {
  if (!container || !tabButton) return

  const containerRect = container.getBoundingClientRect()
  const tabRect = getTabRoot(tabButton).getBoundingClientRect()
  const adjustment = getEditorTabScrollAdjustment(
    containerRect.left,
    containerRect.right,
    tabRect.left,
    tabRect.right,
  )

  if (adjustment !== 0) {
    container.scrollLeft += adjustment
  }
}

function getTabLabel(fileName: string, compact: boolean) {
  if (!compact) return fileName

  const extensionIndex = fileName.lastIndexOf('.')
  if (extensionIndex <= 0) return fileName

  return fileName.slice(0, extensionIndex)
}

export type EditorTabNavigationKey = 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End'

export function getNextTabIndex(
  currentIndex: number,
  length: number,
  key: EditorTabNavigationKey,
): number {
  if (length <= 0 || currentIndex < 0 || currentIndex >= length) return -1
  if (key === 'Home') return 0
  if (key === 'End') return length - 1
  if (key === 'ArrowLeft') return currentIndex === 0 ? length - 1 : currentIndex - 1
  return currentIndex === length - 1 ? 0 : currentIndex + 1
}

const EditorAreaTab = memo((props: EditorAreaTabProps) => {
  const {
    active,
    close,
    compact,
    groupId,
    handleDragEnd,
    handleDragOver,
    handleDrop,
    id,
    index,
    preview,
    onSelect,
  } = props
  const hasUnsavedChanges = useEditorStateStore(
    (state) => state.idStateMap.get(id)?.hasUnsavedChanges ?? false,
  )
  const { t } = useTranslation()
  const file = useFileCacheStore((state) => state.entries[id])
  if (!file?.name) return null

  const { name: fileName, path: filePath } = file
  const tabLabel = getTabLabel(fileName, compact)

  const requestClose = (e?: React.MouseEvent<HTMLElement, MouseEvent>) => {
    e?.stopPropagation()
    e?.preventDefault()
    if (
      checkUnsavedFiles({
        fileIds: [id],
        onSaveAndClose: async () => {
          if (await saveUnsavedFiles([id])) {
            close(e, id)
          }
        },
        onUnsavedAndClose: () => {
          close(e, id)
        },
      }) > 0
    ) {
      return
    }
    close(e, id)
  }

  const handleMiddleClick = (e: React.MouseEvent<HTMLElement, MouseEvent>) => {
    if (e.button === 1) requestClose(e)
  }

  const handleContextMenu = (e: React.MouseEvent<HTMLElement, MouseEvent>) => {
    e.stopPropagation()
    e.preventDefault()
    const locationActions = filePath
      ? createDocumentLocationActions(filePath, t, useEditorStore.getState().getRootPath())
      : []
    showContextMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        ...locationActions,
        ...(locationActions.length ? [{ type: 'divider' as const }] : []),
        ...(preview ? [{
          label: t('contextmenu.editor_tab.keep_open'),
          value: 'keep_open',
          commandId: EVENT.app_keepEditorOpen,
          handler: () => useEditorStore.getState().keepFileOpen(groupId, id),
        }] : []),
        {
          label: t('contextmenu.editor_tab.close'),
          value: 'close',
          commandId: EVENT.app_closeCurrentEditorTab,
          handler: () => requestClose(),
        },
        {
          label: t('contextmenu.editor_tab.close_others'),
          value: 'close_others',
          handler: () => {
            const { closeOtherFilesInGroup, getGroup } = useEditorStore.getState()
            const otherIds = (getGroup(groupId)?.opened || []).filter((openedId) => openedId !== id)
            if (
              checkUnsavedFiles({
                fileIds: otherIds,
                onSaveAndClose: async (hasUnsavedFileIds) => {
                  if (
                    await saveUnsavedFiles(hasUnsavedFileIds) &&
                    getUnsavedFileIds(otherIds).length === 0
                  ) {
                    closeOtherFilesInGroup(groupId, id, otherIds)
                  }
                },
                onUnsavedAndClose: (discardedIds) => {
                  // A previously clean tab may have been edited while protection ran.
                  if (getUnsavedFileIds(otherIds).some((fileId) => !discardedIds.includes(fileId))) return
                  closeOtherFilesInGroup(groupId, id, otherIds)
                },
              }) > 0
            ) {
              return
            }
            closeOtherFilesInGroup(groupId, id, otherIds)
          },
        },
        {
          label: t('contextmenu.editor_tab.close_all'),
          value: 'close_all',
          handler: () => {
            const { closeAllFilesInGroup, getGroup } = useEditorStore.getState()
            const openedIds = [...(getGroup(groupId)?.opened || [])]
            if (
              checkUnsavedFiles({
                fileIds: openedIds,
                onSaveAndClose: async (hasUnsavedFileIds) => {
                  if (
                    await saveUnsavedFiles(hasUnsavedFileIds) &&
                    getUnsavedFileIds(openedIds).length === 0
                  ) {
                    closeAllFilesInGroup(groupId, openedIds)
                  }
                },
                onUnsavedAndClose: (discardedIds) => {
                  if (getUnsavedFileIds(openedIds).some((fileId) => !discardedIds.includes(fileId))) return
                  closeAllFilesInGroup(groupId, openedIds)
                },
              }) > 0
            ) {
              return
            }
            closeAllFilesInGroup(groupId, openedIds)
          },
        },
      ],
    })
  }

  const handleDragStart = (e: DragEvent<HTMLElement>) => {
    e.currentTarget.classList.add('mf-tab-dragging')
    writeEditorTabDragData(e.dataTransfer, {
      sourceGroupId: groupId,
      fileId: id,
    })
    e.dataTransfer.setData('text/plain', fileName)
  }

  return (
    <TabItem
      $active={active}
      data-mf-editor-tab-index={index}
      draggable
      onContextMenu={handleContextMenu}
      onDragEnd={handleDragEnd}
      onDragOver={handleDragOver}
      onDragStart={handleDragStart}
      onDrop={handleDrop}
      onMouseDown={handleMiddleClick}
    >
      <Tooltip disableHoverableContent>
        <TooltipTrigger
          asChild
          onFocus={(event) => {
            // Radix restores focus after a mouse menu action even when the pointer left the tab.
            if (!event.currentTarget.matches(':focus-visible')) event.preventDefault()
          }}
        >
          <button
            aria-label={[
              fileName,
              preview ? t('contextmenu.editor_tab.preview') : null,
              hasUnsavedChanges ? t('contextmenu.editor_tab.unsaved', {
                defaultValue: 'Unsaved changes',
              }) : null,
            ].filter(Boolean).join(', ')}
            aria-selected={active}
            aria-controls={`editor-panel-${groupId}`}
            className='tab-select'
            data-mf-editor-tab-id={id}
            data-mf-preview-tab={preview || undefined}
            id={getEditorTabId(groupId, id)}
            onClick={() => onSelect(id)}
            onDoubleClick={() => useEditorStore.getState().keepFileOpen(groupId, id)}
            role='tab'
            tabIndex={active ? 0 : -1}
            type='button'
          >
            <span
              className={preview ? 'italic' : undefined}
              style={{
                maxWidth: compact ? '112px' : '160px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {tabLabel}
            </span>
            {active && hasUnsavedChanges ? (
              <span aria-live='polite' className='sr-only' role='status'>
                {t('contextmenu.editor_tab.unsaved', { defaultValue: 'Unsaved changes' })}
              </span>
            ) : null}
          </button>
        </TooltipTrigger>
        <TooltipContent className='max-w-[min(32rem,90vw)] wrap-anywhere'>
          <div dir='ltr' className='whitespace-pre-wrap'>{filePath || fileName}</div>
          {preview ? <div>{t('contextmenu.editor_tab.preview_hint')}</div> : null}
        </TooltipContent>
      </Tooltip>
      <span className='mf-editor-tab-trailing'>
        {hasUnsavedChanges ? <Dot aria-hidden='true' className='mf-editor-tab-dirty' /> : null}
        <EditorAreaActionButton
          className='mf-editor-tab-close'
          icon={XIcon}
          label={t('contextmenu.editor_tab.close')}
          onClick={requestClose}
        />
      </span>
    </TabItem>
  )
})

const EditorAreaTabs = memo((props: EditorAreaTabsProps) => {
  const { compact = false, groupId } = props
  const group = useEditorStore((state) => state.getGroup(groupId))
  const openFileInGroup = useEditorStore((state) => state.openFileInGroup)
  const moveFileToGroup = useEditorStore((state) => state.moveFileToGroup)
  const htmlRef = useRef<HTMLDivElement>(null)
  const dropIndicatorRef = useRef<{ element: HTMLElement; side: TabDropSide } | undefined>(
    undefined,
  )
  const dragScrollFrameRef = useRef<number | undefined>(undefined)
  const dragScrollVelocityRef = useRef(0)
  const opened = group?.opened ?? []
  const openedSignature = opened.join('\u0000')
  const activeId = group?.activeId
  const showTabNavigation = !compact && opened.length > 1
  const { t } = useTranslation()

  const clearDropIndicator = useCallback(() => {
    const indicator = dropIndicatorRef.current
    if (!indicator) return

    indicator.element.classList.remove(`mf-tab-drop-${indicator.side}`)
    dropIndicatorRef.current = undefined
  }, [])

  const updateDropIndicator = useCallback(
    (element: HTMLElement, side: TabDropSide) => {
      const current = dropIndicatorRef.current
      if (current?.element === element && current.side === side) return

      clearDropIndicator()
      element.classList.add(`mf-tab-drop-${side}`)
      dropIndicatorRef.current = { element, side }
    },
    [clearDropIndicator],
  )

  const stopDragAutoScroll = useCallback(() => {
    dragScrollVelocityRef.current = 0
    if (typeof dragScrollFrameRef.current === 'number') {
      window.cancelAnimationFrame(dragScrollFrameRef.current)
      dragScrollFrameRef.current = undefined
    }
  }, [])

  const runDragAutoScroll = useCallback(() => {
    const container = htmlRef.current
    const velocity = dragScrollVelocityRef.current
    if (!container || velocity === 0) {
      dragScrollFrameRef.current = undefined
      return
    }

    const previousScrollLeft = container.scrollLeft
    container.scrollLeft += velocity
    if (container.scrollLeft === previousScrollLeft) {
      dragScrollVelocityRef.current = 0
      dragScrollFrameRef.current = undefined
      return
    }

    dragScrollFrameRef.current = window.requestAnimationFrame(runDragAutoScroll)
  }, [])

  const updateDragAutoScroll = useCallback(
    (pointerX: number) => {
      const container = htmlRef.current
      if (!container || container.scrollWidth <= container.clientWidth) {
        stopDragAutoScroll()
        return
      }

      const rect = container.getBoundingClientRect()
      if (rect.width <= 0) {
        stopDragAutoScroll()
        return
      }

      const edgeSize = Math.min(TAB_DRAG_SCROLL_EDGE, rect.width / 4)
      let velocity = 0

      if (pointerX < rect.left + edgeSize) {
        velocity = -Math.ceil(
          TAB_DRAG_SCROLL_MAX_SPEED * Math.min(1, (rect.left + edgeSize - pointerX) / edgeSize),
        )
      } else if (pointerX > rect.right - edgeSize) {
        velocity = Math.ceil(
          TAB_DRAG_SCROLL_MAX_SPEED * Math.min(1, (pointerX - (rect.right - edgeSize)) / edgeSize),
        )
      }

      dragScrollVelocityRef.current = velocity
      if (velocity === 0) {
        stopDragAutoScroll()
      } else if (typeof dragScrollFrameRef.current !== 'number') {
        dragScrollFrameRef.current = window.requestAnimationFrame(runDragAutoScroll)
      }
    },
    [runDragAutoScroll, stopDragAutoScroll],
  )

  useEffect(() => {
    const tabItems = htmlRef.current
    if (!tabItems) return

    const handleWheel = (event: WheelEvent) => {
      // Pinch-to-zoom is delivered as Ctrl-wheel by trackpads.
      if (event.ctrlKey || event.defaultPrevented) return
      if (tabItems.scrollWidth <= tabItems.clientWidth) return

      const rawDelta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
      if (rawDelta === 0) return

      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? tabItems.clientWidth : 1
      const previousScrollLeft = tabItems.scrollLeft
      tabItems.scrollLeft += rawDelta * scale

      if (tabItems.scrollLeft !== previousScrollLeft) {
        event.preventDefault()
      }
    }

    tabItems.addEventListener('wheel', handleWheel, { passive: false })
    return () => tabItems.removeEventListener('wheel', handleWheel)
  }, [])

  useEffect(() => {
    if (!activeId) return

    const frame = window.requestAnimationFrame(() => {
      revealTab(htmlRef.current, getTabButton(htmlRef.current, activeId))
    })

    return () => window.cancelAnimationFrame(frame)
  }, [activeId, openedSignature])

  useEffect(() => stopDragAutoScroll, [stopDragAutoScroll])

  const onSelectItem = useCallback(
    (id: string) => {
      openFileInGroup(groupId, id)
    },
    [groupId, openFileInGroup],
  )

  const handleDragOver = useCallback(
    (e: DragEvent<HTMLElement>) => {
      if (!hasEditorTabDragData(e.dataTransfer)) return

      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'

      const tabIndex = Number(e.currentTarget.dataset.mfEditorTabIndex)
      if (!Number.isInteger(tabIndex)) return

      const rect = e.currentTarget.getBoundingClientRect()
      const targetIndex = getEditorTabDropIndex(tabIndex, e.clientX, rect.left, rect.width)
      updateDropIndicator(e.currentTarget, targetIndex === tabIndex ? 'before' : 'after')
      updateDragAutoScroll(e.clientX)
    },
    [updateDragAutoScroll, updateDropIndicator],
  )

  const handleDrop = useCallback(
    (e: DragEvent<HTMLElement>) => {
      const dragData = readEditorTabDragData(e.dataTransfer)
      if (!dragData) return

      e.preventDefault()
      e.stopPropagation()
      const tabIndex = Number(e.currentTarget.dataset.mfEditorTabIndex)
      const rect = e.currentTarget.getBoundingClientRect()
      const targetIndex = Number.isInteger(tabIndex)
        ? getEditorTabDropIndex(tabIndex, e.clientX, rect.left, rect.width)
        : undefined

      clearDropIndicator()
      stopDragAutoScroll()
      moveFileToGroup(dragData.sourceGroupId, groupId, dragData.fileId, targetIndex)
    },
    [clearDropIndicator, groupId, moveFileToGroup, stopDragAutoScroll],
  )

  const handleFillingDragOver = useCallback(
    (e: DragEvent<HTMLElement>) => {
      if (!hasEditorTabDragData(e.dataTransfer)) return

      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'
      const lastTab = e.currentTarget.previousElementSibling
      const hasLastTab =
        lastTab instanceof HTMLElement && lastTab.dataset.mfEditorTabIndex !== undefined
      updateDropIndicator(hasLastTab ? lastTab : e.currentTarget, hasLastTab ? 'after' : 'before')
      updateDragAutoScroll(e.clientX)
    },
    [updateDragAutoScroll, updateDropIndicator],
  )

  const handleFillingDrop = useCallback(
    (e: DragEvent<HTMLElement>) => {
      const dragData = readEditorTabDragData(e.dataTransfer)
      if (!dragData) return

      e.preventDefault()
      e.stopPropagation()
      const targetIndex = useEditorStore.getState().getGroup(groupId)?.opened.length

      clearDropIndicator()
      stopDragAutoScroll()
      moveFileToGroup(dragData.sourceGroupId, groupId, dragData.fileId, targetIndex)
    },
    [clearDropIndicator, groupId, moveFileToGroup, stopDragAutoScroll],
  )

  const handleDragEnd = useCallback(
    (e: DragEvent<HTMLElement>) => {
      e.currentTarget.classList.remove('mf-tab-dragging')
      clearDropIndicator()
      stopDragAutoScroll()
    },
    [clearDropIndicator, stopDragAutoScroll],
  )

  const handleTabBarDragLeave = useCallback(
    (e: DragEvent<HTMLElement>) => {
      const relatedTarget = e.relatedTarget
      if (relatedTarget instanceof Node && e.currentTarget.contains(relatedTarget)) return

      clearDropIndicator()
      stopDragAutoScroll()
    },
    [clearDropIndicator, stopDragAutoScroll],
  )

  const close = useCallback(
    (ev: React.MouseEvent<HTMLElement, MouseEvent> | undefined, id: string) => {
      ev?.stopPropagation()
      closeEditorTab(groupId, id, (nextActiveId) => {
        const nextTab = getTabButton(htmlRef.current, nextActiveId)
        nextTab?.focus({ preventScroll: true })
        revealTab(htmlRef.current, nextTab)
      })
    },
    [groupId],
  )

  const handleTabListKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      // Leave IME navigation and OS/application shortcuts to their owners.
      if (
        event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229 ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey
      ) return
      const target = event.target
      if (!(target instanceof HTMLElement) || target.getAttribute('role') !== 'tab') return
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return

      const tabs = Array.from(
        event.currentTarget.querySelectorAll<HTMLElement>('[data-mf-editor-tab-id]'),
      )
      const currentIndex = tabs.indexOf(target)
      if (currentIndex < 0 || tabs.length === 0) return

      const nextIndex = getNextTabIndex(
        currentIndex,
        tabs.length,
        event.key as EditorTabNavigationKey,
      )

      const nextTab = tabs[nextIndex]
      const nextId = nextTab.dataset.mfEditorTabId
      if (!nextId) return

      event.preventDefault()
      nextTab.focus({ preventScroll: true })
      revealTab(htmlRef.current, nextTab)
      openFileInGroup(groupId, nextId)
    },
    [groupId, openFileInGroup],
  )

  const moveActiveTab = (dir: 'left' | 'right') => {
    const currentGroup = useEditorStore.getState().getGroup(groupId)
    if (!currentGroup) return

    const curIndex = currentGroup.opened.findIndex((openedId) => openedId === currentGroup.activeId)

    if (curIndex < 0) return

    if (dir === 'left') {
      if (currentGroup.opened.length > 0) {
        openFileInGroup(
          groupId,
          curIndex === 0
            ? currentGroup.opened[currentGroup.opened.length - 1]
            : currentGroup.opened[curIndex - 1],
        )
      }
    } else {
      if (currentGroup.opened.length > 0) {
        openFileInGroup(
          groupId,
          curIndex === currentGroup.opened.length - 1
            ? currentGroup.opened[0]
            : currentGroup.opened[curIndex + 1],
        )
      }
    }
  }

  return (
    <Container
      $compact={compact}
      className='editor-area-tabs'
      onDragLeave={handleTabBarDragLeave}
      role='tablist'
    >
      {showTabNavigation ? (
        <div className='tab-control'>
          <div className='tab-navigation'>
            <EditorAreaActionButton
              icon={ArrowLeftIcon}
              label={t('contextmenu.editor_tab.previous')}
              onClick={() => moveActiveTab('left')}
            />
            <EditorAreaActionButton
              icon={ArrowRightIcon}
              label={t('contextmenu.editor_tab.next')}
              onClick={() => moveActiveTab('right')}
            />
          </div>
        </div>
      ) : null}
      <div className='tab-items' onKeyDown={handleTabListKeyDown} ref={htmlRef}>
        {opened.map((id, index) => (
          <EditorAreaTab
            active={activeId === id}
            close={close}
            compact={compact}
            groupId={groupId}
            handleDragEnd={handleDragEnd}
            handleDragOver={handleDragOver}
            handleDrop={handleDrop}
            id={id}
            index={index}
            key={id}
            onSelect={onSelectItem}
            preview={group?.previewId === id}
          />
        ))}
        <div
          className='tab-filling'
          onDragOver={handleFillingDragOver}
          onDrop={handleFillingDrop}
        />
      </div>
      <EditorAreaHeader groupId={groupId} />
    </Container>
  )
})

export default EditorAreaTabs
