import { useEditorStore } from '@/stores'
import { focusActiveEditor } from './focusActiveEditor'

export function closeEditorTab(groupId: string, id: string, focusTab?: (nextId: string) => void) {
  const focused = document.activeElement
  useEditorStore.getState().closeFileInGroup(groupId, id)
  const nextId = useEditorStore.getState().getGroup(groupId)?.activeId
  if (!nextId) return

  window.requestAnimationFrame(() => {
    const editor = useEditorStore.getState()
    if (editor.activeGroupId !== groupId || editor.getGroup(groupId)?.activeId !== nextId) return
    if (document.activeElement !== document.body && document.activeElement !== focused) return

    // A keyboard close can leave the editor unfocused. Closing down to one
    // standalone document also removes the entire tab bar.
    focusTab?.(nextId)
    if (document.activeElement === document.body) focusActiveEditor()
  })
}
