import { getFileObject } from '@/helper/files'
import type { EditorView } from '@codemirror/view'
import type { MarkdownEdit } from './capricornMarkdownEdit'
import { editorSnapshotRegistry } from './editorSnapshotRegistry'
import { getActiveEditor } from './focusActiveEditor'
import { savePathCoordinator } from './savePathCoordinator'

export interface AiEditorTarget {
  markdown: string
  apply: (kind: MarkdownEdit, content: string) => Promise<boolean>
}

export function sourceTarget(view: EditorView, current: () => boolean): AiEditorTarget | undefined {
  const { doc, selection, readOnly } = view.state
  if (readOnly || view.composing || selection.ranges.length !== 1) return
  const { from, to, head } = selection.main
  return {
    markdown: doc.sliceString(from, to),
    async apply(kind, content) {
      // Keep CodeMirror out of the main entry. Recheck the captured document
      // and selection after loading, before dispatching a single undoable edit.
      const { isolateHistory } = await import('@codemirror/commands')
      if (
        !current() ||
        !content.trim() ||
        view.state.doc !== doc ||
        view.state.readOnly ||
        view.composing ||
        (kind !== 'append' && !selection.eq(view.state.selection))
      )
        return false
      if ((kind === 'replace' || kind === 'below') && from === to) return false
      let start = kind === 'replace' ? from : head
      let text = content.replace(/\r\n?/g, '\n')
      if (kind === 'append' || kind === 'below') {
        start = kind === 'append' ? doc.length : doc.lineAt(Math.max(from, to - 1)).to
        const before = doc.sliceString(Math.max(0, start - 2), start)
        const after = doc.sliceString(start, start + 2)
        const prefix = before ? '\n'.repeat(2 - (before.match(/\n*$/)?.[0].length ?? 0)) : ''
        const suffix = after ? '\n'.repeat(2 - (after.match(/^\n*/)?.[0].length ?? 0)) : ''
        text = prefix + text.trimEnd() + suffix
      }
      const insert = view.state.toText(text)
      view.dispatch({
        changes: { from: start, to: kind === 'replace' ? to : start, insert },
        selection: { anchor: start + insert.length },
        annotations: isolateHistory.of('full'),
        scrollIntoView: true,
        userEvent: 'input',
      })
      return view.state.doc !== doc
    },
  }
}

export async function captureAiEditorTarget(
  selectionRequired = true,
): Promise<AiEditorTarget | undefined> {
  const { element, source, rich } = getActiveEditor()
  const id = element?.dataset.editorId
  if (!id || !element || (!source && !rich)) return
  const file = getFileObject(id)
  if (!file) return
  const path = file.path
  const current = () => {
    const active = getActiveEditor()
    const currentFile = getFileObject(id)
    return (
      active.element === element &&
      active.rich === rich &&
      active.source === source &&
      !!currentFile &&
      currentFile.path === path &&
      !savePathCoordinator.isFileReserved(id, path)
    )
  }
  if (!current()) return
  editorSnapshotRegistry.flushForRead(id)
  if (source) return sourceTarget(source, current)
  const apply = rich?.captureMarkdownEdit?.()
  if (!apply) return
  const capture = selectionRequired ? await rich?.markdownSelection?.capture() : undefined
  if (!current() || (selectionRequired && !capture)) return
  return {
    markdown: capture
      ? capture.markdown.slice(
          Math.min(capture.anchor, capture.head),
          Math.max(capture.anchor, capture.head),
        )
      : '',
    apply: (kind, text) => apply(kind, text, current),
  }
}
