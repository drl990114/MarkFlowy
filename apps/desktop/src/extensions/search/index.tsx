import type { RightBarItem } from '@/components/SideBar'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { RadioGroup } from '@/components/ui/radio-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { RIGHTBARITEMKEYS } from '@/constants'
import { resolveFileExcludePatterns } from '@/helper/file-exclude'
import { getFileObject, getFileObjectByPath, setFileObjectByPath } from '@/helper/files'
import { createFile, getFolderPathFromPath } from '@/helper/filesys'
import { logger } from '@/helper/logger'
import { searchFiles } from '@/services/file-search'
import { cn } from '@/lib/cn'
import { useEditorStore } from '@/stores'
import {
  closeEditorSearch,
  requestSearchNavigation,
} from '@/components/EditorArea/editorSearchStore'
import useAppSettingStore from '@/stores/useAppSettingStore'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { LucideIcon } from 'lucide-react'
import {
  CaseSensitiveIcon,
  ChevronRightIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  CircleAlertIcon,
  FileSearchIcon,
  FileTextIcon,
  FolderOpenIcon,
  LoaderCircleIcon,
  SearchIcon,
  XIcon,
} from 'lucide-react'
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from '@/i18n'
import {
  SearchContainer,
  SearchInput,
  SearchList,
  SearchMeta,
  SearchStateBox,
} from './styles'
import type { SearchInfo, SearchMode } from './useSearchStore'
import { getSearchStore } from './useSearchStore'

const SEARCH_ROW_HEIGHT = 26

const escapeRegExp = (string: string) => {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

type MatchPosition = {
  end: number
  start: number
}

type NormalizedSearchMatch = SearchInfo['matches'][number] & {
  matchCount: number
  positions: MatchPosition[]
}

type NormalizedSearchInfo = Omit<SearchInfo, 'matches'> & {
  matchCount: number
  matches: NormalizedSearchMatch[]
}

type SearchNavigationKey = 'ArrowDown' | 'ArrowUp' | 'End' | 'Home'

export function getNextSearchRowIndex(
  currentIndex: number,
  rowCount: number,
  key: SearchNavigationKey,
): number | null {
  if (rowCount <= 0) return null
  if (key === 'Home') return 0
  if (key === 'End') return rowCount - 1
  if (key === 'ArrowDown') return Math.min(currentIndex + 1, rowCount - 1)
  return Math.max(currentIndex - 1, 0)
}

interface SearchActionButtonProps {
  icon: LucideIcon
  label: string
  onClick: () => void
  pressed?: boolean
  spinning?: boolean
}

export function SearchActionButton(props: SearchActionButtonProps) {
  const { icon: Icon, label, onClick, pressed, spinning = false } = props

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          aria-label={label}
          aria-busy={spinning || undefined}
          aria-pressed={pressed === undefined ? undefined : pressed}
          className='search-input__action'
          onClick={onClick}
          size='icon-chrome'
          variant='chrome'
        >
          <Icon
            aria-hidden='true'
            className={spinning ? 'search-icon--spin' : undefined}
            size={14}
            strokeWidth={1.75}
          />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

const createSearchRegex = (keyword: string, caseSensitive: boolean) => {
  if (!keyword) return undefined
  return new RegExp(escapeRegExp(keyword), caseSensitive ? 'gu' : 'giu')
}

const getMatchPositions = (
  content: string,
  keyword: string,
  caseSensitive: boolean,
): MatchPosition[] => {
  const regex = createSearchRegex(keyword, caseSensitive)
  if (!regex) return []

  const positions: MatchPosition[] = []
  let match: RegExpExecArray | null

  while ((match = regex.exec(content)) !== null) {
    positions.push({ start: match.index, end: regex.lastIndex })
  }

  return positions
}

const normalizeSearchResults = (
  resultList: SearchInfo[],
  keyword: string,
  caseSensitive: boolean,
): NormalizedSearchInfo[] => {
  if (!keyword) {
    return resultList.map((searchInfo) => ({
      ...searchInfo,
      matchCount: 0,
      matches: searchInfo.matches.map((match) => ({
        ...match,
        matchCount: 0,
        positions: [],
      })),
    }))
  }

  return resultList.map((searchInfo) => {
    let fileMatchCount = 0
    const matches = searchInfo.matches.map((match) => {
      const positions = getMatchPositions(match.content, keyword, caseSensitive)
      fileMatchCount += positions.length

      return {
        ...match,
        matchCount: positions.length,
        positions,
      }
    })

    return {
      ...searchInfo,
      matchCount: fileMatchCount,
      matches,
    }
  })
}

function openSearchFile(searchInfo: SearchInfo, mode: 'preview' | 'permanent') {
  const { path, name, ext } = searchInfo
  const editor = useEditorStore.getState()
  const knownFile = getFileObjectByPath(path) ?? editor.getFileNodeByPath(path)
  if (searchInfo.is_folder || knownFile?.kind === 'dir') return
  // Results can belong to a directory the lazy explorer has not loaded yet.
  const file = knownFile
    ? (getFileObject(knownFile.id) ?? createFile(knownFile))
    : createFile({ path, name, ext })
  if (!getFileObjectByPath(path)) setFileObjectByPath(path, file)
  const group = editor.getActiveGroup()
  return group && editor.openFileInGroup(group.id, file.id, { mode }) ? file : undefined
}

interface SearchMatchSnippetProps {
  content: string
  isActive: boolean
  matchIndexInLine: number
  positions: MatchPosition[]
}

const SearchMatchSnippet = memo(
  ({ content, isActive, matchIndexInLine, positions }: SearchMatchSnippetProps) => {
    const prefixWindow = 10 // 前置字符减少，确保在窄屏下 active 项靠左显示
    const suffixWindow = 50 // 后置字符可以多一些

    const currentMatch = positions[matchIndexInLine]

    if (!currentMatch) return <span className='snippet-text block truncate'>{content}</span>

    const start = Math.max(0, currentMatch.start - prefixWindow)
    const end = Math.min(content.length, currentMatch.end + suffixWindow)

    const renderSnippet = () => {
      const result: React.ReactNode[] = []
      let lastIndex = start

      positions.forEach((position) => {
        if (position.start < start || position.end > end) {
          return
        }

        result.push(content.slice(lastIndex, position.start))

        const isCurrentMatch = position.start === currentMatch.start
        result.push(
          <mark
            key={`${position.start}-${position.end}`}
            className={cn(
              'rounded-[2px] px-px text-content-primary',
              isCurrentMatch ? 'active bg-primary/20 font-medium' : 'bg-primary/10',
              isCurrentMatch && isActive && 'bg-primary text-primary-foreground',
            )}
          >
            {content.slice(position.start, position.end)}
          </mark>,
        )
        lastIndex = position.end
      })

      result.push(content.slice(lastIndex, end))
      return result
    }

    return (
      <span className='snippet-text block truncate'>
        {start > 0 && '...'}
        {renderSnippet()}
        {end < content.length && '...'}
      </span>
    )
  },
)

const SearchView = memo(() => {
  const workspace = useEditorStore((state) => state.folderData?.[0]?.path ?? '')
  return <WorkspaceSearchView key={workspace} workspace={workspace} />
})

const WorkspaceSearchView = memo(({ workspace }: { workspace: string }) => {
  const useSearchStore = getSearchStore(workspace)
  const resultList = useSearchStore((state) => state.resultList)
  const searchMode = useSearchStore((state) => state.searchMode)
  const addSearchResult = useSearchStore((state) => state.addSearchResult)
  const searchKeyword = useSearchStore((state) => state.searchKeyword)
  const caseSensitive = useSearchStore((state) => state.caseSensitive)
  const activeIndex = useSearchStore((state) => state.activeIndex)
  const activeMatch = useSearchStore((state) => state.activeMatch)
  const resultQuery = useSearchStore((state) => state.resultQuery)
  const resultCaseSensitive = useSearchStore((state) => state.resultCaseSensitive)
  const setSearchState = useSearchStore((state) => state.setSearchState)
  const folderData = useEditorStore((state) => state.folderData)
  const activeId = useEditorStore((state) => state.activeId)
  const fileExcludePatterns = useAppSettingStore((state) =>
    resolveFileExcludePatterns(state.settingData),
  )
  const expandIdMap = useSearchStore((state) => state.expandedPaths)
  const setExpandIdMap = useCallback(
    (
      value:
        | Record<string, boolean>
        | ((previous: Record<string, boolean>) => Record<string, boolean>),
    ) => {
      const store = useSearchStore.getState()
      store.setSearchState({
        expandedPaths: typeof value === 'function' ? value(store.expandedPaths) : value,
      })
    },
    [useSearchStore],
  )
  const [isSearching, setIsSearching] = useState(false)
  const hasSearched = useSearchStore((state) => state.hasSearched)
  const setHasSearched = useCallback(
    (value: boolean) => setSearchState({ hasSearched: value }),
    [setSearchState],
  )
  const [searchError, setSearchError] = useState('')
  const [focusedRowIndex, setFocusedRowIndex] = useState(0)
  const { t } = useTranslation()
  const modeId = useId()
  const parentRef = useRef<HTMLDivElement>(null)
  const focusRequestFrameRef = useRef<number | null>(null)
  const searchRequestIdRef = useRef(0)
  const searchAbortRef = useRef<AbortController | undefined>(undefined)

  const normalizedResultList = useMemo(
    () => normalizeSearchResults(resultList, resultQuery, resultCaseSensitive),
    [resultCaseSensitive, resultList, resultQuery],
  )

  const flattenedData = useMemo(() => {
    const data: (
      | { type: 'header' | 'file'; searchInfo: NormalizedSearchInfo; id: string }
      | {
          type: 'match'
          searchInfo: NormalizedSearchInfo
          match: NormalizedSearchMatch
          matchIndexInLine: number
          globalIndex: number
          id: string
        }
    )[] = []

    normalizedResultList.forEach((searchInfo) => {
      data.push({
        type: searchMode === 'filename' ? 'file' : 'header',
        searchInfo,
        id: `header-${searchInfo.id}`,
      })

      if (searchMode === 'content' && expandIdMap[searchInfo.path]) {
        let fileIndexRef = 0
        searchInfo.matches.forEach((match) => {
          for (let i = 0; i < match.matchCount; i++) {
            const currentIndex = fileIndexRef + i
            data.push({
              type: 'match',
              searchInfo,
              match,
              matchIndexInLine: i,
              globalIndex: currentIndex,
              id: `match-${match.id}-${i}`,
            })
          }
          fileIndexRef += match.matchCount
        })
      }
    })

    return data
  }, [normalizedResultList, expandIdMap, searchMode])

  const rowVirtualizer = useVirtualizer({
    count: flattenedData.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => SEARCH_ROW_HEIGHT,
    overscan: 10,
  })

  useEffect(() => {
    if (flattenedData.length === 0) {
      setFocusedRowIndex(0)
      return
    }

    setFocusedRowIndex((currentIndex) => Math.min(currentIndex, flattenedData.length - 1))
  }, [flattenedData.length])

  useEffect(() => {
    return () => {
      if (focusRequestFrameRef.current !== null) {
        window.cancelAnimationFrame(focusRequestFrameRef.current)
      }
    }
  }, [])

  const focusSearchRow = useCallback(
    (rowIndex: number) => {
      setFocusedRowIndex(rowIndex)
      rowVirtualizer.scrollToIndex(rowIndex, { align: 'auto' })

      if (focusRequestFrameRef.current !== null) {
        window.cancelAnimationFrame(focusRequestFrameRef.current)
      }

      const focusMountedRow = (remainingAttempts: number) => {
        const target = parentRef.current?.querySelector<HTMLButtonElement>(
          `[data-search-row-index="${rowIndex}"]`,
        )
        if (target) {
          target.focus({ preventScroll: true })
          focusRequestFrameRef.current = null
          return
        }

        if (remainingAttempts > 0) {
          focusRequestFrameRef.current = window.requestAnimationFrame(() => {
            focusMountedRow(remainingAttempts - 1)
          })
        } else {
          focusRequestFrameRef.current = null
        }
      }

      focusRequestFrameRef.current = window.requestAnimationFrame(() => focusMountedRow(1))
    },
    [rowVirtualizer],
  )

  const handleSearchRowKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>, rowIndex: number) => {
      if (
        event.key !== 'ArrowDown' &&
        event.key !== 'ArrowUp' &&
        event.key !== 'Home' &&
        event.key !== 'End'
      ) {
        return
      }

      const nextIndex = getNextSearchRowIndex(rowIndex, flattenedData.length, event.key)
      if (nextIndex === null) return

      event.preventDefault()
      focusSearchRow(nextIndex)
    },
    [flattenedData.length, focusSearchRow],
  )

  const isAllExpand = useMemo(
    () => resultList.length > 0 && resultList.every((item) => expandIdMap[item.path]),
    [expandIdMap, resultList],
  )
  const trimmedKeyword = searchKeyword.trim()
  const resultFileCount = resultList.length
  const resultMatchCount = useMemo(
    () => normalizedResultList.reduce((total, searchInfo) => total + searchInfo.matchCount, 0),
    [normalizedResultList],
  )

  const toggleAllExpand = useCallback(() => {
    const nextValue = !isAllExpand
    setExpandIdMap(
      resultList.reduce(
        (acc, cur) => {
          acc[cur.path] = nextValue
          return acc
        },
        {} as Record<string, boolean>,
      ),
    )
  }, [isAllExpand, resultList, setExpandIdMap])

  const stopActiveFind = useCallback(() => closeEditorSearch('global'), [])

  const handleSearch = useCallback(
    async (restore = false) => {
      if (!workspace) return
      const queryText = searchKeyword.trim()

      if (!queryText) {
        searchRequestIdRef.current += 1
        searchAbortRef.current?.abort()
        setHasSearched(false)
        setIsSearching(false)
        setSearchError('')
        setSearchState({ resultList: [] })
        return
      }

      const requestId = searchRequestIdRef.current + 1
      searchRequestIdRef.current = requestId
      searchAbortRef.current?.abort()
      const controller = new AbortController()
      searchAbortRef.current = controller
      setHasSearched(true)
      setIsSearching(true)
      setSearchError('')

      try {
        const res = await searchFiles<{ data: SearchInfo[] }>({
          query: {
            dir: workspace,
            name_text: searchMode === 'filename'
              ? `${caseSensitive ? '(?-i:' : '(?i:'}${escapeRegExp(queryText)})`
              : '.md',
            contents_text: searchMode === 'content' ? escapeRegExp(queryText) : '',
          },
          options: {
            content_case_sensitive: caseSensitive,
            file_exclude_patterns: fileExcludePatterns,
          },
        }, 'global', controller.signal)

        if (searchRequestIdRef.current !== requestId) return

        const files = res.data.filter((file) => !file.is_folder)
        const previousMatch = restore && searchMode === 'content'
          ? useSearchStore.getState().activeMatch
          : undefined
        const previousFile = previousMatch && files.find((item) => item.path === previousMatch.path)
        const restoredFile = previousFile
          ? normalizeSearchResults([previousFile], queryText, caseSensitive)[0]
          : undefined
        const restoredIndex = restoredFile
          ? restoredFile.matches
              .flatMap((match) =>
                match.positions.map((position) => ({ line: match.line, start: position.start })),
              )
              .findIndex(
                (match) =>
                  match.line === previousMatch?.line && match.start === previousMatch.startColumn,
              )
          : -1
        setSearchState({
          resultList: files,
          resultQuery: queryText,
          resultCaseSensitive: caseSensitive,
          activeIndex: Math.max(0, restoredIndex),
          activeMatch: restoredIndex >= 0 ? previousMatch : undefined,
        })

        const newExpandIdMap: Record<string, boolean> = {}

        files.forEach((searchInfo) => {
          newExpandIdMap[searchInfo.path] = restore
            ? (useSearchStore.getState().expandedPaths[searchInfo.path] ?? true)
            : true
        })

        setExpandIdMap(newExpandIdMap)
      } catch (error) {
        if (searchRequestIdRef.current !== requestId) return
        logger.error('search failed', error)
        setSearchError(error instanceof Error ? error.message : String(error))
        addSearchResult([])
        setExpandIdMap({})
      } finally {
        if (searchAbortRef.current === controller) searchAbortRef.current = undefined
        if (searchRequestIdRef.current === requestId) {
          setIsSearching(false)
        }
      }
    },
    [
      workspace,
      useSearchStore,
      setHasSearched,
      setExpandIdMap,
      searchKeyword,
      searchMode,
      caseSensitive,
      fileExcludePatterns,
      setSearchState,
      addSearchResult,
    ],
  )

  useEffect(() => {
    const store = useSearchStore.getState()
    if (store.hasSearched && store.searchKeyword.trim()) void handleSearch(true)
    return () => {
      searchRequestIdRef.current += 1
      searchAbortRef.current?.abort()
    }
    // A workspace mounts once; editing a query must still wait for Enter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useSearchStore])

  const toggleCaseSensitive = useCallback(() => {
    searchRequestIdRef.current += 1
    searchAbortRef.current?.abort()
    setHasSearched(false)
    setIsSearching(false)
    setSearchError('')
    setExpandIdMap({})
    setSearchState({
      caseSensitive: !caseSensitive,
      resultList: [],
      activeIndex: 0,
      activeMatch: undefined,
    })

    stopActiveFind()
  }, [caseSensitive, setSearchState, stopActiveFind, setExpandIdMap, setHasSearched])

  const handleModeChange = useCallback((mode: SearchMode) => {
    if (mode === searchMode) return
    searchRequestIdRef.current += 1
    searchAbortRef.current?.abort()
    setIsSearching(false)
    setSearchError('')
    setFocusedRowIndex(0)
    setSearchState({
      searchMode: mode,
      hasSearched: false,
      resultList: [],
      resultQuery: '',
      activeIndex: 0,
      activeMatch: undefined,
      expandedPaths: {},
    })
    stopActiveFind()
  }, [searchMode, setSearchState, stopActiveFind])

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return
      if (event.key === 'Enter') {
        void handleSearch()
      } else if (
        event.key === 'ArrowDown' &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        !isSearching &&
        !searchError &&
        flattenedData.length > 0
      ) {
        event.preventDefault()
        // Start on a hit, or on the file itself when its matches are collapsed.
        focusSearchRow(flattenedData[1]?.type === 'match' ? 1 : 0)
      }
    },
    [flattenedData, focusSearchRow, handleSearch, isSearching, searchError],
  )

  const handleFileInfoClick = useCallback(
    (
      searchInfo: NormalizedSearchInfo,
      index: number,
      match: NormalizedSearchMatch,
      matchIndexInLine: number,
      mode: 'preview' | 'permanent' = 'preview',
    ) => {
      const { path } = searchInfo
      const position = match.positions[matchIndexInLine]
      if (!position || searchInfo.is_folder) {
        setSearchError(t('find_replace.navigation_stale'))
        return
      }
      const curFile = openSearchFile(searchInfo, mode)
      if (!curFile) return
      requestSearchNavigation({
        fileId: curFile.id,
        path,
        line: match.line,
        startColumn: position.start,
        endColumn: position.end,
        lineText: match.content.replace(/\r$/, ''),
        query: resultQuery,
        caseSensitive: resultCaseSensitive,
      })
      setSearchState({
        activeIndex: index,
        activeMatch: { path, line: match.line, startColumn: position.start },
      })
    },
    [resultCaseSensitive, resultQuery, setSearchState, t],
  )

  const toggleSearchInfoExpand = useCallback(
    (id: string) => setExpandIdMap((prev) => ({ ...prev, [id]: !prev[id] })),
    [setExpandIdMap],
  )

  const handleFilenameClick = useCallback((searchInfo: SearchInfo, mode: 'preview' | 'permanent' = 'preview') => {
    if (!openSearchFile(searchInfo, mode)) return
    stopActiveFind()
    setSearchState({ activeMatch: undefined })
  }, [setSearchState, stopActiveFind])

  const handleSearchTextChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const nextKeyword = e.target.value

      searchRequestIdRef.current += 1
      searchAbortRef.current?.abort()
      setHasSearched(false)
      setIsSearching(false)
      setSearchError('')
      setExpandIdMap({})
      setSearchState({
        searchKeyword: nextKeyword,
        resultList: [],
        activeIndex: 0,
        activeMatch: undefined,
      })

      stopActiveFind()
    },
    [setSearchState, stopActiveFind, setExpandIdMap, setHasSearched],
  )

  const handleClearSearch = useCallback(() => {
    searchRequestIdRef.current += 1
    searchAbortRef.current?.abort()
    setHasSearched(false)
    setIsSearching(false)
    setSearchError('')
    setExpandIdMap({})
    setSearchState({ searchKeyword: '', resultList: [], activeIndex: 0, activeMatch: undefined })
    stopActiveFind()
  }, [setSearchState, stopActiveFind, setExpandIdMap, setHasSearched])

  const renderSearchState = useCallback(() => {
    if (isSearching && resultList.length === 0) {
      return (
        <SearchStateBox aria-live='polite' role='status'>
          <div className='search-state__icon'>
            <LoaderCircleIcon
              aria-hidden='true'
              className='search-icon--spin'
              size={18}
              strokeWidth={1.5}
            />
          </div>
          <div className='search-state__title'>{t('search.searching')}</div>
          <div className='search-state__desc'>
            {t(searchMode === 'filename' ? 'search.filenameSearchingDesc' : 'search.searchingDesc')}
          </div>
        </SearchStateBox>
      )
    }

    if (searchError) {
      return (
        <SearchStateBox aria-live='assertive' role='alert'>
          <div className='search-state__icon'>
            <CircleAlertIcon aria-hidden='true' size={18} strokeWidth={1.5} />
          </div>
          <div className='search-state__title'>{t('search.search_failed')}</div>
          <div className='search-state__desc'>{searchError}</div>
          <Button onClick={() => void handleSearch()} size='sm' variant='outline'>
            {t('common.retry')}
          </Button>
        </SearchStateBox>
      )
    }

    if (!folderData?.[0]) {
      return (
        <Empty role='status'>
          <EmptyHeader>
            <EmptyMedia>
              <FolderOpenIcon aria-hidden='true' size={18} strokeWidth={1.5} />
            </EmptyMedia>
            <EmptyTitle>{t('workspace.none')}</EmptyTitle>
            <EmptyDescription>{t('search.readyDesc')}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    }

    if (!trimmedKeyword || !hasSearched) {
      return (
        <Empty role='status'>
          <EmptyHeader>
            <EmptyMedia>
              <SearchIcon aria-hidden='true' size={18} strokeWidth={1.5} />
            </EmptyMedia>
            <EmptyTitle>{t('search.ready')}</EmptyTitle>
            <EmptyDescription>
              {t(searchMode === 'filename' ? 'search.filenameReadyDesc' : 'search.readyDesc')}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    }

    if (hasSearched && resultList.length === 0) {
      return (
        <Empty role='status'>
          <EmptyHeader>
            <EmptyMedia>
              <FileSearchIcon aria-hidden='true' size={18} strokeWidth={1.5} />
            </EmptyMedia>
            <EmptyTitle>{t('search.search_empty')}</EmptyTitle>
            <EmptyDescription>
              {t(searchMode === 'filename' ? 'search.filenameEmptyDesc' : 'search.emptyDesc')}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    }

    return null
  }, [
    folderData,
    handleSearch,
    hasSearched,
    isSearching,
    resultList.length,
    searchError,
    searchMode,
    t,
    trimmedKeyword,
  ])
  const virtualItems = rowVirtualizer.getVirtualItems()
  const tabbableRowIndex = virtualItems.some((item) => item.index === focusedRowIndex)
    ? focusedRowIndex
    : (virtualItems[0]?.index ?? 0)

  return (
    <SearchContainer>
      <RadioGroup.Root
        aria-label={t('search.mode')}
        className='flex shrink-0 gap-3 border-b border-border px-2 py-1.5'
        orientation='horizontal'
        value={searchMode}
        onValueChange={(mode) => {
          if (mode === 'content' || mode === 'filename') handleModeChange(mode)
        }}
      >
        {(['content', 'filename'] as const).map((mode) => (
          <div className='flex items-center gap-1.5' key={mode}>
            <RadioGroup.Item id={`${modeId}-${mode}`} value={mode} />
            <label className='text-ui-caption text-content-primary' htmlFor={`${modeId}-${mode}`}>
              {t(mode === 'content' ? 'search.modeContent' : 'search.modeFilename')}
            </label>
          </div>
        ))}
      </RadioGroup.Root>
      <SearchInput>
        <Input
          aria-label={t(searchMode === 'filename' ? 'search.filename' : 'search.text')}
          className='search-input h-6'
          inputSize='sm'
          onKeyDown={handleKeyDown}
          value={searchKeyword}
          placeholder={t(searchMode === 'filename' ? 'search.filename' : 'search.text')}
          onChange={handleSearchTextChange}
        />
        {searchKeyword ? (
          <SearchActionButton icon={XIcon} label={t('common.close')} onClick={handleClearSearch} />
        ) : null}
        <SearchActionButton
          icon={CaseSensitiveIcon}
          label={t('search.caseSensitive')}
          onClick={toggleCaseSensitive}
          pressed={caseSensitive}
        />
        {searchMode === 'content' ? (
          <SearchActionButton
            icon={isAllExpand ? ChevronsDownUpIcon : ChevronsUpDownIcon}
            label={t('search.toggleExpandAll')}
            onClick={toggleAllExpand}
            pressed={isAllExpand}
          />
        ) : null}
        <SearchActionButton
          icon={isSearching ? LoaderCircleIcon : SearchIcon}
          label={t('search.text')}
          onClick={() => void handleSearch()}
          spinning={isSearching}
        />
        {isSearching ? <div className='search-input__progress' /> : null}
      </SearchInput>
      {hasSearched && !searchError ? (
        <SearchMeta>
          <div className='search-meta__content'>
            {isSearching
              ? t('search.searchingWithKeyword', { keyword: trimmedKeyword })
              : t(searchMode === 'filename' ? 'search.filenameSummary' : 'search.resultSummary', {
                  files: resultFileCount,
                  matches: resultMatchCount,
                  keyword: trimmedKeyword,
                })}
          </div>
        </SearchMeta>
      ) : null}
      <SearchList ref={parentRef}>
        {renderSearchState() ?? (
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {virtualItems.map((virtualItem) => {
              const item = flattenedData[virtualItem.index]

              if (item.type !== 'match') {
                const filenameResult = item.type === 'file'
                const isExpand = expandIdMap[item.searchInfo.path]
                const directory = getFolderPathFromPath(item.searchInfo.relative_path)

                return (
                  <Button
                    aria-expanded={filenameResult ? undefined : Boolean(isExpand)}
                    aria-current={filenameResult && Boolean(activeId) && getFileObjectByPath(item.searchInfo.path)?.id === activeId ? 'true' : undefined}
                    className='search-info__path absolute top-0 left-0 w-full justify-start gap-1.5 overflow-hidden rounded-none px-2 py-0 text-left text-content-primary transition-none'
                    data-search-row-index={virtualItem.index}
                    data-slot={filenameResult ? 'search-filename' : 'search-file'}
                    key={virtualItem.key}
                    onClick={() => filenameResult
                      ? handleFilenameClick(item.searchInfo)
                      : toggleSearchInfoExpand(item.searchInfo.path)}
                    onDoubleClick={filenameResult ? () => handleFilenameClick(item.searchInfo, 'permanent') : undefined}
                    onFocus={() => setFocusedRowIndex(virtualItem.index)}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing || event.keyCode === 229) return
                      if (filenameResult && (event.key === 'Enter' || event.key === ' ')) {
                        event.preventDefault()
                        handleFilenameClick(item.searchInfo, event.key === 'Enter' ? 'permanent' : 'preview')
                        return
                      }
                      handleSearchRowKeyDown(event, virtualItem.index)
                    }}
                    size='sm'
                    style={{
                      height: `${virtualItem.size}px`,
                      transform: `translateY(${virtualItem.start}px)`,
                    }}
                    tabIndex={virtualItem.index === tabbableRowIndex ? 0 : -1}
                    title={item.searchInfo.path}
                    variant='chrome'
                  >
                    {!filenameResult ? (
                      <ChevronRightIcon
                        aria-hidden='true'
                        className={cn('size-3.5 text-content-muted', isExpand && 'rotate-90')}
                        strokeWidth={1.75}
                      />
                    ) : null}
                    <FileTextIcon
                      aria-hidden='true'
                      className='size-3.5 text-content-muted'
                      strokeWidth={1.75}
                    />
                    <span className='flex min-w-0 flex-1 items-baseline gap-1.5'>
                      <span className='truncate'>{item.searchInfo.name}</span>
                      {directory &&
                      directory !== item.searchInfo.relative_path &&
                      directory !== '.' ? (
                        <span className='min-w-0 flex-1 truncate text-ui-caption font-normal text-content-muted'>
                          {directory}
                        </span>
                      ) : null}
                    </span>
                    {!filenameResult ? (
                      <span className='shrink-0 text-ui-caption font-normal text-content-muted tabular-nums'>
                        {item.searchInfo.matchCount}
                      </span>
                    ) : null}
                  </Button>
                )
              }

              const isActive =
                Boolean(activeId) &&
                item.globalIndex === activeIndex &&
                (!activeMatch || activeMatch.path === item.searchInfo.path) &&
                getFileObjectByPath(item.searchInfo.path)?.id === activeId

              return (
                <Button
                  aria-current={isActive ? 'true' : undefined}
                  className={cn(
                    'search-info absolute top-0 left-0 w-full justify-start gap-2 overflow-hidden rounded-none py-0 pr-2 pl-12 text-left font-normal text-content-primary transition-none',
                    isActive && 'active bg-control-selected hover:bg-control-selected',
                  )}
                  data-search-row-index={virtualItem.index}
                  data-slot='search-match'
                  key={virtualItem.key}
                  onClick={() =>
                    handleFileInfoClick(
                      item.searchInfo,
                      item.globalIndex,
                      item.match,
                      item.matchIndexInLine,
                    )
                  }
                  onDoubleClick={() =>
                    handleFileInfoClick(
                      item.searchInfo,
                      item.globalIndex,
                      item.match,
                      item.matchIndexInLine,
                      'permanent',
                    )
                  }
                  onFocus={() => setFocusedRowIndex(virtualItem.index)}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing || event.keyCode === 229) return
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      handleFileInfoClick(
                        item.searchInfo,
                        item.globalIndex,
                        item.match,
                        item.matchIndexInLine,
                        event.key === 'Enter' ? 'permanent' : 'preview',
                      )
                      return
                    }
                    handleSearchRowKeyDown(event, virtualItem.index)
                  }}
                  size='sm'
                  style={{
                    height: `${virtualItem.size}px`,
                    transform: `translateY(${virtualItem.start}px)`,
                  }}
                  tabIndex={virtualItem.index === tabbableRowIndex ? 0 : -1}
                  title={item.match.content}
                  variant='chrome'
                >
                  <span className='search-info__content min-w-0 flex-1'>
                    <SearchMatchSnippet
                      content={item.match.content}
                      isActive={isActive}
                      matchIndexInLine={item.matchIndexInLine}
                      positions={item.match.positions}
                    />
                  </span>
                  <span
                    className='search-info__linenumber shrink-0 text-ui-caption text-content-muted tabular-nums'
                    title={t('search.line', { number: item.match.line })}
                  >
                    <span className='sr-only'>
                      {t('search.line', { number: item.match.line })}
                    </span>
                    <span aria-hidden='true'>{item.match.line}</span>
                  </span>
                </Button>
              )
            })}
          </div>
        )}
      </SearchList>
    </SearchContainer>
  )
})

export const Search = {
  title: RIGHTBARITEMKEYS.Search,
  key: RIGHTBARITEMKEYS.Search,
  icon: <SearchIcon aria-hidden='true' size={14} strokeWidth={1.75} />,
  components: <SearchView />,
} as RightBarItem
