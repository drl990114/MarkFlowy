import { commandRegistry } from '@/commands'
import { EditorViewType, type EditorViewTypeValue } from '@/constants/editorViewType'
import { useBookmarkStore } from '@/extensions/bookmarks/store'
import bus from '@/helper/eventBus'
import { getFileObject } from '@/helper/files'
import { FileResultCode } from '@/helper/filesys'
import { isEmptyEditor } from '@/services/editor-file'
import { useEditorStateStore, useEditorStore } from '@/stores'
import useEditorViewTypeStore from '@/stores/useEditorViewTypeStore'
import useFileTypeConfigStore from '@/stores/useFileTypeConfigStore'
import { invoke } from '@tauri-apps/api/core'
import { debounce } from 'lodash'
import {
  Code2Icon,
  EllipsisIcon,
  EyeIcon,
  FileTextIcon,
  PencilLineIcon,
  type LucideIcon,
} from 'lucide-react'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from '@/i18n'
import styled from 'styled-components'
import { Space, toast } from 'zens'
import { showContextMenu } from '../ui-v2/ContextMenu'
import { EditorAreaActionButton } from './EditorAreaAction'
import { openFileInfoDialog, type FileNormalInfo } from './FileInfoDialog'
import { createPdfPrintMenuItem } from './pdf-print/pdfPrintMenuItem'
import { createPdfExportMenuItem } from './pdf-export/pdfExportMenuItem'
import { createPandocExportMenuItem } from './pandoc-export/pandocExportMenuItem'

const EMPTY_FILE_NORMAL_INFO: FileNormalInfo = {
  size: '',
  last_modified: '',
}

export const EditorInfoBar = memo(() => {
  const activeId = useEditorStore((state) => state.activeId)
  const getEditorContent = useEditorStore((state) => state.getEditorContent)

  const { editorViewTypeMap } = useEditorViewTypeStore()
  const { t } = useTranslation()
  const ref = useRef<HTMLButtonElement>(null)
  const ref1 = useRef<HTMLButtonElement>(null)
  const curFile = activeId ? getFileObject(activeId) : undefined
  const [fileNormalInfo, setFileNormalInfo] = useState<FileNormalInfo>(EMPTY_FILE_NORMAL_INFO)
  const hasUnsavedChanges = useEditorStateStore((state) =>
    activeId ? state.idStateMap.get(activeId)?.hasUnsavedChanges : undefined,
  )

  const filePath = curFile?.path
  useEffect(() => {
    if (!filePath) {
      setFileNormalInfo(EMPTY_FILE_NORMAL_INFO)
      return
    }
    let cancelled = false
    const refresh = debounce(async () => {
      try {
        const info = await invoke<FileNormalInfo>('get_file_normal_info', { path: filePath })
        if (!cancelled) setFileNormalInfo(info)
      } catch (error) {
        if (!cancelled) toast.error(error instanceof Error ? error.message : String(error))
      }
    }, 500)
    refresh()
    return () => {
      cancelled = true
      refresh.cancel()
    }
  }, [filePath, hasUnsavedChanges])

  const convertText = useCallback(
    async (variant: string) => {
      try {
        const content = getEditorContent(curFile?.id || '')
        const res = await invoke<{ code: FileResultCode; content: string }>('convert_text', {
          text: content || '',
          variant,
        })
        if (res.code === FileResultCode.Success) {
          bus.emit('editor_set_content', undefined, res.content)
        } else {
          toast.error(res.content)
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : String(error))
      }
    },
    [curFile?.id, getEditorContent],
  )

  const handleMoreAction = useCallback(() => {
    const rect = ref1.current?.getBoundingClientRect()
    if (rect === undefined) return
    const curBookMark = useBookmarkStore.getState().findBookmark(curFile?.path || '')
    const curFileTypeConfig = useFileTypeConfigStore
      .getState()
      .getFileTypeConfigById(curFile?.id || '')

    showContextMenu({
      x: rect.x,
      y: rect.y + rect.height,
      items: [
        {
          label: t('action.bookmark'),
          value: 'BookMark',
          checked: curBookMark !== undefined,
          handler: () => {
            if (curBookMark) {
              commandRegistry.execute('edit_bookmark_dialog', curBookMark)
            } else {
              commandRegistry.execute('open_bookmark_dialog', curFile)
            }
          },
        },
        {
          type: 'divider' as const,
        },
        {
          value: 'export_html',
          label: t('contextmenu.editor_tab.export_html'),
          handler: () => {
            bus.emit('editor_export_html')
          },
        },
        ...(curFileTypeConfig?.type === 'markdown'
          ? [
              createPdfExportMenuItem(t('pdf_export.export')),
              createPdfPrintMenuItem(t('pdf_export.print')),
              createPandocExportMenuItem(t),
            ]
          : []),
        {
          value: 'export_image',
          label: t('contextmenu.editor_tab.export_image'),
          handler: () => {
            bus.emit('editor_export_image')
          },
        },
        {
          type: 'divider' as const,
        },
        {
          label: t('action.convert_text'),
          value: 'convert_text',
          children: [
            {
              label: t('action.convert_simplified_to_traditional_tw'),
              value: 'zh-TW',
              handler: () => convertText('zh-TW'),
            },
            {
              label: t('action.convert_simplified_to_traditional_hk'),
              value: 'zh-HK',
              handler: () => convertText('zh-HK'),
            },
            {
              label: t('action.convert_traditional_to_simplified'),
              value: 'zh-Hans',
              handler: () => convertText('zh-Hans'),
            },
          ],
        },
      ],
    })
  }, [curFile, t, convertText])

  const handleViewClick = useCallback(() => {
    const rect = ref.current?.getBoundingClientRect()
    if (rect === undefined) return
    const editorViewType = editorViewTypeMap.get(curFile?.id || '') || 'wysiwyg'
    const { getFileTypeConfigById } = useFileTypeConfigStore.getState()
    const curFileTypeConfig = getFileTypeConfigById(curFile?.id || '')

    showContextMenu({
      x: rect.x,
      y: rect.y + rect.height,
      items: [
        {
          label: t('view.source_code'),
          value: EditorViewType.SOURCECODE,
          checked: editorViewType === EditorViewType.SOURCECODE,
          commandId: 'app_toggleEditorType',
          handler: () => bus.emit('editor_toggle_type', undefined, EditorViewType.SOURCECODE),
        },
        {
          label: t('view.wysiwyg'),
          value: EditorViewType.WYSIWYG,
          checked: editorViewType === EditorViewType.WYSIWYG,
          commandId: 'app_toggleEditorType',
          handler: () => bus.emit('editor_toggle_type', undefined, EditorViewType.WYSIWYG),
        },
        {
          label: t('view.preview'),
          value: EditorViewType.PREVIEW,
          checked: editorViewType === EditorViewType.PREVIEW,
          handler: () => bus.emit('editor_toggle_type', undefined, EditorViewType.PREVIEW),
        },
      ].filter((item) => {
        return curFileTypeConfig ? curFileTypeConfig?.supportedModes?.includes(item.value) : false
      }),
    })
  }, [curFile, editorViewTypeMap, t])

  const editorViewType = editorViewTypeMap.get(curFile?.id || '') || 'wysiwyg'

  const viewTypeIconMap: Record<EditorViewTypeValue, LucideIcon> = {
    [EditorViewType.SOURCECODE]: Code2Icon,
    [EditorViewType.WYSIWYG]: PencilLineIcon,
    [EditorViewType.PREVIEW]: EyeIcon,
  }
  const ViewTypeIcon = viewTypeIconMap[editorViewType]

  if (!activeId || !curFile || isEmptyEditor(curFile.id)) return null

  return (
    <Container>
      {fileNormalInfo.last_modified ? (
        <Space>
          <span>
            {t('file.lastModified')}: {fileNormalInfo.last_modified}
          </span>
          <EditorAreaActionButton
            icon={FileTextIcon}
            label={t('file.info')}
            onClick={() => openFileInfoDialog(t('file.info'), filePath)}
          />
        </Space>
      ) : (
        <div />
      )}

      <Space>
        <EditorAreaActionButton
          icon={ViewTypeIcon}
          label={
            editorViewType === EditorViewType.SOURCECODE
              ? t('view.source_code')
              : editorViewType === EditorViewType.PREVIEW
                ? t('view.preview')
                : t('view.wysiwyg')
          }
          ref={ref}
          onClick={handleViewClick}
        />
        <EditorAreaActionButton
          icon={EllipsisIcon}
          label={t('action.more')}
          ref={ref1}
          onClick={handleMoreAction}
        />
      </Space>
    </Container>
  )
})

const Container = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px;
  font-size: ${(props) => props.theme.fontXs};
  background-color: ${(props) => props.theme.bgColor};
`
