import { Button } from '@/components/ui/button'
import { withPreservedUpdateSession } from '@/services/update-session'
import { currentWindow } from '@/services/windows'
import { recordUpdateAttempt } from '@/services/update-recovery'
import useUpdaterStore from '@/stores/useUpdaterStore'
import { invoke } from '@tauri-apps/api/core'
import { type } from '@tauri-apps/plugin-os'
import type { Update } from '@tauri-apps/plugin-updater'
import { check } from '@tauri-apps/plugin-updater'
import { i18n } from '@/i18n'
import { toast } from 'zens'
import { logger } from './logger'

let checkPromise: Promise<Update | null> | undefined
let installPromise: Promise<void> | undefined
const releasedUpdates = new WeakSet<Update>()

const closeUpdate = async (update: Update) => {
  if (releasedUpdates.has(update)) return
  releasedUpdates.add(update)
  try {
    await update.close()
  } catch (error) {
    logger.error('Close update resource failed:', error)
  }
}

export const installUpdate = (update: Update): Promise<void> => {
  if (installPromise) return installPromise
  const state = useUpdaterStore.getState()
  if (state.installedVersion) return Promise.resolve()

  const currentUpdate = state.update ?? (releasedUpdates.has(update) ? null : update)
  if (!currentUpdate) return Promise.resolve()
  installPromise = Promise.resolve()
    .then(async () => {
      const id = toast.loading(i18n.t('updater.downloading'))

      try {
        // Download while editing remains available; only installation needs the session barrier.
        await currentUpdate.download()
        await withPreservedUpdateSession(currentWindow.label, async () => {
          if (type() === 'windows') await recordUpdateAttempt(currentUpdate)
          await currentUpdate.install()
        })
        useUpdaterStore.setState({ update: null, installedVersion: currentUpdate.version })
        await closeUpdate(currentUpdate)
        toast.dismiss(id)
        toast.success(i18n.t('updater.install_success'), {
          action: {
            label: i18n.t('updater.restart'),
            onClick: async () => {
              try {
                await withPreservedUpdateSession(currentWindow.label, () => invoke('app_restart'))
              } catch (error) {
                toast.error(i18n.t('updater.install_failed', { error: String(error) }))
              }
            },
          },
        })
      } catch (error) {
        toast.dismiss(id)
        toast.error(i18n.t('updater.install_failed', { error: String(error) }))
      } finally {
        useUpdaterStore.setState({ isInstalling: false })
      }
    })
    .finally(() => {
      installPromise = undefined
    })
  useUpdaterStore.setState({ update: currentUpdate, isInstalling: true })
  return installPromise
}

export const fetchUpdate = (): Promise<Update | null> => {
  const state = useUpdaterStore.getState()
  if (state.installedVersion) return Promise.resolve(null)
  if (state.isInstalling) return Promise.resolve(state.update)
  if (checkPromise) return checkPromise

  checkPromise = (async () => {
    let update: Update | null

    try {
      try {
        update = await check({
          headers: {
            'X-AccessKey': 'Z_a1MB4UFk1vRd-v7D11Zw',
          },
        })
      } catch (error) {
        logger.error('Check update error1:', error)
        update = await check()
      }
    } catch (error) {
      toast.error(i18n.t('updater.check_failed', { error: String(error) }))
      logger.error('Check update error2:', error)
      return useUpdaterStore.getState().update
    }

    const latestState = useUpdaterStore.getState()
    if (latestState.installedVersion || latestState.isInstalling) {
      if (update && update !== latestState.update) await closeUpdate(update)
      return useUpdaterStore.getState().update
    }

    // A new check owns a separate native resource, even for the same release.
    if (update && latestState.update?.version === update.version) {
      if (update !== latestState.update) await closeUpdate(update)
      return useUpdaterStore.getState().update
    }

    useUpdaterStore.setState({ update })
    if (latestState.update) await closeUpdate(latestState.update)
    return useUpdaterStore.getState().update
  })().finally(() => {
    checkPromise = undefined
  })

  return checkPromise
}

export const checkUpdate = async () => {
  const previousVersion = useUpdaterStore.getState().update?.version
  const update = await fetchUpdate()
  if (!update || update.version === previousVersion || useUpdaterStore.getState().isInstalling) return

  const toastId = 'available-update'
  const isCurrentOffer = () => useUpdaterStore.getState().update?.version === update.version
  const installOfferedUpdate = () => {
    if (!isCurrentOffer()) return
    toast.dismiss(toastId)
    void installUpdate(update)
  }

  let detailsOpen = false
  const showUpdateDetails = async () => {
    if (detailsOpen) return
    detailsOpen = true
    try {
      const [{ UpdateDialogContent }, { dialog }] = await Promise.all([
        import('@/components/UpdateDialogContent'),
        import('@/services/dialog'),
      ])
      if (!isCurrentOffer()) return

      const confirmation = dialog.confirm({
        title: i18n.t('about.newVersion'),
        content: (
          <UpdateDialogContent
            body={update.body}
            locale={i18n.resolvedLanguage ?? i18n.language}
            releaseDate={update.date}
            releaseDateLabel={i18n.t('about.release')}
            version={update.version}
          />
        ),
        size: 'lg',
        actions: [
          { id: 'cancel', label: i18n.t('common.cancel') },
          { id: 'install', label: i18n.t('about.install'), primary: true },
        ],
      })
      toast.dismiss(toastId)
      const action = await confirmation
      if (action === 'install' && isCurrentOffer()) void installUpdate(update)
    } catch (error) {
      logger.error('Open update details failed:', error)
    } finally {
      detailsOpen = false
    }
  }

  toast.info(i18n.t('about.newVersion'), {
    id: toastId,
    className: 'flex-wrap',
    description: `v${update.version}`,
    duration: Infinity,
    action: (
      <div className='flex w-full flex-wrap justify-end gap-2'>
        <Button size='sm' variant='outline' onClick={() => void showUpdateDetails()}>
          {i18n.t('updater.view_release_notes')}
        </Button>
        <Button size='sm' onClick={installOfferedUpdate}>
          {i18n.t('updater.download_and_install')}
        </Button>
      </div>
    ),
  })
}
