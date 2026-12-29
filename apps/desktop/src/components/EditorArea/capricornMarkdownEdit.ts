import type { CapricornRuntimeSession } from './capricornRuntimeAdapter'
import { createCapricornResumeApi } from './capricornResume'

export type MarkdownEdit = 'replace' | 'below' | 'caret' | 'append'

type ApplyMarkdownEdit = (
  kind: MarkdownEdit,
  text: string,
  isCurrent: () => boolean,
) => Promise<boolean>

export interface CapricornMarkdownEditsApi {
  canInsertBlock: () => boolean
  insertBlock: (kind: 'code' | 'math', source: string, isCurrent: () => boolean) => Promise<boolean>
  capture: () => ApplyMarkdownEdit | undefined
}

export function createMarkdownEdit(
  session: CapricornRuntimeSession,
  active: () => boolean,
): () => ApplyMarkdownEdit | undefined {
  const edits = session.markdownEdits
  if (!edits) return createLegacyMarkdownEdit(session, active)
  return () => {
    if (!active()) return
    const apply = edits.capture()
    if (!apply) return
    return async (kind, text, isCurrent) =>
      active() && isCurrent() && apply(kind, text, () => active() && isCurrent())
  }
}

// Compatibility bridge for legacy sessions without session.markdownEdits.
interface Block {
  type?: string
  key: string
  nodes: Block[]
  text: string
  getTexts: () => Block[]
  getPath: (key: string) => number[] | null
  merge: (properties: { nodes: Block[] }) => Block
}
interface Controller {
  value: { document: Block }
  serializer: { markdownToValue: (markdown: string) => Promise<{ document: Block }> }
}

// Keep the runtime's immutable document identity and logical selection across
// the dialog. Parsing is asynchronous, so validate again before moving the caret.
function createLegacyMarkdownEdit(session: CapricornRuntimeSession, active: () => boolean) {
  const resume = createCapricornResumeApi(session)
  const query = session.query as unknown as
    | (<T>(read: (controller: Controller) => T) => T)
    | undefined
  const writable = () => {
    if (!active() || session.isComposing?.()) return false
    const state = session.getUiState()
    return !state.readOnly && state.mode !== 'preview'
  }
  return () => {
    if (!query || !session.execute || !writable()) return
    const read = () => query.call(session, (controller) => controller) as Controller
    const document = read().value.document
    const range = resume.capture()
    return async (kind: MarkdownEdit, text: string, isCurrent: () => boolean) => {
      if (!text.trim() || !isCurrent() || !writable()) return false
      const separate = kind === 'below' || kind === 'append'
      const { serializer } = read()
      const [fragment, blank] = await Promise.all([
        serializer.markdownToValue(text),
        separate ? serializer.markdownToValue('') : undefined,
      ])
      if (
        !isCurrent() ||
        !writable() ||
        read().value.document !== document ||
        !fragment.document.nodes.length
      )
        return false
      if (
        kind !== 'append' &&
        (range?.kind !== 'capricorn' || JSON.stringify(resume.capture()) !== JSON.stringify(range))
      )
        return false
      let inserted = fragment.document
      // Replacing the entire text of a heading or list item with a plain
      // paragraph would convert its block type. Keep the original container.
      if (
        kind === 'replace' &&
        range?.kind === 'capricorn' &&
        range.anchor.path[0] === range.focus.path[0] &&
        inserted.nodes.length === 1 &&
        inserted.nodes[0].type === 'paragraph'
      ) {
        const original = document.nodes[range.anchor.path[0]]
        if (
          original &&
          original.type !== 'paragraph' &&
          range.anchor.path.length === 2 &&
          range.focus.path.length === 2
        ) {
          inserted = inserted.merge({ nodes: [original.merge({ nodes: inserted.nodes[0].nodes })] })
        }
      }
      if (separate && blank) {
        const index =
          kind === 'below' && range?.kind === 'capricorn'
            ? Math.max(range.anchor.path[0], range.focus.path[0])
            : document.nodes.length - 1
        const block = document.nodes[index]
        const last = block?.getTexts().at(-1)
        const path = last && document.getPath(last.key)
        if (!last || !path || path.length !== 2) return false
        const point = { path, offset: last.text.length }
        if (!resume.restore({ kind: 'capricorn', anchor: point, focus: point })) return false
        if (block.text || block.type !== 'paragraph') {
          inserted = inserted.merge({ nodes: [...blank.document.nodes, ...inserted.nodes] })
        }
      } else if (kind === 'caret' && range?.kind === 'capricorn') {
        if (!resume.restore({ ...range, anchor: range.focus })) return false
      }
      session.commands.pushUndoStop?.()
      session.execute!('insertFragment', inserted)
      session.commands.pushUndoStop?.()
      return read().value.document !== document
    }
  }
}
