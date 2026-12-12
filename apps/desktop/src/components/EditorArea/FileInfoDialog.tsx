import { createDocumentLocationActions } from '@/components/documentLocation'
import { Button } from '@/components/ui/button'
import { useTranslation } from '@/i18n'
import { dialog } from '@/services/dialog'
import { invoke } from '@tauri-apps/api/core'
import { toast } from 'zens'

export interface FileNormalInfo {
  size: string
  last_modified: string
}

export async function openFileInfoDialog(title: string, path?: string) {
  let info: FileNormalInfo | undefined
  if (path) {
    try {
      info = await invoke<FileNormalInfo>('get_file_normal_info', { path })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
    }
  }

  void dialog.info({
    title,
    width: '600px',
    content: <FileInfoContent info={info} path={path} />,
  })
}

function FileInfoContent({ info, path }: { info?: FileNormalInfo; path?: string }) {
  const { t } = useTranslation()

  return (
    <div className='flex min-w-0 flex-col gap-2'>
      <span>
        {t('file.lastModified')}: {info?.last_modified || '—'}
      </span>
      <span>
        {t('file.size')}: {info?.size || '—'}
      </span>
      <div className='flex flex-wrap items-center gap-x-2 gap-y-1'>
        <span className='min-w-0 wrap-anywhere'>
          {t('file.path')}:{' '}
          <bdi dir='ltr' className='select-text whitespace-pre-wrap'>
            {path || '—'}
          </bdi>
        </span>
        {path && (
          <div className='flex flex-wrap gap-1'>
            {createDocumentLocationActions(path, t).map(({ value, label, icon: Icon, handler }) => (
              <Button key={value} size='sm' variant='outline' onClick={handler}>
                <Icon aria-hidden='true' size={14} strokeWidth={1.75} />
                {label}
              </Button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
