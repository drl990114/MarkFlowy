/** Index version sections without including the heading or any adjacent version. */
export function parseUpdateLog(markdown) {
  const entries = new Map()
  const sections = markdown.replaceAll('\r\n', '\n').split(/^## /m)
  for (const section of sections.slice(1)) {
    const [heading, ...lines] = section.split('\n')
    const tag = heading.trim()
    if (!/^v\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(tag)) continue
    if (entries.has(tag)) throw new Error('Duplicate UPDATE_LOG.md section for ' + tag)
    entries.set(tag, lines.join('\n').trim())
  }
  return entries
}
