import { parser, Table } from '@lezer/markdown'

const tableParser = parser.configure(Table)

export interface TableSpacing {
  start: number
  end: number
  kind: 'leading' | 'between' | 'trailing' | 'divider'
  alignment?: string
}

// Give each piece of table formatting a stable position, independent of how
// often the same cell content occurs. Leave the actual cell text out of it.
export function tableFormatting(text: string): TableSpacing[][] {
  const lines = text.split('\n')
  const trimmed = lines.map((line) => line.trimEnd())
  const rows: TableSpacing[][] = []
  // Lezer expects LF and no trailing padding after a closing pipe. Walk the
  // lines in document order to recover original UTF-16 offsets, including CRLF.
  let line = 0
  let parsed = 0
  let original = 0
  tableParser.parse(trimmed.join('\n')).iterate({
    enter(ref) {
      const { name, from, to } = ref
      if (name !== 'TableHeader' && name !== 'TableRow' && name !== 'TableDelimiter') return
      while (parsed + trimmed[line].length < from) {
        parsed += trimmed[line].length + 1
        original += lines[line].length + 1
        line++
      }
      const offset = original - parsed
      const start = from + offset
      const end = to + offset
      if (name === 'TableDelimiter') {
        const alignment = text
          .slice(start, end)
          .replace(/[ \t]/g, '')
          .replace(/^\||\|$/g, '')
          .replace(/-+/g, '-')
        rows.push([{ start, end, kind: 'divider', alignment }])
        return false
      }

      // Use the parsed pipes so escaped pipes stay part of the content. The
      // two outer pipes are optional. Consecutive pipes bound an empty cell.
      const pipes = ref.node.getChildren('TableDelimiter').map((pipe) => pipe.from + offset)
      if (pipes[0] !== start) pipes.unshift(start - 1)
      if (pipes.at(-1) !== end - 1) pipes.push(end)
      const spacing: TableSpacing[] = []
      let previous = start
      for (let i = 1; i < pipes.length; i++) {
        const left = pipes[i - 1] + 1
        let first = left
        let last = pipes[i]
        while (first < last && /[ \t]/.test(text[first])) first++
        while (last > first && /[ \t]/.test(text[last - 1])) last--
        // Capricorn places the caret between the two spaces in an empty cell.
        if (first === last && first > left) {
          first = left + 1
          last = first
        }
        spacing.push({ start: previous, end: first, kind: i === 1 ? 'leading' : 'between' })
        previous = last
      }
      spacing.push({ start: previous, end, kind: 'trailing' })
      rows.push(spacing)
      // Individual pipes also use the TableDelimiter node name.
      return false
    },
  })
  return rows
}
