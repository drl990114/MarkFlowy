import { listenForUpdateSession } from '@/services/update-session'
import { startSharedRecentFileHistory } from '@/services/recent-file-history'
import { startThemeLibrary } from '@/themes/library'
import { flushEditorResumeStates } from '@/stores/editorResumeStore'
import { closeWithDraftRecovery, listenForDraftReload } from '@/services/draft-recovery'
import { stageDraftRecovery } from '@/services/staged-draft-recovery'
import {
  pendingDraftRecoveryIds,
  subscribeDraftRecovery,
  waitForAllDraftRecovery,
} from '@/services/draftRecoveryState'
import { resolveDraftRecoveryBeforeClose } from '@/services/draftRecoveryActions'
import { commandRegistry } from '@/commands'
import { listenForCliRequests } from '@/services/cli'
import bus from '@/helper/eventBus'
import { hasFileExcludePatternsChanged } from '@/helper/file-exclude'
import { getFileObject } from '@/helper/files'
import { getFileNameFromPath, releaseSecurityScope } from '@/helper/filesys'
import { logger } from '@/helper/logger'
import { checkUpdate } from '@/helper/updater'
import { startPeriodicUpdateChecks } from '@/services/update-checks'
import { changeLng, i18n, i18nInit, locales, t, type Langs } from '@/i18n'
import { appSettingStoreSetup } from '@/services/app-setting'
import { openExternalPaths } from '@/services/open-external-paths'
import {
  addExistingMarkdownFileEdit,
  ensureDocument,
} from '@/services/editor-file'
import {
  createWindowSessionPersistence,
  isWindowSessionReload,
  readWindowSession,
  restoreWindowDocuments,
  type WindowSession,
} from '@/services/window-session'
import { clearWorkspaceOpenError, useWorkspaceOpenError } from '@/services/workspace-open-error'
import {
  createWorkspaceCachePersistence,
  type WorkspaceCache,
  type WorkspaceCachePersistence,
} from '@/services/workspace-cache'
import {
  OPEN_WORKSPACE_EXPLORER_EVENT,
  setWorkspaceSwitchHandler,
  switchWorkspaceInCurrentWindow as requestWorkspaceSwitch,
  waitForWorkspaceSwitches,
} from '@/services/workspace-switch'
import {
  attachWorkspaceSession,
  releaseDetachedWorkspaceScopes,
  switchWorkspaceSession,
} from '@/services/workspace-session'
import { refreshWorkspaceDirectory } from '@/services/workspace-refresh'
import { currentWindow } from '@/services/windows'
import { useEditorStore } from '@/stores'
import { consumeOpenedUrls, normalizeOpenedUrls, restoreOpenedUrls } from '@/startup/appearance'
import { createAppStartupCoordinator } from '@/startup/appStartupCoordinator'
import { restoreStartupWorkspace } from '@/startup/restoreStartupWorkspace'
import { createWorkspaceInputReader } from '@/startup/workspaceInputs'
import { markStartupStage } from '@/startup/performance'
import { afterStartupInteractive, waitForStartupInteractive } from '@/startup/interactive'
import { prepareStartupDocumentRead, prepareStartupEditorModules } from '@/startup/prepareEditor'
import { createOpenedUrlQueue } from '@/startup/openedUrlQueue'
import useAppSettingStore from '@/stores/useAppSettingStore'
import useLayoutStore from '@/stores/useLayoutStore'
import type { WorkspaceInfo } from '@/stores/useOpenedCacheStore'
import useOpenedCacheStore from '@/stores/useOpenedCacheStore'
import useRecentFilesStore from '@/stores/useRecentFilesStore'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { normalizeZoom } from '@/helper/webviewZoom'
import { LazyStore } from '@tauri-apps/plugin-store'
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { toast } from 'zens'
import useThemeStore from '../stores/useThemeStore'
import useGlobalKeyboard from './useKeyboard'
import useGlobalOSInfo from './useOSInfo'
import useWorkspaceWatcher from './useWorkspaceWatcher'

interface OpenedCacheReadResult {
  recent_workspaces: WorkspaceInfo[]
}

interface CliOpenPayload {
  path: string
  kind: 'auto' | 'file' | 'workspace'
}

interface CliCommandPayload {
  id: string
}

let workspaceCachePersistence: WorkspaceCachePersistence | undefined
let workspaceCacheStore: LazyStore | undefined
let windowSessionPersistence: ReturnType<typeof createWindowSessionPersistence> | undefined
let recentFileHistory: Awaited<ReturnType<typeof startSharedRecentFileHistory>> | undefined
let startupSession: WindowSession | undefined
let isolateStartupDrafts = false
let collectingStartupOpenedPaths = false
let preserveStartupDocuments = false
let freshStartupWindow = false

const flushOptionalRecentFileHistory = async () => {
  try {
    await recentFileHistory?.flush()
  } catch (error) {
    // Document and draft persistence is required; the recent-file index is not.
    logger.error('Failed to persist recent files; continuing with the saved document session', error)
  }
}

const setupDraftRecovery = async (
  signal?: AbortSignal,
  reload = false,
  preserveOpenDocuments = false,
) => {
  try {
    let reported = false
    const recovery = await stageDraftRecovery({
      cache: workspaceCacheStore,
      reload,
      signal,
      session: reload ? startupSession : undefined,
      freshWindow: reload && freshStartupWindow && !startupSession && !preserveOpenDocuments,
      isolatedWindow: reload && isolateStartupDrafts ? currentWindow.label : undefined,
      reopenPaths: reload && isolateStartupDrafts && preserveOpenDocuments
        ? useEditorStore.getState().opened.flatMap((id) => {
            const path = getFileObject(id)?.path
            return path ? [path] : []
          })
        : undefined,
      preserveOpenDocuments,
      onError: (error) => {
        logger.error('Failed to restore unsaved documents', error)
        if (!reported) toast.error(t('drafts.restore_failed'))
        reported = true
      },
    })
    void recovery.finished.then((count) => {
      markStartupStage('drafts-ready')
      if (count && !signal?.aborted) toast.success(t('drafts.restored', { count }))
    })
    await recovery.visibleReady
    markStartupStage('visible-drafts-ready')
  } catch (error) {
    logger.error('Failed to restore unsaved documents', error)
    toast.error(t('drafts.restore_failed'))
  }
}

const getExtFromPath = (path: string) => {
  const fileName = getFileNameFromPath(path) || ''
  const dotIndex = fileName.lastIndexOf('.')
  return dotIndex > -1 ? fileName.slice(dotIndex + 1) : ''
}

const setupWorkspaceCachePersistence = async (cacheStore: LazyStore) => {
  await windowSessionPersistence?.dispose()
  windowSessionPersistence = undefined
  await workspaceCachePersistence?.dispose()
  workspaceCacheStore = cacheStore
  workspaceCachePersistence = createWorkspaceCachePersistence(cacheStore)
  setWorkspaceSwitchHandler(performWorkspaceSwitch)
}

async function performWorkspaceSwitch(path: string | undefined) {
  const persistence = workspaceCachePersistence
  if (!persistence) throw new Error('Workspace persistence is not ready')

  if (path) {
    const owner = await invoke<string | null>('check_window_by_path', { path })
    if (owner && owner !== currentWindow.label) {
      await invoke('focus_window_by_label', { windowLabel: owner })
      await currentWindow.emitTo(owner, OPEN_WORKSPACE_EXPLORER_EVENT)
      return false
    }
  }
  // Session capture waits for recovery too. Resolve failed drafts before that
  // flush so the user can retry, preserve them or cancel the workspace switch.
  if (!await resolveDraftRecoveryBeforeClose()) return false
  const preservingDocuments = !path || !useEditorStore.getState().getRootPath()
  await windowSessionPersistence?.flush()
  const didSwitch = path ? await switchWorkspaceSession(path, persistence) : await attachWorkspaceSession(undefined, persistence)
  if (didSwitch) {
    useLayoutStore.getState().setWorkspaceContext(Boolean(path))
    // Startup restores drafts once after all explicit paths have been opened.
    if (path && appStartupCoordinator.getSnapshot().workspace.status !== 'loading') {
      await setupDraftRecovery(undefined, false, preservingDocuments)
    }
    ensureDocument()
    clearWorkspaceOpenError()
    appStartupCoordinator.recoverWorkspace(undefined)
  }
  return didSwitch
}

async function appThemeLibrarySetup() {
  try {
    await startThemeLibrary()
  } catch (error) {
    logger.error('Failed to load theme library:', error)
  } finally {
    useThemeStore.getState().fallbackStaleStartupTheme()
  }
}

const openedUrlQueue = createOpenedUrlQueue(async (openedUrls, target) => {
  try {
    await openExternalPaths(openedUrls, target, requestWorkspaceSwitch)
    // Also consume after success in case native eval completed just after the
    // event callback claimed this batch.
    consumeOpenedUrls(openedUrls)
  } catch (error) {
    restoreOpenedUrls(openedUrls)
    throw error
  }
})

async function openWorkspaceInCurrentWindow(path: string) {
  await requestWorkspaceSwitch(path)
}

async function openFileInCurrentWindow(path: string) {
  await invoke<boolean>('save_security_bookmark', { path })
  const fileName = getFileNameFromPath(path) || 'new-file.md'
  await addExistingMarkdownFileEdit({
    fileName,
    ext: getExtFromPath(path),
    path,
  })
}

async function handleCliOpen(payload: CliOpenPayload) {
  const isWorkspace =
    payload.kind === 'workspace' ||
    (payload.kind === 'auto' && (await invoke<boolean>('is_dir', { path: payload.path })))

  if (isWorkspace) {
    await openWorkspaceInCurrentWindow(payload.path)
  } else {
    await openFileInCurrentWindow(payload.path)
  }

  currentWindow.setFocus()
}

const throwIfStartupCancelled = (signal: AbortSignal) => {
  if (!signal.aborted) return

  throw signal.reason instanceof Error ? signal.reason : new Error('Startup cancelled')
}

const readWorkspaceInputs = createWorkspaceInputReader(async () => {
  const cacheStore = new LazyStore('.markflowy_workspaces.dat', { defaults: {}, autoSave: false })
  const [openedCache] = await Promise.all([
    invoke<OpenedCacheReadResult>('get_opened_cache'),
    cacheStore.init(),
  ])
  return { cacheStore, openedCache }
})

async function appWorkspaceSetup(signal: AbortSignal) {
  const restoreSessionLabel = window.__MARKFLOWY_BOOTSTRAP__?.restoreSessionLabel
  collectingStartupOpenedPaths = true
  startupSession = undefined
  isolateStartupDrafts = currentWindow.label !== 'main' || restoreSessionLabel !== undefined
  freshStartupWindow = restoreSessionLabel === null && !isWindowSessionReload(currentWindow.label)
  preserveStartupDocuments = false
  const { setRecentWorkspaces } = useOpenedCacheStore.getState()
  logger.debug('==== appWorkspaceSetup: Checking window.openedUrls ===')
  logger.debug('window.openedUrls', window.openedUrls)

  try {
    logger.debug('Creating LazyStore for workspace cache...')
    logger.debug('Invoking get_opened_cache...')
    const { cacheStore, openedCache: getOpenedCacheRes } = await readWorkspaceInputs(signal)
    throwIfStartupCancelled(signal)
    logger.debug('LazyStore created successfully')
    logger.debug('get_opened_cache result:', getOpenedCacheRes)

    const recentWorkspaces = getOpenedCacheRes.recent_workspaces
    setRecentWorkspaces(recentWorkspaces)
    const previousRecentFileHistory = recentFileHistory
    recentFileHistory = undefined
    try {
      await previousRecentFileHistory?.dispose()
      recentFileHistory = await startSharedRecentFileHistory()
    } catch (error) {
      // Recent-file history is optional. Keep the original history on disk and
      // restore the workspace/session history locally if shared storage fails.
      useRecentFilesStore.setState({ shared: false })
      logger.error('Failed to load shared recent files; using local session history', error)
    }
    await setupWorkspaceCachePersistence(cacheStore)

    let handledOpenedPaths = false
    for (;;) {
      // Claim the current batch before awaiting. Native open events merge any
      // later paths into the now-empty queue, so they cannot be erased when
      // this batch completes.
      const openedUrls = consumeOpenedUrls(window.openedUrls)
      if (openedUrls.length > 0) {
        logger.debug('Processing window.openedUrls:', openedUrls)
        await openedUrlQueue.enqueue(openedUrls, handledOpenedPaths ? 'preference' : 'current')
        handledOpenedPaths = true
        throwIfStartupCancelled(signal)
        continue
      }

      // A mounted runtime listener may have claimed a native-open batch while
      // the startup batch was still running. Do not publish workspace-ready
      // until that serialized work has also settled.
      await openedUrlQueue.drain()
      if (normalizeOpenedUrls(window.openedUrls).length === 0) break
    }
    collectingStartupOpenedPaths = false
    if (handledOpenedPaths) {
      isolateStartupDrafts = !useEditorStore.getState().getRootPath()
      preserveStartupDocuments = true
      return
    }

    startupSession = await readWindowSession(cacheStore, currentWindow.label, restoreSessionLabel)
    if (startupSession) {
      if (startupSession.rootPath) {
        try {
          await restoreStartupWorkspace(startupSession.rootPath, Promise.resolve(undefined), signal)
        } catch (error) {
          throwIfStartupCancelled(signal)
          useEditorStore.getState().setFolderDataPure(null)
          useWorkspaceOpenError.setState({ path: startupSession.rootPath, error })
        }
      }
      restoreWindowDocuments(startupSession)
      return
    }
    // A missing native snapshot must not reopen drafts belonging to a previous
    // lifetime of the same window label (for example main after an ordinary close).
    if (restoreSessionLabel !== undefined) freshStartupWindow = true

    if (restoreSessionLabel === undefined && currentWindow.label === 'main' && recentWorkspaces.length > 0) {
      logger.debug('Found recent workspaces:', recentWorkspaces)
      const targetWorkspacePath = recentWorkspaces[0].path
      logger.debug('Target workspace path:', targetWorkspacePath)

      logger.debug('Reading directory:', targetWorkspacePath)
      try {
        await restoreStartupWorkspace(
          targetWorkspacePath,
          cacheStore.get<WorkspaceCache>(targetWorkspacePath),
          signal,
        )
        throwIfStartupCancelled(signal)
      } catch (error) {
        logger.error('Failed to read directory:', targetWorkspacePath, error)
        logger.error('This might be due to sandbox restrictions or the directory no longer exists')
        throwIfStartupCancelled(signal)
        useEditorStore.getState().setFolderDataPure(null)
        useWorkspaceOpenError.setState({ path: targetWorkspacePath, error })
      }
    } else {
      logger.debug('No recent workspaces found')
    }
  } catch (error) {
    logger.error('Failed to load workspace', error)
    logger.error('Error stack:', error instanceof Error ? error.stack : 'No stack trace')
    throw error
  } finally {
    collectingStartupOpenedPaths = false
  }
}

async function refreshWorkspaceFileTree() {
  const { getRootPath } = useEditorStore.getState()
  const rootPath = getRootPath()

  if (!rootPath) {
    return
  }

  try {
    await refreshWorkspaceDirectory()
  } catch (error) {
    logger.error('Failed to refresh workspace after file exclude setting change', error)
  }
}

type AppShellData = Record<string, any>

async function applyWindowZoom(zoom: number) {
  try {
    await getCurrentWebview().setZoom(zoom)
  } catch (error) {
    logger.error('Failed to apply window zoom', error)
  }
}

const configuredLanguage = (language: unknown): Langs =>
  typeof language === 'string' && Object.hasOwn(locales, language) ? (language as Langs) : 'en'

async function initializeLanguage(language: Langs, signal: AbortSignal) {
  try {
    await i18nInit({ lng: language })
  } catch (error) {
    throwIfStartupCancelled(signal)
    if (language === 'en') throw error
    logger.error('Failed to load preferred language, using English for this session', error)
    await i18nInit({ lng: 'en' })
  }
}

const appShellSetup = async (signal: AbortSignal): Promise<AppShellData> => {
  void readWorkspaceInputs(signal)
  markStartupStage('settings-start')
  const settingData = await appSettingStoreSetup()
  markStartupStage('settings-ready')
  throwIfStartupCancelled(signal)

  const zoomSetup = settingData.webview_zoom === undefined
    ? Promise.resolve()
    : applyWindowZoom(normalizeZoom(settingData.webview_zoom))
  await Promise.all([
    useThemeStore.getState().syncFromSettings(settingData, 'startup'),
    initializeLanguage(configuredLanguage(settingData.language), signal),
    zoomSetup,
  ])
  throwIfStartupCancelled(signal)

  return settingData
}

const appStartupCoordinator = createAppStartupCoordinator<AppShellData, void>({
  loadShell: appShellSetup,
  loadWorkspace: async (_shell, signal) => {
    await appWorkspaceSetup(signal)
    useLayoutStore.getState().setWorkspaceContext(Boolean(useEditorStore.getState().getRootPath()))
    void prepareStartupEditorModules(signal).catch(() => undefined)
    markStartupStage('session-ready')
    markStartupStage('drafts-start')
    await setupDraftRecovery(signal, true, preserveStartupDocuments)
    ensureDocument()
    await windowSessionPersistence?.dispose()
    if (workspaceCacheStore)
      windowSessionPersistence = createWindowSessionPersistence(
        workspaceCacheStore,
        currentWindow.label,
      )
    void prepareStartupEditorModules(signal).catch(() => undefined)
    await prepareStartupDocumentRead(signal)
  },
})

export const startAppSetup = () => appStartupCoordinator.start()

let deferredAppSetupPromise: Promise<void> | undefined
let themeLibrarySetupPromise: Promise<void> | undefined

const startDeferredAppSetup = () => {
  if (!deferredAppSetupPromise) {
    deferredAppSetupPromise = Promise.all([
      useThemeStore.getState().syncSystemTheme(),
      // Only the main window checks for releases.
      window.__MARKFLOWY_E2E__ || currentWindow.label !== 'main'
        ? undefined
        : checkUpdate(),
    ]).then(() => undefined)
  }

  return deferredAppSetupPromise
}

export const useAppRuntimeSetup = () => {
  useEffect(() => {
    let disposed = false
    let startupReady = false
    let connecting = false
    let stop: (() => void) | undefined
    const connect = () => {
      if (disposed || !startupReady || connecting || pendingDraftRecoveryIds().length) return
      connecting = true
      void listenForCliRequests()
        .then((unlisten) => {
          stop = unlisten
          if (disposed) stop()
        })
        .catch((error) => logger.error('Failed to initialize CLI requests', error))
    }
    const unsubscribe = subscribeDraftRecovery(connect)
    // Wait for restored workspace/drafts before accepting mutations from a cold CLI launch.
    void startAppSetup()
      .then(waitForStartupInteractive)
      .then(async () => {
        if (disposed) return
        // A failed draft stays gated until the user retries or keeps and closes
        // it. Stay subscribed without repeatedly retrying a corrupt draft.
        await waitForAllDraftRecovery().catch((error) =>
          logger.error('Draft recovery is blocking CLI requests', error),
        )
        startupReady = true
        connect()
      })
      .catch((error) => logger.error('Failed to initialize CLI requests', error))
    return () => {
      disposed = true
      unsubscribe()
      stop?.()
    }
  }, [])
  const eventInit = useCallback(() => {
    const stopDraftReload = listenForDraftReload({
      canSave: () => appStartupCoordinator.getSnapshot().workspace.status === 'ready',
      onError: (error) => {
        logger.error('Failed to preserve drafts for reload', error)
        toast.error(t('drafts.reload_failed'))
      },
    })
    const updateSessionListener = listenForUpdateSession(currentWindow.label, {
      prepare: async () => {
        await appStartupCoordinator.start()
        await waitForWorkspaceSwitches()
        await waitForAllDraftRecovery()
      },
      flush: async () => {
        if (!workspaceCachePersistence || !windowSessionPersistence) throw new Error('Session persistence is not ready')
        flushEditorResumeStates()
        await workspaceCachePersistence.flush()
        await windowSessionPersistence.flush()
        await flushOptionalRecentFileHistory()
      },
    })
    let closeWindowPromise: Promise<boolean> | undefined
    const closeRequest = currentWindow.listen('tauri://close-requested', async () => {
      if (closeWindowPromise) {
        await closeWindowPromise
        return
      }

      const closeAttempt = appStartupCoordinator
        .start()
        .then(waitForWorkspaceSwitches)
        .then(() =>
          closeWithDraftRecovery(workspaceCacheStore, currentWindow.label, async () => {
            const rootPath = useEditorStore.getState().getRootPath()
            flushEditorResumeStates()
            appStartupCoordinator.cancel()
            // Keep persistence and the close listener alive if native teardown fails.
            await workspaceCachePersistence?.flush()
            await windowSessionPersistence?.flush()
            await flushOptionalRecentFileHistory()
            await releaseDetachedWorkspaceScopes()
            await releaseSecurityScope(rootPath)
            await invoke('close_session_window')
          }),
        )
        .catch((error) => {
          logger.error('Failed to close window safely', error)
          toast.error(t('drafts.close_failed'))
          return false
        })
        .then(async (closed) => {
          if (!closed) {
            await invoke('cancel_app_quit').catch((error) =>
              logger.error('Failed to cancel application quit', error),
            )
          }
          return closed
        })
      closeWindowPromise = closeAttempt

      try {
        await closeAttempt
      } finally {
        if (closeWindowPromise === closeAttempt) {
          closeWindowPromise = undefined
        }
      }
    })

    const refreshSharedSettings = async () => {
      const prevSettingData = useAppSettingStore.getState().settingData
      const nextSettingData = await appSettingStoreSetup('refresh')
      await useThemeStore.getState().syncFromSettings(nextSettingData, 'refresh')
      // A local selection may supersede the notification while native calls are pending.
      const zoom = normalizeZoom(useAppSettingStore.getState().settingData.webview_zoom)
      if (zoom !== normalizeZoom(prevSettingData.webview_zoom)) await applyWindowZoom(zoom)
      const language = useAppSettingStore.getState().settingData.language
      // The preference can be up to date while its translation bundle failed to load.
      const target = configuredLanguage(language)
      if (
        language === nextSettingData.language &&
        (language !== prevSettingData.language || i18n.language !== target)
      ) {
        try {
          await changeLng(target)
        } catch (error) {
          logger.error('Failed to apply shared language', error)
        }
      }

      if (hasFileExcludePatternsChanged(prevSettingData, nextSettingData)) {
        await refreshWorkspaceFileTree()
      }
    }

    let settingsRefresh = Promise.resolve()
    let refreshQueued = false
    const settingDataUpdate = currentWindow.listen('app_conf_change', () => {
      if (refreshQueued) return settingsRefresh
      refreshQueued = true
      // Multiple saves during one read need only one more read of the latest shared config.
      settingsRefresh = settingsRefresh
        .then(() => {
          refreshQueued = false
          return refreshSharedSettings()
        })
        .catch((error) => logger.error('Failed to refresh shared settings', error))
      return settingsRefresh
    })

    const unListenMenu = currentWindow.listen<string>('native:menu', ({ payload }) => {
      bus.emit(payload)
      commandRegistry.execute(payload)
    })

    const unListenOpenedUrls = currentWindow.listen<string[] | string>(
      'opened-urls',
      async ({ payload }) => {
        logger.debug('Received opened-urls event:', payload)
        // The shell mounts before workspace inputs finish loading. Keep early
        // native events in the bootstrap inbox so the target window claims its
        // initial file locally instead of forwarding it to another new window.
        if (collectingStartupOpenedPaths) {
          restoreOpenedUrls(payload)
          return
        }
        const openedUrls = consumeOpenedUrls(payload)
        if (openedUrls.length > 0) {
          try {
            await openedUrlQueue.enqueue(openedUrls)
          } catch (error) {
            logger.error('Failed to handle opened paths', error)
          }
        }
      },
    )

    const unListenCliOpen = currentWindow.listen<CliOpenPayload>(
      'cli:open',
      async ({ payload }) => {
        try {
          await handleCliOpen(payload)
        } catch (error) {
          logger.error('Failed to handle CLI open:', error)
          toast.error(`Failed to handle CLI open: ${error}`)
        }
      },
    )

    const unListenOpenExplorer = currentWindow.listen(OPEN_WORKSPACE_EXPLORER_EVENT, () => {
      useLayoutStore.getState().openExplorer()
    })

    const unListenCliCommand = currentWindow.listen<CliCommandPayload>(
      'cli:command',
      async ({ payload }) => {
        try {
          await commandRegistry.execute(payload.id)
        } catch (error) {
          logger.error('Failed to execute CLI command:', error)
          toast.error(`Failed to execute CLI command: ${error}`)
        }
      },
    )

    return () => {
      stopDraftReload()
      unListenMenu.then((fn) => fn())
      updateSessionListener.then((fn) => fn())
      closeRequest.then((fn) => fn())
      unListenOpenedUrls.then((fn) => fn())
      unListenCliOpen.then((fn) => fn())
      unListenOpenExplorer.then((fn) => fn())
      unListenCliCommand.then((fn) => fn())
      settingDataUpdate.then((fn) => fn())
    }
  }, [])

  // native event listener
  useEffect(() => {
    const unlisten = eventInit()

    return () => {
      unlisten()
    }
  }, [eventInit])

  useEffect(() => {
    // Load declarative themes after the application shell is available.
    if (!themeLibrarySetupPromise) themeLibrarySetupPromise = appThemeLibrarySetup()
    let stopChecks: (() => void) | undefined
    const cancel = afterStartupInteractive(() => {
      if (!window.__MARKFLOWY_E2E__ && currentWindow.label === 'main') {
        stopChecks = startPeriodicUpdateChecks()
      }
      markStartupStage('deferred-start')
      void startDeferredAppSetup().catch((error) => logger.error('Deferred startup failed', error))
    })
    return () => {
      cancel()
      stopChecks?.()
    }
  }, [])

  useEffect(() => {
    const updateWindowState = (workspacePath?: string) => {
      invoke('update_cli_window_state', {
        windowId: currentWindow.label,
        workspacePath: workspacePath || '',
      }).catch((error) => {
        logger.error('Failed to update CLI window state:', error)
      })
    }

    updateWindowState(useEditorStore.getState().getRootPath())
    const unsubscribe = useEditorStore.subscribe(
      (state) => state.getRootPath(),
      (rootPath) => {
        updateWindowState(rootPath)
      },
    )

    return () => {
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    const disposable = commandRegistry.onDidChangeCommands((commands) => {
      invoke('update_cli_command_state', {
        commands: commands.map((command) => ({
          id: command.id,
          label: command.label,
          category: command.category,
        })),
      }).catch((error) => {
        logger.error('Failed to update CLI command state:', error)
      })
    })

    return () => {
      disposable.dispose()
    }
  }, [])

  useGlobalOSInfo()
  useGlobalKeyboard()
  useWorkspaceWatcher()
}

const useAppSetup = () => {
  const snapshot = useSyncExternalStore(
    appStartupCoordinator.subscribe,
    appStartupCoordinator.getSnapshot,
    appStartupCoordinator.getSnapshot,
  )

  useEffect(() => {
    void startAppSetup()
  }, [])

  return {
    ...snapshot,
    cancel: appStartupCoordinator.cancel,
    retry: appStartupCoordinator.retry,
  }
}

export default useAppSetup
