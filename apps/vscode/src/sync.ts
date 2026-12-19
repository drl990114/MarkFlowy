import { diff } from '@codemirror/merge'
import { isBoundary, isValidEdit, type Edit, type Snapshot } from './document.ts'
import { tableFormatting } from './table-formatting.ts'

function difference(version: number, text: string, next: string): Edit {
  let start = 0
  let end = text.length
  let nextEnd = next.length
  while (start < end && start < nextEnd && text[start] === next[start]) start++
  while (!isBoundary(text, start) || !isBoundary(next, start)) start--
  while (end > start && nextEnd > start && text[end - 1] === next[nextEnd - 1]) {
    end--
    nextEnd--
  }
  while (!isBoundary(text, end) || !isBoundary(next, nextEnd)) {
    end++
    nextEnd++
  }
  return { type: 'edit', version, start, end, text: next.slice(start, nextEnd) }
}

interface FormattingGap {
  start: number
  end: number
  shift: number
  allowBefore?: boolean
  allowAfter?: boolean
  kind?: 'checked' | 'closingHeading' | 'unmapped'
}

function linePrefix(text: string, at: number) {
  return text.slice(text.lastIndexOf('\n', at - 1) + 1, at)
}

function taskMarker(text: string, at: number) {
  return text[at + 1] === ']' && /^[ \t>]*(?:[-*+]|\d+[.)])[ \t]+\[$/.test(linePrefix(text, at))
}

function orderedMarker(text: string, at: number) {
  const prefix = linePrefix(text, at)
  if (!/^[ \t>]*\d*$/.test(prefix)) return false
  const end = text.indexOf('\n', at)
  return /^[ \t>]*\d+[.)][ \t]/.test(text.slice(at - prefix.length, end < 0 ? text.length : end))
}

function textGap(
  model: string,
  start: number,
  end: number,
  source: string,
  from: number,
  to: number,
): FormattingGap {
  const gap: FormattingGap = { start, end, shift: to - end }
  const shown = model.slice(start, end)
  const raw = source.slice(from, to)
  // A complete omitted line belongs before the next visible paragraph.
  if (raw.endsWith('\n') && (end === 0 || model[end - 1] === '\n')) gap.allowAfter = true
  if (!/[^ \t\r\n]/.test(shown) && !/[^ \t\r\n]/.test(raw)) return gap
  if (shown === 'x' && raw === 'X' && taskMarker(model, start) && taskMarker(source, from)) {
    return { ...gap, kind: 'checked' }
  }
  if (/^[ \t\d]*$/.test(shown + raw) && orderedMarker(model, start) && orderedMarker(source, from))
    return gap
  if (!raw && /^[ \t>]+$/.test(shown) && /^[ \t>]*$/.test(linePrefix(model, start)))
    return { ...gap, allowAfter: true }
  // Capricorn separates adjacent blocks in a quote with an empty quoted line.
  if (!raw && /^\r?\n>[ \t]*$/.test(shown) && /^ {0,3}>/.test(linePrefix(model, start)))
    return { ...gap, allowBefore: true }
  if (
    !shown &&
    /^[ \t]+#+[ \t]*$/.test(raw) &&
    /^ {0,3}#{1,6}[ \t]/.test(linePrefix(source, from)) &&
    (end === model.length || model[end] === '\n' || model[end] === '\r')
  )
    return { ...gap, allowBefore: true, kind: 'closingHeading' }
  // Preserve anything else verbatim, even when the renderer drops content.
  // Only an edit touching this particular span needs to be rejected.
  return { ...gap, kind: 'unmapped' }
}

function formattingGaps(model: string, source: string): FormattingGap[] {
  const gaps: FormattingGap[] = []
  if (model === source) return gaps
  const hasTables = /\|[ \t]*:?-/.test(model) && source.includes('|')
  const modelRows = hasTables ? tableFormatting(model) : []
  const sourceRows = hasTables ? tableFormatting(source) : []
  let modelPos = 0
  let sourcePos = 0

  function matchText(modelEnd: number, sourceEnd: number) {
    const a = model.slice(modelPos, modelEnd)
    const b = source.slice(sourcePos, sourceEnd)
    if (a === b) return
    for (const { fromA, toA, fromB, toB } of diff(a, b, { scanLimit: 2000, timeout: 100 })) {
      gaps.push(
        textGap(
          model,
          modelPos + fromA,
          modelPos + toA,
          source,
          sourcePos + fromB,
          sourcePos + toB,
        ),
      )
    }
  }

  // Preserve anchors in surrounding rows when one row gains or loses cells.
  // Let matchText handle unmatched rows instead of pairing unrelated columns.
  if (modelRows.length === sourceRows.length) {
    for (const [rowIndex, row] of modelRows.entries()) {
      const raw = sourceRows[rowIndex]
      if (
        row.length !== raw.length ||
        row[0].kind !== raw[0].kind ||
        row[0].alignment !== raw[0].alignment
      )
        continue
      for (const [i, part] of row.entries()) {
        const original = raw[i]
        matchText(part.start, original.start)
        modelPos = part.end
        sourcePos = original.end
        if (model.slice(part.start, modelPos) === source.slice(original.start, sourcePos)) continue
        gaps.push({
          start: part.start,
          end: modelPos,
          shift: sourcePos - modelPos,
          allowBefore: part.kind === 'trailing' || part.kind === 'between',
          allowAfter: part.kind === 'leading' || part.kind === 'between',
        })
      }
    }
  }
  matchText(model.length, source.length)
  return gaps
}

// One unacknowledged change per panel. While VS Code applies it, Capricorn
// remains editable. Read the newest revision when the document echo arrives.
export class DocumentSync {
  private base: Snapshot
  private model: string
  private gaps: FormattingGap[] = []
  private pending?: string

  constructor(initial: Snapshot) {
    this.base = initial
    this.model = initial.text
  }

  get waitingForHost() {
    return this.pending !== undefined
  }

  get snapshot() {
    return this.base
  }

  matches(markdown: string) {
    return markdown.replace(/\r?\n/g, this.base.eol) === this.model
  }

  // Always bind the document. The return value tells the UI whether every
  // source difference is understood, not whether other spans are editable.
  bind(markdown: string) {
    this.model = markdown.replace(/\r?\n/g, this.base.eol)
    this.gaps = formattingGaps(this.model, this.base.text)
    return !this.gaps.some((gap) => gap.kind === 'unmapped')
  }

  edit(markdown: string): Edit | 'ambiguous' | undefined {
    if (this.pending !== undefined) return
    const next = markdown.replace(/\r?\n/g, this.base.eol)
    if (next === this.model) return
    const change = difference(this.base.version, this.model, next)
    const { start, end } = change
    let shift = 0
    let following = 0
    let unchecked = false
    for (const gap of this.gaps) {
      // A new paragraph at the end of a heading goes after the hidden hashes.
      if (
        gap.kind === 'closingHeading' &&
        start === gap.start &&
        start === end &&
        change.text.startsWith(this.base.eol)
      ) {
        shift = gap.shift
        following++
        continue
      }
      if (gap.start > end || (gap.start === end && gap.allowBefore)) break
      if (gap.kind === 'checked' && gap.start === start && gap.end === end && change.text === ' ') {
        unchecked = true
        break
      }
      if (gap.end > start || (gap.end === start && !gap.allowAfter)) return 'ambiguous'
      shift = gap.shift
      following++
    }

    change.start += shift
    change.end += shift
    const source = this.base.text
    if (
      source.slice(change.start, change.end) !== (unchecked ? 'X' : this.model.slice(start, end)) ||
      !isValidEdit(change, this.base.version, source)
    )
      return 'ambiguous'

    // Only positions after the patch move. Both sides changed by the same length.
    if (unchecked) this.gaps.splice(following, 1)
    const delta = next.length - this.model.length
    for (let i = following; i < this.gaps.length; i++) {
      this.gaps[i].start += delta
      this.gaps[i].end += delta
    }
    this.model = next
    this.pending = this.gaps.length
      ? source.slice(0, change.start) + change.text + source.slice(change.end)
      : next
    return change
  }

  receive(snapshot: Snapshot, composing: boolean) {
    if (snapshot.version <= this.base.version) return 'ignore'
    const acknowledged = this.pending === snapshot.text
    if (!acknowledged && (this.pending !== undefined || composing)) return 'conflict'
    this.base = snapshot
    this.pending = undefined
    if (acknowledged) return 'acknowledged'
    this.model = snapshot.text
    this.gaps = []
    return 'replace'
  }
}
