import type { CapricornHeading, CapricornHeadingsApi, CapricornRuntimeSession } from './capricornRuntimeAdapter'

type TextNode = { key: string; text: string }
type SourceTextMark = { type: 'markdown-source-text'; data: { derived: true } }
type PrefixEdit = { remove: number; insert: string }
type Point = { key: string; offset?: number; set: (field: 'offset', offset: number) => Point }
type RangePoint = { key: string; offset: number }

interface Selection {
  anchor: Point
  focus: Point
  constructor: { create: (points: { anchor: RangePoint; focus: RangePoint }) => Selection }
  merge: (points: { anchor: Point; focus: Point }) => Selection
}

interface Block {
  key: string
  data: object
  nodes: readonly unknown[]
  getFirstText: () => TextNode | null
  getTexts: () => TextNode[]
  getPath: (key: string) => number[]
  insertText: (path: number[], offset: number, text: string, marks: SourceTextMark[]) => Block
  removeText: (path: number[], offset: number, text: string) => Block
}

interface Controller {
  value: { document: { data: object; nodes: readonly Block[] }; selection: Selection }
  applyOperation: (operation: {
    type: 'set_node'
    path: number[]
    properties: Pick<Block, 'data' | 'nodes'>
    prevProperties: Pick<Block, 'data' | 'nodes'>
  }) => void
  command: (name: 'select' | 'insertTextAtRange', selection: Selection, text?: string, marks?: []) => void
  flush: () => void
  withoutNormalizing: (callback: () => void) => void
}

const prefixToken = /^(\S+?)(?:、[\t ]*|[\t ]+|$)/
// Keep the generated prefix in Markdown source form, like a runtime text edit.
const sourceMarks: SourceTextMark[] = [{ type: 'markdown-source-text', data: { derived: true } }]

function planPrefixEdits(headings: readonly CapricornHeading[], add: boolean) {
  const edits = new Map<string, PrefixEdit>()
  const baseLevel = headings.reduce((minimum, heading) => Math.min(minimum, heading.level), 6)
  const counters = [0, 0, 0, 0, 0, 0, 0]
  const hasNumbering = headings.some((heading) => heading.number !== null)

  for (const heading of headings) {
    const { id, level, number, text, title } = heading
    let remove = number === null ? 0 : text.length - title.length
    let insert = ''
    if (add) {
      counters[level] += 1
      counters.fill(0, level + 1)
      insert = `${counters.slice(baseLevel, level + 1).join('.')}、`
      // Match the runtime's handling of a partially numbered document.
      if (number === null && hasNumbering) {
        const match = prefixToken.exec(text)
        if (match) {
          const segments = match[1].split('.')
          if (segments.length === level - baseLevel + 1 && segments.every((part) => /^\d+$/.test(part))) {
            remove = match[0].length
          }
        }
      }
    }
    if (text.slice(0, remove) !== insert) edits.set(id, { remove, insert })
  }
  return edits
}

function replaceAcrossInlineNodes(controller: Controller, block: Block, first: TextNode, edit: PrefixEdit) {
  let offset = edit.remove
  for (const text of block.getTexts()) {
    if (offset <= text.text.length) {
      const range = controller.value.selection.constructor.create({
        anchor: { key: first.key, offset: 0 },
        focus: { key: text.key, offset },
      })
      controller.command('insertTextAtRange', range, edit.insert, [])
      return
    }
    offset -= text.text.length
  }
}

function applyPrefixEdits(controller: Controller, edits: ReadonlyMap<string, PrefixEdit>) {
  const replacements = new Map<number, Block>()
  const textEdits = new Map<string, PrefixEdit>()
  const inlineEdits: { block: Block; first: TextNode; edit: PrefixEdit }[] = []

  const blocks = controller.value.document.nodes
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const block = blocks[index]
    const edit = edits.get(block.key)
    if (!edit) continue
    const first = block.getFirstText()
    if (!first) continue
    if (edit.remove > first.text.length) {
      inlineEdits.push({ block, first, edit })
      continue
    }
    const path = block.getPath(first.key)
    let updated = edit.remove ? block.removeText(path, 0, first.text.slice(0, edit.remove)) : block
    if (edit.insert) updated = updated.insertText(path, 0, edit.insert, sourceMarks)
    replacements.set(index, updated)
    textEdits.set(first.key, edit)
  }

  controller.withoutNormalizing(() => {
    // Preserve the runtime's inline deletion behavior for prefixes that span nodes.
    for (const { block, first, edit } of inlineEdits) {
      replaceAcrossInlineNodes(controller, block, first, edit)
    }

    const firstChange = replacements.entries().next().value
    if (!firstChange) return
    const { document, selection } = controller.value
    const [index, block] = firstChange
    const before = document.nodes[index]
    // The runtime detects heading changes by their operation path, including
    // during undo/redo. Edit one heading by path and batch the rest at the root.
    controller.applyOperation({
      type: 'set_node',
      path: [index],
      properties: { data: block.data, nodes: block.nodes },
      prevProperties: { data: before.data, nodes: before.nodes },
    })
    replacements.delete(index)
    if (replacements.size) {
      const { data, nodes } = controller.value.document
      controller.applyOperation({
        type: 'set_node',
        path: [],
        properties: { data, nodes: nodes.map((node, position) => replacements.get(position) ?? node) },
        prevProperties: { data, nodes },
      })
    }

    const mapPoint = (point: Point) => {
      const edit = textEdits.get(point.key)
      if (!edit || point.offset === undefined) return point
      const offset = Math.max(0, point.offset - edit.remove) + edit.insert.length
      return offset === point.offset ? point : point.set('offset', offset)
    }
    const anchor = mapPoint(selection.anchor)
    const focus = mapPoint(selection.focus)
    if (anchor !== selection.anchor || focus !== selection.focus) {
      controller.command('select', selection.merge({ anchor, focus }))
    }
  })
}

/** Legacy runtimes need the controller bridge to avoid one edit per heading. */
export function createCapricornHeadingsApi(session: CapricornRuntimeSession): CapricornHeadingsApi {
  const { headings } = session
  if (headings.batchNumbering === true || !session.execute) return headings
  const execute = session.execute as unknown as (apply: (controller: Controller) => void) => void
  const update = (add: boolean) => {
    const { readOnly, mode } = session.getUiState()
    if (mode !== 'preview' && !readOnly && !session.isComposing?.()) {
      execute.call(session, (controller) => {
        controller.flush()
        const edits = planPrefixEdits(headings.getAll(), add)
        if (edits.size) applyPrefixEdits(controller, edits)
      })
    }
    return headings.getNumbering()
  }
  return { ...headings, applyNumbering: () => update(true), removeNumbering: () => update(false) }
}
