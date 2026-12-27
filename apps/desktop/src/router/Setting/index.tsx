import { SnippetSetting } from './SnippetSetting'
import type { SettingLeaveGuard } from './types'
import { HistorySetting } from './HistorySetting'
import Logo from '@/assets/logo.svg?react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { OpenSettingTarget } from '@/extensions/ai/aiProvidersService'
import { fetchUpdate, installUpdate } from '@/helper/updater'
import { useTranslation } from '@/i18n'
import { appSettingStoreSetup } from '@/services/app-setting'
import { dialog } from '@/services/dialog'
import useAppInfoStore from '@/stores/useAppInfoStore'
import useLayoutStore from '@/stores/useLayoutStore'
import useUpdaterStore from '@/stores/useUpdaterStore'
import { invoke } from '@tauri-apps/api/core'
import classNames from 'classnames'
import { ArrowLeft, Search } from 'lucide-react'
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useMedia } from 'react-use'
import { toast } from 'zens'
import { SettingDialog } from './component/SettingDialog'
import SettingGroup from './component/SettingGroup'
import { SettingNavigation } from './component/SettingNavigation'
import { AIProviderSettings } from './AIProviderSettings'
import { CopilotSetting } from './CopilotSetting'
import { ExportSetting } from './ExportSetting'
import { ImageSetting } from './ImageSetting'
import { KeyboardTable } from './KeyboardTable'
import { useSettingMap } from './useSettingMap'
import {
  createSettingSearchIndex,
  filterSettingSearchEntries,
  getSettingGroupAnchorId,
  type SettingCategoryKey,
  type SettingSearchEntry,
} from './settingSearch'
import { Support } from './Support'
import { ThemeSetting } from './ThemeSetting'
import { ThemeStore } from './ThemeStore'
import { ThemeCustomization } from './ThemeStore/ThemeCustomization'
import type { MfTheme } from '@markflowy/theme'

function isSettingGroup(
  group: Setting.SettingGroup | Setting.SettingItem,
): group is Setting.SettingGroup {
  return typeof group === 'object'
}

const getNavigationItemId = (prefix: string, value: string) =>
  `${prefix}-${value.replace(/[^a-zA-Z0-9_-]+/g, '-')}`

interface SettingFocusTarget {
  categoryKey: SettingCategoryKey
  groupKey?: string
  childId?: string
  settingKey?: string
}

export interface SettingNavigationRequest {
  id: number
  target?: OpenSettingTarget
}

interface SettingProps {
  navigationRequest?: SettingNavigationRequest
}

function Setting({ navigationRequest }: SettingProps) {
  const { appInfo } = useAppInfoStore()
  const { t } = useTranslation()
  const settingMap = useSettingMap()
  const settingDataGroupsKeys = Object.keys(settingMap) as SettingCategoryKey[]
  const initialCategory =
    navigationRequest?.target?.category ?? (settingDataGroupsKeys[0] as SettingCategoryKey)

  const update = useUpdaterStore((state) => state.update)
  const isInstalling = useUpdaterStore((state) => state.isInstalling)
  const compact = useMedia('(max-width: 719px)')
  const [showDetail, setShowDetail] = useState(!compact || Boolean(navigationRequest?.target))
  const navigationOnly = compact && !showDetail
  const returnFocus = useRef(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [curGroupKey, setCurGroupKey] = useState<SettingCategoryKey>(initialCategory)
  const [activeChildId, setActiveChildId] = useState<string | undefined>(
    navigationRequest?.target?.providerId,
  )
  const [pendingFocusTarget, setPendingFocusTarget] = useState<SettingFocusTarget>()
  const [selectedSearchEntryId, setSelectedSearchEntryId] = useState<string>()
  const [themeSelection, setThemeSelection] = useState<{ mode?: MfTheme['mode'] }>()
  const leaveGuardRef = useRef<SettingLeaveGuard | null>(null)
  const registerLeaveGuard = useCallback((guard: SettingLeaveGuard) => {
    leaveGuardRef.current = guard
    return () => {
      if (leaveGuardRef.current === guard) leaveGuardRef.current = null
    }
  }, [])
  const requestLeave = useCallback(() => leaveGuardRef.current?.() ?? Promise.resolve(true), [])
  const [acceptedNavigation, setAcceptedNavigation] = useState(navigationRequest)
  const categoryHeadingRef = useRef<HTMLHeadingElement>(null)
  const deferredSearchQuery = useDeferredValue(searchQuery)
  const normalizedSearchQuery = deferredSearchQuery.trim()
  const searching = Boolean(normalizedSearchQuery)
  const searchEntries = useMemo(
    () => (searching ? createSettingSearchIndex(settingMap, t) : []),
    [searching, settingMap, t],
  )
  const searchResults = filterSettingSearchEntries(searchEntries, normalizedSearchQuery)

  const curGroup = settingMap[curGroupKey] as Setting.SettingGroup
  const contentGroupKey = curGroupKey === 'themeStore' ? 'display' : curGroupKey
  const contentGroup = settingMap[contentGroupKey] as Setting.SettingGroup
  const contentGroupKeys = Object.keys(contentGroup).filter(
    (key) => key !== 'i18nKey' && key !== 'iconName' && key !== 'desc',
  )

  const handleResetConfiguration = async () => {
    const action = await dialog.confirm({
      title: t('settings.resetAppConf.desc'),
      actions: [
        { id: 'cancel', label: t('common.cancel') },
        { id: 'confirm', label: t('common.confirm'), primary: true, danger: true },
      ],
    })

    if (action !== 'confirm') return

    invoke('reset_app_conf')
      .then(async () => {
        await appSettingStoreSetup()
        useLayoutStore.getState().setStartupPanel('left', 'restore')
        useLayoutStore.getState().setStartupPanel('right', 'restore')
        toast.success(t('settings.resetAppConf.success'))
      })
      .catch((err: any) => {
        toast.error(String(err))
      })
  }

  useEffect(() => {
    void fetchUpdate()
  }, [])

  useEffect(() => {
    const target = navigationRequest?.target
    if (!target) return

    let canceled = false
    void requestLeave().then((allowed) => {
      if (!allowed || canceled) return
      setShowDetail(true)
      setAcceptedNavigation(navigationRequest)
      setSearchQuery('')
      setSelectedSearchEntryId(undefined)
      setThemeSelection(undefined)
      setCurGroupKey(target.category)
      setActiveChildId(target.providerId)
      setPendingFocusTarget({
        categoryKey: target.category,
        groupKey: target.providerId ? 'model' : undefined,
        childId: target.providerId,
      })
    })
    return () => {
      canceled = true
    }
  }, [navigationRequest, requestLeave])

  useEffect(() => {
    if (!pendingFocusTarget || pendingFocusTarget.categoryKey !== curGroupKey) return

    const frame = requestAnimationFrame(() => {
      const settingItem = pendingFocusTarget.settingKey
        ? Array.from(document.querySelectorAll<HTMLElement>('[data-setting-key]')).find(
            (element) => element.dataset.settingKey === pendingFocusTarget.settingKey,
          )
        : undefined
      const settingControl = settingItem?.querySelector<HTMLElement>(
        'input:not([type="hidden"]):not([disabled]), button:not([disabled]), [role="switch"], [role="slider"], [tabindex]:not([tabindex="-1"])',
      )
      const group = pendingFocusTarget.groupKey
        ? document.getElementById(
            getSettingGroupAnchorId(
              pendingFocusTarget.categoryKey,
              pendingFocusTarget.groupKey,
              pendingFocusTarget.childId,
            ),
          )
        : undefined
      const focusTarget = settingControl ?? settingItem ?? group ?? categoryHeadingRef.current
      const scrollTarget = settingItem ?? group ?? categoryHeadingRef.current

      scrollTarget?.scrollIntoView?.({ behavior: 'auto', block: 'center' })
      focusTarget?.focus({ preventScroll: true })
      setPendingFocusTarget(undefined)
    })

    return () => cancelAnimationFrame(frame)
  }, [activeChildId, curGroupKey, pendingFocusTarget])

  const handleEscapeKeyDown = (event: KeyboardEvent) => {
    // Radix handles Escape during capture, before an inline input can cancel its edit.
    if (
      event.target instanceof HTMLElement &&
      event.target.closest('[data-mf-settings-escape-cancel]')
    ) {
      event.preventDefault()
    }
  }

  useEffect(() => {
    if (!compact) setShowDetail(true)
    if (!navigationOnly || !returnFocus.current) return
    returnFocus.current = false
    const id = selectedSearchEntryId
      ? getNavigationItemId('setting-search-result', selectedSearchEntryId)
      : `setting-category-${curGroupKey}`
    const target = document.getElementById(id) ?? document.getElementById('setting-search')
    target?.focus({ preventScroll: true })
  }, [compact, curGroupKey, navigationOnly, selectedSearchEntryId])

  const handleBack = async () => {
    if (!(await requestLeave())) return
    returnFocus.current = true
    setPendingFocusTarget(undefined)
    setShowDetail(false)
  }

  const handleCategorySelect = async (groupKey: SettingCategoryKey) => {
    if (groupKey === curGroupKey && curGroupKey === 'ai' && showDetail) return
    if (groupKey !== curGroupKey && leaveGuardRef.current && !(await requestLeave())) return
    setShowDetail(true)
    if (compact) setPendingFocusTarget({ categoryKey: groupKey })
    setCurGroupKey(groupKey)
    setThemeSelection(undefined)
    setActiveChildId(undefined)
    setSelectedSearchEntryId(undefined)
  }

  const handleSearchResultSelect = async (entry: SettingSearchEntry) => {
    const mayChangeForm = entry.categoryKey !== curGroupKey || curGroupKey === 'ai'
    if (mayChangeForm && leaveGuardRef.current && !(await requestLeave())) return
    setShowDetail(true)
    setCurGroupKey(entry.categoryKey)
    setThemeSelection(undefined)
    setActiveChildId(entry.childId)
    setSelectedSearchEntryId(entry.id)
    setPendingFocusTarget({
      categoryKey: entry.categoryKey,
      groupKey: entry.groupKey,
      childId: entry.childId,
      settingKey: entry.settingKey,
    })
  }

  const closeThemeLibrary = () => {
    setCurGroupKey('display')
    setPendingFocusTarget({
      categoryKey: 'display',
      groupKey: 'Theme',
      settingKey: themeSelection?.mode ? `${themeSelection.mode}_theme` : 'theme_library',
    })
    setThemeSelection(undefined)
  }

  const renderCurrentSettingData = () => {
    if (curGroupKey === 'snippets')
      return (
        <SnippetSetting
          initialKind={acceptedNavigation?.target?.snippetKind}
          navigationId={acceptedNavigation?.id}
          registerLeaveGuard={registerLeaveGuard}
        />
      )
    if (curGroupKey === 'history') return <HistorySetting />
    if (curGroupKey === 'keyboard') return <KeyboardTable />
    if (curGroupKey === 'image') return <ImageSetting />
    if (curGroupKey === 'export') return <ExportSetting />
    if (curGroupKey === 'support') return <Support />
    if (curGroupKey === 'copilot') return <CopilotSetting />

    return (
      <>
        <div hidden={curGroupKey === 'themeStore'}>
          {contentGroupKeys.map((key) => {
            const group = contentGroup[key]
            if (key === 'Theme' && contentGroupKey === 'display') {
              return (
                <ThemeSetting
                  key={key}
                  onBrowse={(mode) => {
                    setCurGroupKey('themeStore')
                    setThemeSelection({ mode })
                    setPendingFocusTarget({ categoryKey: 'themeStore', groupKey: 'ThemeLibrary' })
                  }}
                />
              )
            }
            if (isSettingGroup(group)) {
              const providerTabs = contentGroupKey === 'ai' && key === 'model'
              return (
                <SettingGroup
                  activeChildId={curGroupKey === 'ai' ? activeChildId : undefined}
                  beforeTabChange={providerTabs ? requestLeave : undefined}
                  renderChild={
                    providerTabs
                      ? (index) => (
                          <AIProviderSettings
                            group={settingMap.ai.model.children[index]}
                            registerLeaveGuard={registerLeaveGuard}
                          />
                        )
                      : undefined
                  }
                  categoryKey={contentGroupKey}
                  group={group}
                  groupKey={key}
                  key={`${key}:${curGroupKey === 'ai' ? (activeChildId ?? '') : ''}`}
                />
              )
            }
          })}
          {contentGroupKey === 'display' && <ThemeCustomization />}
        </div>
        {curGroupKey === 'themeStore' && (
          <ThemeStore
            mode={themeSelection?.mode}
            onBack={themeSelection ? closeThemeLibrary : undefined}
            onSelected={themeSelection ? closeThemeLibrary : undefined}
          />
        )}
      </>
    )
  }

  const renderAction = () => {
    if (curGroupKey === 'general') {
      return (
        <Button
          className='h-auto min-h-7 max-w-full whitespace-normal'
          size='sm'
          variant='destructive'
          onClick={handleResetConfiguration}
        >
          <i aria-hidden className='ri-restart-line' />
          {t('settings.resetAppConf.label')}
        </Button>
      )
    }
  }

  return (
    <SettingDialog beforeClose={requestLeave} onEscapeKeyDown={handleEscapeKeyDown}>
      <div className='box-border flex h-full w-full min-w-0 overflow-hidden bg-background text-foreground'>
        <aside
          hidden={compact && showDetail}
          className={classNames(
            'box-border min-w-0 shrink-0 flex-col bg-muted/50',
            compact ? 'w-full' : 'w-[13.5rem] border-r border-border',
            (!compact || !showDetail) && 'flex',
          )}
        >
          <div className='shrink-0 px-3 pt-4 pb-2'>
            <h2 className='m-0 px-2 pr-8 text-ui-body font-semibold'>{t('settings.label')}</h2>
            <label className='sr-only' htmlFor='setting-search'>
              {t('settings.search_placeholder')}
            </label>
            <div className='relative mt-2'>
              <Search
                aria-hidden
                className='pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground'
              />
              <Input
                autoComplete='off'
                className='h-7 rounded-sm bg-background pl-8 text-ui-control leading-[var(--mf-ui-line-height-control)] shadow-none'
                id='setting-search'
                name='settings-search'
                placeholder={t('settings.search_placeholder')}
                spellCheck={false}
                type='search'
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
              />
            </div>
          </div>
          <nav
            aria-label={t('settings.label')}
            className='min-h-0 flex-1 overflow-y-auto px-3 py-1'
          >
            {normalizedSearchQuery ? (
              <div
                aria-live='polite'
                className='px-2 pt-1 pb-1.5 text-ui-control font-medium text-muted-foreground'
              >
                {t('settings.search_results', { count: searchResults.length })}
              </div>
            ) : null}
            {normalizedSearchQuery ? (
              <ul className='m-0 list-none p-0'>
                {searchResults.map((entry) => {
                  const navigationItemId = getNavigationItemId('setting-search-result', entry.id)
                  const path = [t('settings.label'), ...entry.path]

                  return (
                    <li key={entry.id}>
                      <Button
                        aria-current={selectedSearchEntryId === entry.id ? 'location' : undefined}
                        className={classNames(
                          'my-px h-auto min-h-10 w-full flex-col items-start gap-0 rounded-sm px-2 py-1.5 text-left font-normal text-foreground shadow-none',
                          selectedSearchEntryId === entry.id
                            ? 'bg-control-selected text-content-primary hover:bg-control-selected'
                            : 'bg-transparent hover:bg-control-ghost-hover hover:text-content-primary',
                        )}
                        id={navigationItemId}
                        variant='ghost'
                        onClick={() => handleSearchResultSelect(entry)}
                      >
                        <span className='block w-full truncate text-ui-control font-medium'>
                          {entry.title}
                        </span>
                        {entry.description ? (
                          <span className='mt-0.5 block w-full truncate text-ui-caption text-muted-foreground'>
                            {entry.description}
                          </span>
                        ) : null}
                        <span className='mt-0.5 block w-full truncate text-ui-caption text-muted-foreground'>
                          {path.join(' › ')}
                        </span>
                      </Button>
                    </li>
                  )
                })}
                {searchResults.length === 0 ? (
                  <li
                    className='px-2 py-6 text-center text-ui-control text-muted-foreground'
                    role='status'
                  >
                    {t('settings.search_empty')}
                  </li>
                ) : null}
              </ul>
            ) : (
              <SettingNavigation
                activeCategory={curGroupKey}
                settingMap={settingMap}
                onSelect={handleCategorySelect}
              />
            )}
          </nav>
          <footer className='shrink-0 border-t border-border/80 px-3 py-2'>
            <div className='flex min-w-0 items-center gap-2'>
              <Logo aria-hidden='true' className='size-6 shrink-0' focusable='false' />
              <div aria-live='polite' className='min-w-0 flex-1'>
                <div className='flex min-w-0 items-baseline gap-1.5'>
                  <span className='truncate text-ui-control font-medium text-foreground'>
                    {appInfo.name || t('app_name')}
                  </span>
                  {appInfo.version ? (
                    <span className='shrink-0 text-ui-caption tabular-nums text-muted-foreground'>
                      v{appInfo.version}
                    </span>
                  ) : null}
                </div>
                {update ? (
                  <p className='m-0 mt-0.5 truncate text-ui-caption text-muted-foreground'>
                    {t('about.newVersion')} · v{update.version}
                  </p>
                ) : null}
              </div>
              {update ? (
                <Button
                  className='shrink-0 px-2 text-primary shadow-none hover:text-primary'
                  aria-busy={isInstalling}
                  disabled={isInstalling}
                  size='sm'
                  variant='ghost'
                  onClick={() => {
                    void installUpdate(update)
                  }}
                >
                  {t('about.install')}
                </Button>
              ) : null}
            </div>
          </footer>
        </aside>
        {!navigationOnly && (
          <main className='@container/settings box-border flex min-h-0 min-w-0 flex-1 flex-col bg-background'>
            {compact && (
              <div className='shrink-0 border-b border-border px-2 py-1.5 pr-10'>
                <Button size='sm' variant='ghost' onClick={handleBack}>
                  <ArrowLeft aria-hidden className='size-4' />
                  {t('settings.back_to_settings')}
                </Button>
              </div>
            )}
            <div
              className={classNames(
                'min-h-0 flex-1',
                compact ? 'overflow-y-auto overscroll-contain' : 'flex flex-col',
              )}
            >
              <div className='box-border mx-auto w-full max-w-[58rem] shrink-0 px-3 pt-4 @min-[32rem]/settings:px-6 @min-[32rem]/settings:pt-5'>
                <header
                  className={classNames(
                    'mb-4 flex flex-col items-start justify-between gap-3 @min-[34rem]/settings:flex-row',
                    !compact && 'pr-8',
                  )}
                >
                  <div className='min-w-0'>
                    <h1
                      className='m-0 text-lg font-semibold text-foreground first-letter:uppercase focus-visible:outline-none focus-visible:underline focus-visible:underline-offset-2'
                      ref={categoryHeadingRef}
                      tabIndex={-1}
                    >
                      {t(curGroup.i18nKey)}
                    </h1>
                    <p className='mt-1 mb-0 text-ui-control text-muted-foreground'>
                      {t(curGroup.desc?.i18nKey)}
                    </p>
                  </div>
                  {renderAction()}
                </header>
              </div>
              <div className={compact ? undefined : 'min-h-0 flex-1 overflow-y-auto overscroll-contain'}>
                <div className='box-border mx-auto w-full max-w-[58rem] px-3 pb-8 @min-[32rem]/settings:px-6'>
                  {renderCurrentSettingData()}
                </div>
              </div>
            </div>
          </main>
        )}
      </div>
    </SettingDialog>
  )
}

export default memo(Setting)
