import type { ProviderUpdate } from '@/extensions/ai/providerCredentials'
import { logger } from '@/helper/logger'
import useAppSettingStore from '@/stores/useAppSettingStore'
import { syncErrorReportingPreference } from '@/startup/sentry'
import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'

let errorReportingPreferenceRevision = 0
let errorReportingRevoked = false

export const appSettingStoreSetup = async (source: 'startup' | 'refresh' = 'startup') => {
  const { setSettingData } = useAppSettingStore.getState()

  try {
    logger.debug('Invoking get_app_conf...')
    const settingData = await invoke<Record<string, any>>('get_app_conf')
    logger.info('Loaded app settings')
    setSettingData(settingData)
    syncErrorReportingPreference(
      settingData.error_reporting_enabled === true && !errorReportingRevoked,
    )
    return settingData
  } catch (error) {
    if (source === 'refresh') throw error
    logger.error('Failed to load app setting:', error)
    logger.error('Error stack:', error instanceof Error ? error.stack : 'No stack trace')
    const defaultSetting = {
      theme: 'light',
      theme_mode: 'light',
      theme_accent_color: 'system',
      language: 'en',
      webview_zoom: '1.0',
      auto_update: false,
      open_file_in_new_window: true,
      editor_enable_preview_tabs: true,
      ai_chat_send_shortcut: 'enter',
    }
    setSettingData(defaultSetting)
    syncErrorReportingPreference(false)
    return defaultSetting
  }
}

let settingWriteQueue: Promise<void> = Promise.resolve()

/** Commit only changed fields; Rust merges them with the latest shared config. */
export const writeSettingPatch = (patch: Record<string, unknown>): Promise<void> => {
  if (
    Object.keys(patch).some(
      (key) =>
        key === 'ai_credentials' ||
        key === 'ai_connections' ||
        /^extensions_.*_(apikey|request_headers|apibase)$/.test(key),
    )
  )
    return Promise.reject(new Error('Use saveAIProvider for connection settings'))
  const changesErrorReporting = Object.hasOwn(patch, 'error_reporting_enabled')
  const preferenceRevision = changesErrorReporting ? ++errorReportingPreferenceRevision : undefined
  // Revocation takes effect even while an earlier settings write is pending.
  if (patch.error_reporting_enabled === false) {
    errorReportingRevoked = true
    syncErrorReportingPreference(false)
  }
  const write = settingWriteQueue.then(async () => {
    const { settingData, setSettingData } = useAppSettingStore.getState()
    // Remembered dialog choices become active only after they are persisted.
    const { dialog_preferences: _preferences, ...optimisticPatch } = patch
    const newSettingData = {
      ...settingData,
      ...optimisticPatch,
    }

    setSettingData(newSettingData)

    try {
      const committed = await invoke<Record<string, unknown>>('save_app_conf', { data: patch })
      setSettingData(committed)

      if (changesErrorReporting && preferenceRevision === errorReportingPreferenceRevision) {
        errorReportingRevoked = false
      }
      syncErrorReportingPreference(
        committed.error_reporting_enabled === true && !errorReportingRevoked,
      )

      void emit('app_conf_change').catch((error: unknown) => {
        logger.error('Failed to notify other windows about saved settings:', error)
      })
    } catch (error) {
      logger.error('Failed to write app setting:', error)
      setSettingData(settingData)
      throw error
    }
  })
  settingWriteQueue = write.catch(() => undefined)
  return write
}

export const writeSettingData = async (
  item: Pick<Setting.SettingItem, 'key' | 'afterWrite'>,
  value: any,
) => {
  await writeSettingPatch({ [item.key]: value })
  item.afterWrite?.(value)
}

/** Secrets must never enter optimistic state, error logs or cross-window events. */
export function saveAIProvider(data: ProviderUpdate): Promise<void> {
  const write = settingWriteQueue.then(async () => {
    const committed = await invoke<Record<string, unknown>>('save_ai_provider', { data })
    useAppSettingStore.getState().setSettingData(committed)
    void emit('app_conf_change').catch((error: unknown) => {
      logger.error('Failed to notify other windows about saved settings:', error)
    })
  })
  settingWriteQueue = write.catch(() => undefined)
  return write
}

const appSettingService = {
  appSettingStoreSetup,
  writeSettingData,
  writeSettingPatch,
}

export default appSettingService
