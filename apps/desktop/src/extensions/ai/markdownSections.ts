import MarkdownIt from 'markdown-it'

const parser = new MarkdownIt({ html: true })

export interface SelectedMarkdownSection {
  key: string
  title: string
  read: (markdown: string) => string | undefined
}

/** Markdown line maps skip fenced examples and distinguish nested and repeated headings. */
function parseOutline(markdown: string) {
  const tokens = parser.parse(markdown, {})
  const occurrences = new Map<string, number>()
  const headings = tokens.flatMap((token, index) => {
    if (token.type !== 'heading_open' || token.level !== 0 || !token.map) return []
    const title = tokens[index + 1].content.trim()
    const depth = Number(token.tag.slice(1))
    const id = JSON.stringify([depth, title])
    const occurrence = (occurrences.get(id) ?? 0) + 1
    occurrences.set(id, occurrence)
    return [
      {
        id,
        key: JSON.stringify([depth, title, occurrence]),
        title: title + (occurrence > 1 ? ' (' + occurrence + ')' : ''),
        depth,
        line: token.map[0],
      },
    ]
  })
  return { headings, occurrences }
}

type Heading = ReturnType<typeof parseOutline>['headings'][number]

function sectionText(markdown: string, headings: Heading[], start: Heading) {
  const end = headings.find((heading) => heading.line > start.line && heading.depth <= start.depth)
  return markdown
    .split(/\r\n?|\n/)
    .slice(start.line, end?.line)
    .join('\n')
    .trimEnd()
}

// Occurrence numbers can silently transfer to another heading. Keep the outline
// and, only for ambiguous titles, the selected text out of keys and serialized data.
function selectSection(
  { key, title }: Heading,
  outline: string[],
  index: number,
  duplicateText?: string,
): SelectedMarkdownSection {
  return {
    key,
    title,
    read(markdown) {
      const { headings } = parseOutline(markdown)
      if (headings.length !== outline.length || headings.some((h, i) => h.key !== outline[i])) return
      const text = sectionText(markdown, headings, headings[index])
      if (duplicateText === undefined || text === duplicateText) return text
    },
  }
}

export function markdownSections(markdown: string) {
  const { headings, occurrences } = parseOutline(markdown)
  const outline = headings.map(({ key }) => key)
  return headings.map((heading, index) => ({
    key: heading.key,
    title: heading.title,
    depth: heading.depth,
    select: () => selectSection(
      heading,
      outline,
      index,
      occurrences.get(heading.id) === 1 ? undefined : sectionText(markdown, headings, heading),
    ),
  }))
}
