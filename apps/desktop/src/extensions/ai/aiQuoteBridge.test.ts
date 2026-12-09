import { describe, expect, it } from 'vitest'
import { formatQuoteForAiComposer } from './aiQuoteBridge'

describe('AI quote formatting', () => {
  it('formats multi-line selection into a Markdown blockquote with trailing spacing', () => {
    expect(formatQuoteForAiComposer('line 1\n\nline 2', '')).toBe('> line 1\n>\n> line 2\n\n')
  })

  it('includes file name header when provided', () => {
    expect(formatQuoteForAiComposer('hello world', '', 'notes.md')).toBe(
      '> **notes.md**\n> hello world\n\n',
    )
  })

  it('appends cleanly below existing composer draft text', () => {
    expect(formatQuoteForAiComposer('quoted text', 'Please explain:')).toBe(
      'Please explain:\n\n> quoted text\n\n',
    )
  })

  it('returns existing draft unchanged when selection is blank', () => {
    expect(formatQuoteForAiComposer('   \n  ', 'draft')).toBe('draft')
  })
})
