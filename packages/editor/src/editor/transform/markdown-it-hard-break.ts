import type MarkdownIt from 'markdown-it'
import { isSpace } from 'markdown-it/lib/common/utils.mjs'
import type StateInline from 'markdown-it/lib/rules_inline/state_inline.mjs'

const LINE_FEED = '\n'

/**
 * markdown-it drops the source of a hard line break: two or more spaces, or a
 * backslash, before the line ending. The editor keeps inline Markdown as source
 * text, so store that source on the token.
 */
function hardBreakRule(state: StateInline, silent: boolean): boolean {
  const { src, pos, posMax } = state
  let markup = ''
  let next = pos

  if (src[pos] === '\\' && pos + 1 < posMax && src[pos + 1] === LINE_FEED) {
    markup = '\\'
    next = pos + 2
  } else if (src[pos] === LINE_FEED) {
    // The text rule has already moved the spaces into the pending text.
    markup = / {2,}$/.exec(state.pending)?.[0] ?? ''
    next = pos + 1
    if (!markup) return false
  } else {
    return false
  }

  if (!silent) {
    if (markup !== '\\') {
      state.pending = state.pending.slice(0, -markup.length)
    }
    const token = state.push('hardbreak', 'br', 0)
    token.markup = markup
    token.content = markup + LINE_FEED
  }

  // Leading spaces of the next line are not part of the content.
  while (next < posMax && isSpace(src.charCodeAt(next))) next++

  state.pos = next
  return true
}

export default function MarkdownItHardBreak(md: MarkdownIt) {
  md.inline.ruler.before('newline', 'hard_break_source', hardBreakRule)
}
