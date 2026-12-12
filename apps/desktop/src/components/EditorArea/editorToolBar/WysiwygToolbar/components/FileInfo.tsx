import { getFileObject } from '@/helper/files'
import { useEditorStore } from '@/stores'
import { FileTextIcon } from 'lucide-react'
import { memo } from 'react'
import { useTranslation } from '@/i18n'
import { EditorAreaActionButton } from '../../../EditorAreaAction'
import { openFileInfoDialog } from '../../../FileInfoDialog'

export const FileInfo = memo(() => {
  const activeId = useEditorStore((state) => state.activeId)
  const { t } = useTranslation()
  return (
    <EditorAreaActionButton
      aria-haspopup='dialog'
      icon={FileTextIcon}
      label={t('file.info')}
      onClick={() => {
        void openFileInfoDialog(t('file.info'), activeId ? getFileObject(activeId)?.path : undefined)
      }}
    />
  )
})
