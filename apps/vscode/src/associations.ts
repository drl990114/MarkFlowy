import { posix } from 'node:path'

export const visualEditor = 'markflowy.editor'
export const textEditor = 'default'
export const markdownExtensions = ['md', 'markdown']
export type EditorId = typeof visualEditor | typeof textEditor
export type Associations = Record<string, string>
export interface RuleChange {
  pattern: string
  before: string | undefined
  after: string | undefined
}

export function isMarkdown(path: string) {
  return /\.(md|markdown)$/i.test(path)
}

// Workbench matches patterns with a slash against scheme + URI.path. Other
// patterns are matched against the basename, regardless of directory.
export function literalPattern(path: string) {
  return !/[?*[\]{}\\\r\n]/.test(path)
}

export function folderPatterns(path: string, relative?: string) {
  const prefix =
    relative === undefined
      ? 'file:' + path.replace(/\/$/, '')
      : relative && relative !== '.'
        ? '**/' + relative
        : ''
  if (!literalPattern(relative ?? path)) return []
  return markdownExtensions.map((extension) => posix.join(prefix, '**', '*.' + extension))
}

export function customPatterns(input: string) {
  const pattern = input.trim()
  if (!pattern || /[\r\n\\]/.test(pattern)) return []
  const pair = '.{md,markdown}'
  const base = pattern.toLowerCase().endsWith(pair) ? pattern.slice(0, -pair.length) : undefined
  if (base !== undefined) return markdownExtensions.map((ext) => base + '.' + ext)
  return isMarkdown(pattern) ? [pattern] : []
}

export function planRules(rules: Associations, patterns: string[], after?: EditorId): RuleChange[] {
  return [...new Set(patterns)]
    .map((pattern) => ({ pattern, before: rules[pattern], after }))
    .filter(({ before }) => before !== after)
}

// Compare only the keys shown to the user. A concurrent edit to a different
// association must survive both applying the preview and undoing it.
export function applyRules(rules: Associations, changes: RuleChange[], undo = false) {
  const result = { ...rules }
  for (const { pattern, before, after } of changes) {
    if (rules[pattern] !== (undo ? after : before)) return undefined
    const value = undo ? before : after
    if (value === undefined) delete result[pattern]
    else result[pattern] = value
  }
  return result
}
