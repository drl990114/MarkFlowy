import { getRelativeFilePath } from '@/helper/pathIdentity'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import { revealItemInDir } from '@tauri-apps/plugin-opener'
import { CopyIcon, FolderOpenIcon } from 'lucide-react'
import { toast } from 'zens'

export function createDocumentLocationActions(
  path: string,
  t: (key: string) => string,
  workspaceRoot?: string,
) {
  const copy = async (text: string) => {
    try {
      await writeText(text)
      toast.success(t('file.pathCopied'))
    } catch {
      toast.error(t('file.copyPathFailed'))
    }
  }

  const actions = [
    {
      value: 'show_in_folder',
      label: t('contextmenu.explorer.show_in_folder'),
      icon: FolderOpenIcon,
      handler: async () => {
        try {
          await revealItemInDir(path)
        } catch {
          toast.error(t('file.showInFolderFailed'))
        }
      },
    },
    {
      value: 'copy_path',
      label: t('file.copyPath'),
      icon: CopyIcon,
      handler: () => copy(path),
    },
  ]

  const relative = workspaceRoot && getRelativeFilePath(path, workspaceRoot)
  if (relative && !relative.split('/').includes('..')) {
    actions.push({
      value: 'copy_relative_path',
      label: t('contextmenu.explorer.copy_relative_path'),
      icon: CopyIcon,
      handler: () => copy(relative),
    })
  }

  return actions
}
