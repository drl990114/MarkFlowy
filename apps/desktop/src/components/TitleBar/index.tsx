import { DocumentTitle } from './DocumentTitle'
import { isSingleDocumentLayout } from '../EditorArea/documentLayout'
import { useGlobalOSInfo } from '@/hooks'
import { useTranslation } from '@/i18n'
import { cn } from '@/lib/cn'
import { useEditorStore } from '@/stores'
import { WorkspaceActions } from '../WorkspaceActions'
import { AppMenuButton } from './AppMenuButton'
import { UpdateButton } from './UpdateButton'
import { WindowControls } from './WindowControls'
import { useWindowFullscreen } from './useWindowFullscreen'
import type { CSSProperties } from 'react'
import useResizeObserver from 'use-resize-observer'

export default function TitleBar() {
  const { osType } = useGlobalOSInfo()
  const { t } = useTranslation()
  const singleDocument = useEditorStore((state) => isSingleDocumentLayout(state.folderData?.[0]?.path, state.editorLayout))
  const isMacOS = osType === 'macos'
  const isWindows = osType === 'windows'
  const fullscreen = useWindowFullscreen(isMacOS)
  const { ref: leadingRef, width: leadingWidth } = useResizeObserver<HTMLDivElement>({
    box: 'border-box',
    round: Math.ceil,
  })
  const { ref: trailingRef, width: trailingWidth } = useResizeObserver<HTMLDivElement>({
    box: 'border-box',
    round: Math.ceil,
  })
  const titleMaxWidth =
    leadingWidth === undefined || trailingWidth === undefined
      ? '0px'
      : `max(0px, calc(100% - ${(Math.max(leadingWidth, trailingWidth) + 8) * 2}px))`

  // Linux keeps its native window decorations until frameless resizing and
  // window controls can be validated across the supported window managers.
  if (osType === 'linux') return null

  return (
    <header
      aria-label={t('titleBar.label')}
      className='relative z-10 flex h-[var(--mf-ui-title-bar-height)] w-full shrink-0 select-none items-center border-b border-titlebar-border bg-surface-titlebar text-content-primary'
      data-mf-platform={osType}
      data-slot='title-bar'
      data-tauri-drag-region
    >
      <div
        className={cn(
          'flex h-full items-center',
          isWindows ? 'mr-4 min-w-0' : 'shrink-0',
          isMacOS && !fullscreen ? 'pl-[76px]' : 'pl-2',
        )}
        data-tauri-drag-region
        ref={leadingRef}
      >
        <WorkspaceActions />
      </div>
      <div
        className={cn(
          'absolute inset-y-0 left-1/2 flex w-max min-w-0 max-w-(--mf-document-title-width) -translate-x-1/2 items-center justify-center overflow-hidden',
          isWindows && [
            'max-[500px]:static max-[500px]:h-full max-[500px]:flex-1 max-[500px]:max-w-none max-[500px]:translate-none',
            'max-[500px]:[&>[data-slot=document-title]]:pl-0',
          ],
        )}
        data-slot='title-bar-document'
        data-tauri-drag-region
        style={{ '--mf-document-title-width': titleMaxWidth } as CSSProperties}
      >
        {singleDocument ? <DocumentTitle /> : null}
      </div>
      <div
        className={cn('ml-auto flex h-full shrink-0 items-center', !isWindows && 'pr-1')}
        ref={trailingRef}
      >
        <UpdateButton />
        <AppMenuButton />
        {isWindows ? <WindowControls /> : null}
      </div>
    </header>
  )
}
