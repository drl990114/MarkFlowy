import { getFileObject } from '@/helper/files'
import { toFileMetadata } from '@/helper/fileMetadata'
import { beginEditorOpenMeasurement } from '@/components/EditorArea/editorPerformanceDiagnostics'
import { editorSnapshotRegistry } from '@/components/EditorArea/editorSnapshotRegistry'
import { getCapricornRuntimeInput } from '@/components/EditorArea/capricornRuntimeDom'
import { createFile, FileResultCode, getFolderPathFromPath, isMdFile, releaseSecurityScope, type IFile } from '@/helper/filesys'
import { getPathIdentityKey } from '@/helper/pathIdentity'
import { isEmptyEditor } from '@/services/editor-file'
import { isDraftRecoveryDiscoveryPending } from '@/services/draftRecoveryState'
import { invoke } from '@tauri-apps/api/core'
import { nanoid } from 'nanoid'
import type { EditorContext, EditorDelegate } from 'rme'
import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import { toast } from 'zens'
import useAppSettingStore from './useAppSettingStore'
import useEditorStateStore from './useEditorStateStore'
import useEditorViewTypeStore from './useEditorViewTypeStore'

const findParentNode = (fileNode: IFile, rootFile: IFile) => {
  const dfs = (file: IFile): undefined | IFile => {
    if (!file.children) return undefined

    for (let i = 0; i < file.children.length; i++) {
      if (file.children[i].id === fileNode.id) {
        return file
      } else if (file.children[i]) {
        const res = dfs(file.children[i])
        if (res) {
          return res
        }
      }
    }
  }

  return dfs(rootFile)
}

const findParentNodeByPath = (path: string, rootFile: IFile) => {
  const folderPath = getFolderPathFromPath(path)

  if (rootFile.path === folderPath) return rootFile

  const dfs = (file: IFile): undefined | IFile => {
    if (!file.children) return undefined

    for (let i = 0; i < file.children.length; i++) {
      if (file.children[i].path === folderPath) {
        return file.children[i]
      } else if (file.children[i]) {
        const res = dfs(file.children[i])
        if (res) {
          return res
        }
      }
    }
  }

  return dfs(rootFile)
}

const findFileNodeByPath = (path: string, rootFile?: IFile): IFile | undefined => {
  if (!rootFile) return undefined
  const identity = getPathIdentityKey(path)
  if (rootFile.path && getPathIdentityKey(rootFile.path) === identity) return rootFile

  for (const child of rootFile.children ?? []) {
    const match = findFileNodeByPath(path, child)
    if (match) return match
  }
}

type BaseIFile = { name: string; kind: IFile['kind'] }

function isSameFile(current: BaseIFile, target: BaseIFile): boolean {
  return current.name === target.name && current.kind === target.kind
}

const hasSameFile = (fileNodeList: IFile[], target: BaseIFile) => {
  return !!fileNodeList.find((file) => isSameFile(file, target))
}

export type EditorSplitDirection = 'horizontal' | 'vertical'
export type EditorSplitPlacement = 'before' | 'after'
export type EditorLayoutNode = EditorLayoutBranch | EditorLayoutLeaf

export interface OpenFileInGroupOptions {
  activate?: boolean
  mode?: 'preview' | 'permanent'
}

export interface EditorLayoutBranch {
  type: 'branch'
  id: string
  direction: EditorSplitDirection
  sizes: number[]
  children: EditorLayoutNode[]
}

export interface EditorLayoutLeaf {
  type: 'leaf'
  id: string
  opened: string[]
  activeId?: string
  previewId?: string
}

const createEditorLeaf = (opened: string[] = [], activeId?: string): EditorLayoutLeaf => ({
  type: 'leaf',
  id: nanoid(),
  opened,
  activeId,
})

const createDefaultEditorLayout = () => createEditorLeaf()

const isEditorLeaf = (node: EditorLayoutNode): node is EditorLayoutLeaf => node.type === 'leaf'

const unique = (ids: string[]) => Array.from(new Set(ids.filter(Boolean)))

const canPreviewFile = (id: string) => {
  const file = getFileObject(id)
  return useAppSettingStore.getState().settingData.editor_enable_preview_tabs !== false &&
    file?.kind === 'file' && Boolean(file.path) &&
    !useEditorStateStore.getState().idStateMap.get(id)?.hasUnsavedChanges
}

const normalizeSizes = (length: number) => {
  if (length <= 0) return []
  return Array.from({ length }, () => 100 / length)
}

const getAllGroups = (node: EditorLayoutNode): EditorLayoutLeaf[] => {
  if (isEditorLeaf(node)) return [node]
  return node.children.flatMap(getAllGroups)
}

const getAllOpenedIds = (node: EditorLayoutNode) => {
  return unique(getAllGroups(node).flatMap((group) => group.opened))
}

const getFirstGroup = (node: EditorLayoutNode) => getAllGroups(node)[0]

const findGroup = (node: EditorLayoutNode, groupId?: string): EditorLayoutLeaf | undefined => {
  if (!groupId) return undefined
  if (isEditorLeaf(node)) return node.id === groupId ? node : undefined

  for (const child of node.children) {
    const group = findGroup(child, groupId)
    if (group) return group
  }
}

const findGroupContainingFile = (
  node: EditorLayoutNode,
  fileId: string,
): EditorLayoutLeaf | undefined => {
  return getAllGroups(node).find((group) => group.opened.includes(fileId))
}

const syncEditorLayoutState = (layout: EditorLayoutNode, preferredGroupId?: string) => {
  const groups = getAllGroups(layout)
  const activeGroup = groups.find((group) => group.id === preferredGroupId) || groups[0]
  let activeId = activeGroup?.activeId

  if (activeGroup && activeId && !activeGroup.opened.includes(activeId)) {
    activeId = activeGroup.opened[0]
    activeGroup.activeId = activeId
  }

  return {
    opened: getAllOpenedIds(layout),
    activeId,
    activeGroupId: activeGroup?.id,
  }
}

const addFileToGroup = (group: EditorLayoutLeaf, id: string) => {
  if (
    group.activeId &&
    isEmptyEditor(group.activeId) &&
    !isEmptyEditor(id) &&
    !group.opened.includes(id)
  ) {
    const activeEmptyFileIndex = group.opened.findIndex((openedId) => openedId === group.activeId)
    if (activeEmptyFileIndex > -1) {
      group.opened.splice(activeEmptyFileIndex, 1, id)
      group.activeId = id
      return true
    }
  }

  if (!group.opened.includes(id)) {
    group.opened.push(id)
  }

  return false
}

const insertFileToGroup = (group: EditorLayoutLeaf, id: string, index?: number) => {
  if (group.opened.includes(id)) return

  if (typeof index === 'number') {
    const insertIndex = Math.max(0, Math.min(index, group.opened.length))
    group.opened.splice(insertIndex, 0, id)
    return
  }

  group.opened.push(id)
}

const closeFileInGroup = (group: EditorLayoutLeaf, id: string) => {
  const curIndex = group.opened.findIndex((openedId) => openedId === id)
  if (curIndex < 0) return

  group.opened.splice(curIndex, 1)

  if (group.activeId === id) {
    group.activeId = group.opened[curIndex] || group.opened[curIndex - 1]
  }
}

const removeFileFromAllGroups = (node: EditorLayoutNode, id: string) => {
  getAllGroups(node).forEach((group) => closeFileInGroup(group, id))
}

const copyActiveEditorGroup = (node: EditorLayoutLeaf) => {
  const activeId = node.activeId || node.opened[0]
  return createEditorLeaf(activeId ? [activeId] : [], activeId)
}

const splitGroupInLayout = (
  node: EditorLayoutNode,
  groupId: string,
  direction: EditorSplitDirection,
  insertion: EditorSplitPlacement,
): { node: EditorLayoutNode; newGroup?: EditorLayoutLeaf } => {
  if (isEditorLeaf(node)) {
    if (node.id !== groupId) return { node }

    const newGroup = copyActiveEditorGroup(node)
    const children = insertion === 'before' ? [newGroup, node] : [node, newGroup]

    return {
      node: {
        type: 'branch',
        id: nanoid(),
        direction,
        sizes: normalizeSizes(children.length),
        children,
      },
      newGroup,
    }
  }

  const nextChildren: EditorLayoutNode[] = []
  let newGroup: EditorLayoutLeaf | undefined

  for (const child of node.children) {
    if (isEditorLeaf(child) && child.id === groupId) {
      newGroup = copyActiveEditorGroup(child)

      if (node.direction === direction) {
        if (insertion === 'before') {
          nextChildren.push(newGroup, child)
        } else {
          nextChildren.push(child, newGroup)
        }
      } else {
        const branchChildren = insertion === 'before' ? [newGroup, child] : [child, newGroup]
        nextChildren.push({
          type: 'branch',
          id: nanoid(),
          direction,
          sizes: normalizeSizes(branchChildren.length),
          children: branchChildren,
        })
      }
      continue
    }

    const result = splitGroupInLayout(child, groupId, direction, insertion)
    nextChildren.push(result.node)
    if (result.newGroup) {
      newGroup = result.newGroup
    }
  }

  return {
    node: {
      ...node,
      children: nextChildren,
      sizes: newGroup ? normalizeSizes(nextChildren.length) : node.sizes,
    },
    newGroup,
  }
}

const removeGroupFromLayout = (
  node: EditorLayoutNode,
  groupId: string,
): { node: EditorLayoutNode; removed: boolean } => {
  if (isEditorLeaf(node)) {
    if (node.id === groupId) {
      return { node: createDefaultEditorLayout(), removed: true }
    }

    return { node, removed: false }
  }

  const children: EditorLayoutNode[] = []
  let removed = false

  for (const child of node.children) {
    if (isEditorLeaf(child) && child.id === groupId) {
      removed = true
      continue
    }

    const result = removeGroupFromLayout(child, groupId)
    children.push(result.node)
    removed = removed || result.removed
  }

  if (!removed) return { node, removed: false }

  if (children.length === 0) {
    return { node: createDefaultEditorLayout(), removed: true }
  }

  if (children.length === 1) {
    return { node: children[0], removed: true }
  }

  return {
    node: {
      ...node,
      children,
      sizes: normalizeSizes(children.length),
    },
    removed: true,
  }
}

const pruneEmptyEditorGroups = (node: EditorLayoutNode): EditorLayoutNode => {
  const groups = getAllGroups(node)

  if (groups.length <= 1) return node
  if (groups.every((group) => group.opened.length === 0)) return createDefaultEditorLayout()

  if (isEditorLeaf(node)) return node

  const children = node.children
    .map(pruneEmptyEditorGroups)
    .filter((child) => !isEditorLeaf(child) || child.opened.length > 0)

  if (children.length === 0) return createDefaultEditorLayout()
  if (children.length === 1) return children[0]

  return {
    ...node,
    children,
    sizes: children.length === node.children.length && node.sizes.length === children.length
      ? node.sizes
      : normalizeSizes(children.length),
  }
}

const updateBranchSizes = (
  node: EditorLayoutNode,
  branchId: string,
  sizes: number[],
): EditorLayoutNode => {
  if (isEditorLeaf(node)) return node

  if (node.id === branchId && sizes.length === node.children.length) {
    const total = sizes.reduce((sum, size) => sum + size, 0)
    return {
      ...node,
      sizes: total > 0 ? sizes.map((size) => (size / total) * 100) : normalizeSizes(sizes.length),
    }
  }

  return {
    ...node,
    children: node.children.map((child) => updateBranchSizes(child, branchId, sizes)),
  }
}

const cloneEditorLayout = (node: EditorLayoutNode): EditorLayoutNode => {
  if (isEditorLeaf(node)) {
    return {
      ...node,
      opened: [...node.opened],
    }
  }

  return {
    ...node,
    sizes: [...node.sizes],
    children: node.children.map(cloneEditorLayout),
  }
}

const commitEditorLayoutState = (layout: EditorLayoutNode, activeGroupId?: string) => {
  const editorLayout = cloneEditorLayout(pruneEmptyEditorGroups(layout))
  for (const group of getAllGroups(editorLayout)) {
    if (group.previewId && (!group.opened.includes(group.previewId) || !canPreviewFile(group.previewId))) {
      delete group.previewId
    }
  }
  return {
    editorLayout,
    ...syncEditorLayoutState(editorLayout, activeGroupId),
  }
}

// EditorLayoutView keys each panel by its child ID. Changing a leaf's ancestor
// path remounts its editors, including visited tabs that are currently hidden.
// Compare only this transient layout metadata; document data stays in the live
// editors and existing shared file cache.
const getEditorGroupPaths = (layout: EditorLayoutNode) => {
  const paths = new Map<string, string>()
  const visit = (node: EditorLayoutNode, ancestors: string[]) => {
    const path = [...ancestors, node.id]
    if (isEditorLeaf(node)) paths.set(node.id, JSON.stringify(path))
    else node.children.forEach((child) => visit(child, path))
  }
  visit(layout, [])
  return paths
}

const flushBeforeEditorRemount = (
  previous: EditorLayoutNode,
  next: EditorLayoutNode,
  requiredFileIds: string[],
) => {
  const previousPaths = getEditorGroupPaths(previous)
  const nextPaths = getEditorGroupPaths(next)
  const fileIds = new Set(requiredFileIds)
  for (const group of getAllGroups(next)) {
    if (previousPaths.has(group.id) && previousPaths.get(group.id) !== nextPaths.get(group.id)) {
      group.opened.forEach((id) => fileIds.add(id))
    }
  }

  try {
    for (const id of fileIds) editorSnapshotRegistry.flushForRead(id)
    return true
  } catch (error) {
    toast.error(error instanceof Error ? error.message : String(error))
    return false
  }
}

const useEditorStore = create<EditorStore>()(subscribeWithSelector((set, get) => {
  const initialEditorLayout = createDefaultEditorLayout()
  let openRequestRevision = 0
  const applyLayoutChange = (
    previous: EditorLayoutNode,
    next: EditorLayoutNode,
    activeGroupId?: string,
    requiredFileIds: string[] = [],
  ) => {
    const synced = commitEditorLayoutState(next, activeGroupId)
    if (!flushBeforeEditorRemount(previous, synced.editorLayout, requiredFileIds)) return false
    // Release focus while the closing pane can still dispatch focusout to its React root.
    const focused = globalThis.document?.activeElement
    if (focused && focused instanceof HTMLElement) {
      const selector = '[data-editor-id][data-editor-group-id]'
      let pane = focused.closest<HTMLElement>(selector)
      if (!pane && focused.matches('textarea[data-cap-input]')) {
        for (const candidate of focused.ownerDocument.querySelectorAll<HTMLElement>(selector)) {
          if (getCapricornRuntimeInput(candidate) === focused) {
            pane = candidate
            break
          }
        }
      }
      const { editorId, editorGroupId } = pane?.dataset ?? {}
      if (
        editorId &&
        editorGroupId &&
        !findGroup(synced.editorLayout, editorGroupId)?.opened.includes(editorId)
      ) {
        focused.blur()
      }
    }
    // Snapshot publication and focusout can synchronously notify subscribers.
    // Do not overwrite a layout change made by one of those subscribers.
    if (get().editorLayout !== previous) return false
    set((state) => ({ ...state, ...synced }))
    return true
  }

  return {
    opened: [],
    activeId: undefined,
    activeGroupId: initialEditorLayout.id,
    editorLayout: initialEditorLayout,
    folderData: null,
    editorSessionRevision: 0,
    editorDelegateMap: new Map(),
    editorCtxMap: new Map(),

    getRootPath: () => get().folderData?.[0]?.path,

    addFile: async (fileNode, target) => {
      const { folderData, addOpenedFile } = get()
      if (fileNode && target) {
        const parent = fileNode.kind === 'dir' ? fileNode : findParentNode(fileNode, folderData![0])

        if (!isMdFile(target.name)) {
          target.name = `${target.name}.md`
        }

        if (!parent || hasSameFile(parent.children!, target)) return

        const targetFile = createFile({
          path: parent.path ? `${parent.path}/${target.name}` : target.name,
          content: '',
          ...target,
        })

        parent.children!.push(toFileMetadata(targetFile))
        addOpenedFile(targetFile.id)
        await invoke('write_file', {
          filePath: targetFile.path,
          content: targetFile.content,
        })

        set((state) => {
          return {
            ...state,
            activeId: targetFile.id,
            // folderData: [...(state.folderData || [])],
          }
        })

        return targetFile
      }
    },

    insertNodeToFolderData: (fileNode, replacedIds = []) => {
      if (fileNode) fileNode = toFileMetadata(fileNode)
      set((state) => {
        const root = state.folderData?.[0]
        if (!fileNode || !root) return state

        const replacementIds = new Set(replacedIds.filter((id) => id !== fileNode.id))
        let replacement:
          | { index: number; parent: IFile; previousFile: IFile }
          | undefined
        const removeReplacementNodes = (parent: IFile) => {
          if (!parent.children) return

          for (let index = parent.children.length - 1; index >= 0; index -= 1) {
            const child = parent.children[index]
            if (replacementIds.has(child.id)) {
              replacement ??= { index, parent, previousFile: child }
              parent.children.splice(index, 1)
            } else {
              removeReplacementNodes(child)
            }
          }
        }
        removeReplacementNodes(root)

        if (replacement) {
          const { index, parent, previousFile } = replacement
          parent.children ??= []
          parent.children.splice(
            Math.min(index, parent.children.length),
            0,
            toFileMetadata({ ...previousFile, ...fileNode }),
          )
          replacementIds.forEach((id) => removeFileFromAllGroups(state.editorLayout, id))
          const synced = commitEditorLayoutState(state.editorLayout, state.activeGroupId)

          return {
            ...state,
            ...synced,
            folderData: [...state.folderData!],
          }
        }

        const parent =
          fileNode.kind === 'dir' ? fileNode : findParentNodeByPath(fileNode.path!, root)
        if (!parent) return state

        parent.children ??= []
        const sameFileIndex = parent.children.findIndex((file) => {
          if (fileNode.path && file.path === fileNode.path) return true
          return isSameFile(file, fileNode)
        })

        if (sameFileIndex < 0) {
          parent.children.push(fileNode)
          return {
            ...state,
            folderData: [...state.folderData!],
          }
        }

        const previousFile = parent.children[sameFileIndex]
        parent.children[sameFileIndex] = toFileMetadata({
          ...previousFile,
          ...fileNode,
        })

        const synced =
          previousFile.id === fileNode.id
            ? {}
            : (() => {
                removeFileFromAllGroups(state.editorLayout, previousFile.id)
                return commitEditorLayoutState(state.editorLayout, state.activeGroupId)
              })()

        return {
          ...state,
          ...synced,
          folderData: [...state.folderData!],
        }
      })
    },

    getFileNodeByPath: (path) => findFileNodeByPath(path, get().folderData?.[0]),

    deleteNode: async (fileNode) => {
      const { folderData, delOpenedFile } = get()
      const parent = findParentNode(fileNode, folderData![0])

      if (parent?.children) {
        const result = await invoke<{ code: FileResultCode; content: string } | string>(fileNode.kind === 'dir' ? 'delete_folder' : 'delete_file', {
          filePath: fileNode.path,
        })
        if (typeof result !== 'string' && result.code !== FileResultCode.Success) {
          throw new Error(result.content)
        }
        // The legacy delete_file response is always "OK". Confirm removal
        // before the tree drops its cache and persistent recent-file entry.
        if (await invoke<boolean>('file_exists', { filePath: fileNode.path })) {
          throw new Error(`Failed to delete ${fileNode.path}`)
        }

        delOpenedFile(fileNode.id)
      }
    },

    trashNode: async (fileNode) => {
      const { folderData, delOpenedFile } = get()
      const parent = findParentNode(fileNode, folderData![0])

      if (parent?.children) {
        const deleted = await invoke<boolean>('trash_delete', {
          path: fileNode.path,
        })
        if (!deleted) throw new Error(`Failed to move ${fileNode.path} to trash`)

        delOpenedFile(fileNode.id)
      }
    },

    setActiveId: (id: string) => {
      const previous = get()
      const previousTarget = findGroup(previous.editorLayout, previous.activeGroupId) ||
        findGroupContainingFile(previous.editorLayout, id) || getFirstGroup(previous.editorLayout)
      if (previousTarget && previousTarget.activeId !== id) beginEditorOpenMeasurement(id, {
        viewId: previousTarget.id,
        kind: previousTarget.opened.includes(id) ? 'switch' : 'open',
      })
      set((state) => {
        const targetGroup =
          findGroup(state.editorLayout, state.activeGroupId) ||
          findGroupContainingFile(state.editorLayout, id) ||
          getFirstGroup(state.editorLayout)

        if (targetGroup) {
          addFileToGroup(targetGroup, id)
          targetGroup.activeId = id
        }

        const synced = commitEditorLayoutState(state.editorLayout, targetGroup?.id)

        return {
          ...state,
          ...synced,
        }
      })
    },

    addOpenedFile: (id: string) => {
      set((state) => {
        const activeGroup =
          findGroup(state.editorLayout, state.activeGroupId) || getFirstGroup(state.editorLayout)
        const replacedEmptyTab = activeGroup ? addFileToGroup(activeGroup, id) : false
        if (replacedEmptyTab && activeGroup) {
          // Replacing the empty tab activates here; the following setActiveId
          // is a no-op and cannot be the opening measurement's start.
          beginEditorOpenMeasurement(id, { viewId: activeGroup.id, kind: 'open' })
        }
        const synced = commitEditorLayoutState(state.editorLayout, state.activeGroupId)

        return {
          ...state,
          ...synced,
          activeId: replacedEmptyTab ? id : state.activeId,
        }
      })
    },

    delOpenedFile: (id: string) => {
      const state = get()
      const layout = cloneEditorLayout(state.editorLayout)
      removeFileFromAllGroups(layout, id)
      applyLayoutChange(state.editorLayout, layout, state.activeGroupId)
    },

    delOtherOpenedFile: (id: string) => {
      const state = get()
      const layout = cloneEditorLayout(state.editorLayout)
      const activeGroup =
        findGroup(layout, state.activeGroupId) || findGroupContainingFile(layout, id)

      if (activeGroup) {
        activeGroup.opened = activeGroup.opened.includes(id) ? [id] : []
        activeGroup.activeId = activeGroup.opened[0]
      }

      applyLayoutChange(state.editorLayout, layout, activeGroup?.id)
    },

    delAllOpenedFile: () => {
      set((state) => {
        const editorLayout = createDefaultEditorLayout()

        return {
          ...state,
          editorLayout,
          activeGroupId: editorLayout.id,
          activeId: undefined,
          opened: [],
        }
      })
    },

    setActiveGroupId: (groupId) => {
      const previous = get()
      const nextId = findGroup(previous.editorLayout, groupId)?.activeId
      if (nextId && previous.activeGroupId !== groupId) {
        beginEditorOpenMeasurement(nextId, { viewId: groupId, kind: 'switch' })
      }
      set((state) => {
        const synced = commitEditorLayoutState(state.editorLayout, groupId)

        return {
          ...state,
          ...synced,
        }
      })
    },

    getActiveGroup: () => {
      const state = get()
      return findGroup(state.editorLayout, state.activeGroupId) || getFirstGroup(state.editorLayout)
    },

    getGroup: (groupId) => {
      return findGroup(get().editorLayout, groupId)
    },

    openFileInGroup: (groupId, id, options = {}) => {
      const requestRevision = ++openRequestRevision
      let previous = get()
      const previousGroup = findGroup(previous.editorLayout, groupId) || getFirstGroup(previous.editorLayout)
      if (!previousGroup) return false
      // Legacy activation actions mutate the old leaf before committing a clone.
      // Snapshot values, rather than retaining that leaf as the reentry guard.
      const previousOpened = [...previousGroup.opened]
      const previousActiveId = previousGroup.activeId
      const previousActiveGroupId = previous.activeGroupId
      const previousSessionRevision = previous.editorSessionRevision
      const previewId = previousGroup.previewId
      if (
        options.mode === 'preview' && canPreviewFile(id) &&
        !previousGroup.opened.includes(id) && previewId && previousGroup.opened.includes(previewId) && previewId !== id &&
        canPreviewFile(previewId)
      ) {
        if (isDraftRecoveryDiscoveryPending()) return false
        try {
          editorSnapshotRegistry.flushForRead(previewId)
        } catch (error) {
          toast.error(error instanceof Error ? error.message : String(error))
          return false
        }
        const latest = get()
        const latestGroup = findGroup(latest.editorLayout, previousGroup.id)
        // A flush can promote a dirty preview synchronously. Rebase that change,
        // but never override a newer open, navigation, or workspace switch.
        if (
          requestRevision !== openRequestRevision ||
          latest.editorSessionRevision !== previousSessionRevision ||
          latest.activeGroupId !== previousActiveGroupId ||
          !latestGroup || latestGroup.activeId !== previousActiveId ||
          latestGroup.opened.length !== previousOpened.length ||
          latestGroup.opened.some((openedId, index) => openedId !== previousOpened[index]) ||
          (latestGroup.previewId && latestGroup.previewId !== previewId)
        ) return false
        previous = latest
      }
      const layout = cloneEditorLayout(previous.editorLayout)
      const group = findGroup(layout, previousGroup.id)
      if (!group) return false
      const alreadyOpen = group.opened.includes(id)
      const preview = options.mode === 'preview' && canPreviewFile(id)
      if (!alreadyOpen) {
        if (preview && group.previewId && group.opened.includes(group.previewId) && canPreviewFile(group.previewId)) {
          group.opened.splice(group.opened.indexOf(group.previewId), 1, id)
        } else {
          addFileToGroup(group, id)
        }
        if (preview) group.previewId = id
      }
      if ((options.mode === 'permanent' || !canPreviewFile(id)) && group.previewId === id) {
        delete group.previewId
      }
      if (options.activate !== false && previousActiveId !== id) {
        beginEditorOpenMeasurement(id, { viewId: previousGroup.id, kind: previousOpened.includes(id) ? 'switch' : 'open' })
      }
      if (options.activate !== false) group.activeId = id
      return applyLayoutChange(
        previous.editorLayout, layout,
        options.activate === false ? previous.activeGroupId : group.id,
      )
    },

    keepFileOpen: (groupId, id) => {
      const state = get()
      if (findGroup(state.editorLayout, groupId)?.previewId !== id) return
      const layout = cloneEditorLayout(state.editorLayout)
      delete findGroup(layout, groupId)!.previewId
      set(commitEditorLayoutState(layout, state.activeGroupId))
    },

    closeFileInGroup: (groupId, id) => {
      const state = get()
      const layout = cloneEditorLayout(state.editorLayout)
      const group = findGroup(layout, groupId)
      if (!group) return

      closeFileInGroup(group, id)
      applyLayoutChange(state.editorLayout, layout, group.id)
    },

    closeOtherFilesInGroup: (groupId, id, confirmedIds) => {
      const state = get()
      const layout = cloneEditorLayout(state.editorLayout)
      const group = findGroup(layout, groupId)
      if (!group) return

      if (confirmedIds) {
        // An async save/discard decision only covers the tabs shown at its start.
        const closing = new Set(confirmedIds)
        const previousCount = group.opened.length
        group.opened = group.opened.filter((openedId) => openedId === id || !closing.has(openedId))
        if (group.opened.length === previousCount) return
        if (!group.activeId || !group.opened.includes(group.activeId)) {
          group.activeId = group.opened.includes(id) ? id : group.opened[0]
        }
      } else {
        group.opened = group.opened.includes(id) ? [id] : []
        group.activeId = group.opened[0]
      }
      applyLayoutChange(state.editorLayout, layout, confirmedIds ? state.activeGroupId : group.id)
    },

    closeAllFilesInGroup: (groupId, confirmedIds) => {
      const state = get()
      const layout = cloneEditorLayout(state.editorLayout)
      const group = findGroup(layout, groupId)
      if (!group) return

      if (confirmedIds) {
        const closing = new Set(confirmedIds)
        const previousCount = group.opened.length
        group.opened = group.opened.filter((openedId) => !closing.has(openedId))
        if (group.opened.length === previousCount) return
        if (!group.activeId || !group.opened.includes(group.activeId)) group.activeId = group.opened[0]
      } else {
        group.opened = []
        group.activeId = undefined
      }
      applyLayoutChange(state.editorLayout, layout, confirmedIds ? state.activeGroupId : group.id)
    },

    moveFileToGroup: (sourceGroupId, targetGroupId, id, targetIndex) => {
      const state = get()
      const layout = cloneEditorLayout(state.editorLayout)
      const sourceGroup = findGroup(layout, sourceGroupId)
      const targetGroup = findGroup(layout, targetGroupId)

      if (!sourceGroup || !targetGroup || !sourceGroup.opened.includes(id)) return

      if (sourceGroup.previewId === id) delete sourceGroup.previewId
      if (targetGroup.previewId === id) delete targetGroup.previewId

      if (sourceGroup.id === targetGroup.id) {
        if (typeof targetIndex === 'number') {
          const sourceIndex = targetGroup.opened.indexOf(id)
          let insertIndex = Math.max(0, Math.min(targetIndex, targetGroup.opened.length))

          // The drop index describes a slot in the list before removing the dragged tab.
          // Account for the removed item when moving it towards the right.
          if (sourceIndex < insertIndex) {
            insertIndex--
          }

          if (sourceIndex !== insertIndex) {
            targetGroup.opened.splice(sourceIndex, 1)
            targetGroup.opened.splice(insertIndex, 0, id)
          }
        }

        targetGroup.activeId = id
      } else {
        closeFileInGroup(sourceGroup, id)
        insertFileToGroup(targetGroup, id, targetIndex)
        targetGroup.activeId = id
      }

      applyLayoutChange(
        state.editorLayout,
        layout,
        targetGroup.id,
        sourceGroup.id === targetGroup.id ? [] : [id],
      )
    },

    splitGroup: (groupId, direction, insertion = 'after') => {
      const state = get()
      const sourceGroup = findGroup(state.editorLayout, groupId)
      if (!sourceGroup) return
      const layout = cloneEditorLayout(state.editorLayout)
      const splittingGroup = findGroup(layout, groupId)!
      if (splittingGroup.previewId === (splittingGroup.activeId || splittingGroup.opened[0])) {
        delete splittingGroup.previewId
      }
      const result = splitGroupInLayout(layout, groupId, direction, insertion)
      if (!result.newGroup) return

      // A new sibling needs the latest source, and wrapping the source leaf in
      // a branch can also remount its previously visited hidden tabs.
      if (!applyLayoutChange(state.editorLayout, result.node, result.newGroup.id, sourceGroup.opened)) {
        return
      }
      return result.newGroup.id
    },

    closeGroup: (groupId) => {
      const state = get()
      const result = removeGroupFromLayout(state.editorLayout, groupId)
      if (!result.removed) return

      // Closed files were already saved or explicitly discarded by the caller.
      // Only surviving groups whose ancestor path collapses need protection.
      applyLayoutChange(state.editorLayout, result.node, state.activeGroupId)
    },

    setBranchSizes: (branchId, sizes) => {
      set((state) => {
        const editorLayout = updateBranchSizes(state.editorLayout, branchId, sizes)
        const synced = commitEditorLayoutState(editorLayout, state.activeGroupId)

        return {
          ...state,
          ...synced,
        }
      })
    },

    setEditorLayout: (editorLayout, activeGroupId) => {
      const synced = commitEditorLayoutState(editorLayout, activeGroupId)

      set((state) => ({
        ...state,
        ...synced,
      }))
    },

    getEditorContent: (id: string) => {
      editorSnapshotRegistry.flushForRead(id)
      const cachedContent = getFileObject(id)?.content ?? ''
      const curDelegate = get().getEditorDelegate(id)
      if (!curDelegate?.manager.mounted) {
        return cachedContent
      }

      return curDelegate.docToString(curDelegate.manager.view.state.doc)
    },

    getEditorDelegate: (id: string) => {
      const editorDelegateMap = get().editorDelegateMap
      const curCtx = editorDelegateMap.get(id)

      return curCtx
    },

    setEditorDelegate: (id, delegate) =>
      set((state) => {
        state.editorDelegateMap.set(id, delegate)
        return state
      }),

    clearEditorDelegate: (id) =>
      set((state) => {
        if (!state.editorDelegateMap.has(id)) return state

        const editorDelegateMap = new Map(state.editorDelegateMap)
        editorDelegateMap.delete(id)
        return { ...state, editorDelegateMap }
      }),

    setFolderData: (folderData) => {
      const prevRootPath = get().getRootPath()
      const nextRootPath = folderData?.[0]?.path
      const editorLayout = createDefaultEditorLayout()

      if (prevRootPath && prevRootPath !== nextRootPath) {
        releaseSecurityScope(prevRootPath).catch(() => {})
      }

      set((state) => ({
        ...state,
        folderData: folderData?.map(toFileMetadata) ?? null,
        editorSessionRevision: state.editorSessionRevision + 1,
        editorLayout,
        activeGroupId: editorLayout.id,
        opened: [],
        activeId: undefined,
      }))
    },

    setFolderDataPure: (folderData) =>
      set((state) => ({
        ...state,
        folderData: folderData?.map(toFileMetadata) ?? null,
      })),

    setEditorCtx: (id, ctx) =>
      set((state) => {
        state.editorCtxMap.set(id, ctx)
        return {
          ...state,
          editorCtxMap: new Map(state.editorCtxMap),
        }
      }),

    clearEditorCtx: (id) =>
      set((state) => {
        if (!state.editorCtxMap.has(id)) return state

        const editorCtxMap = new Map(state.editorCtxMap)
        editorCtxMap.delete(id)
        return { ...state, editorCtxMap }
      }),

    clearEditorResources: (id) =>
      set((state) => {
        if (!state.editorCtxMap.has(id) && !state.editorDelegateMap.has(id)) {
          return state
        }

        const editorCtxMap = new Map(state.editorCtxMap)
        const editorDelegateMap = new Map(state.editorDelegateMap)
        editorCtxMap.delete(id)
        editorDelegateMap.delete(id)

        return {
          ...state,
          editorCtxMap,
          editorDelegateMap,
        }
      }),

    getEditorCtx: (id) => {
      const editorCtxMap = get().editorCtxMap
      const curCtx = editorCtxMap.get(id)

      return curCtx
    },
  }
}))

type EditorStore = {
  opened: string[]
  activeId?: string
  activeGroupId?: string
  editorLayout: EditorLayoutNode
  /**
   * folderData only has root file.
   */
  folderData: null | IFile[]
  editorCtxMap: Map<string, EditorContext>
  editorDelegateMap: Map<string, EditorDelegate<any>>
  getRootPath: () => string | undefined
  setActiveId: (id: string) => void
  addFile: (file: IFile, target: BaseIFile) => Promise<void | IFile>
  insertNodeToFolderData: (fileNode: IFile, replacedIds?: string[]) => void
  getFileNodeByPath: (path: string) => IFile | undefined
  deleteNode: (fileNode: IFile) => Promise<void>
  trashNode: (fileNode: IFile) => Promise<void>
  addOpenedFile: (id: string) => void
  delOpenedFile: (id: string) => void
  delOtherOpenedFile: (id: string) => void
  delAllOpenedFile: () => void
  setActiveGroupId: (groupId: string) => void
  getActiveGroup: () => EditorLayoutLeaf | undefined
  getGroup: (groupId: string) => EditorLayoutLeaf | undefined
  openFileInGroup: (groupId: string, id: string, options?: OpenFileInGroupOptions) => boolean
  keepFileOpen: (groupId: string, id: string) => void
  closeFileInGroup: (groupId: string, id: string) => void
  closeOtherFilesInGroup: (groupId: string, id: string, confirmedIds?: readonly string[]) => void
  closeAllFilesInGroup: (groupId: string, confirmedIds?: readonly string[]) => void
  moveFileToGroup: (
    sourceGroupId: string,
    targetGroupId: string,
    id: string,
    targetIndex?: number,
  ) => void
  splitGroup: (
    groupId: string,
    direction: EditorSplitDirection,
    insertion?: EditorSplitPlacement,
  ) => string | undefined
  closeGroup: (groupId: string) => void
  setBranchSizes: (branchId: string, sizes: number[]) => void
  setEditorLayout: (editorLayout: EditorLayoutNode, activeGroupId?: string) => void
  editorSessionRevision: number
  setFolderData: (folderData: IFile[] | null) => void
  /**
   * dont change opened and activeId
   * @param folderData
   * @returns
   */
  setFolderDataPure: (folderData: IFile[] | null) => void
  setEditorDelegate: (id: string, delegate: EditorDelegate<any>) => void
  clearEditorDelegate: (id: string) => void
  getEditorContent: (id: string) => string
  getEditorDelegate: (id: string) => EditorDelegate<any> | undefined
  setEditorCtx: (id: string, ctx: EditorContext) => void
  clearEditorCtx: (id: string) => void
  clearEditorResources: (id: string) => void
  getEditorCtx: (id: string) => EditorContext | undefined
}

// These synchronous subscriptions cover all document mutation paths, including
// composition and draft recovery, before a delayed snapshot or autosave runs.
const normalizePreviewTabs = () => {
  const state = useEditorStore.getState()
  if (getAllGroups(state.editorLayout).some((group) => group.previewId && !canPreviewFile(group.previewId))) {
    useEditorStore.setState(commitEditorLayoutState(state.editorLayout, state.activeGroupId))
  }
}
const stopDirtyPreviewSubscription = useEditorStateStore.subscribe(normalizePreviewTabs)
const stopPreviewSettingSubscription = useAppSettingStore.subscribe(normalizePreviewTabs)
// Hidden editors may already be unmounted when their tab closes. Retain modes
// through layout remounts, but retire them whenever the owning tab/group closes.
const stopGroupViewSubscription = useEditorStore.subscribe(
  (state) => state.editorLayout,
  (layout) => useEditorViewTypeStore.getState().pruneGroupEditorViewTypes(getAllGroups(layout)),
)
if (import.meta.hot) import.meta.hot.dispose(() => {
  stopDirtyPreviewSubscription()
  stopPreviewSettingSubscription()
  stopGroupViewSubscription()
})

export default useEditorStore
