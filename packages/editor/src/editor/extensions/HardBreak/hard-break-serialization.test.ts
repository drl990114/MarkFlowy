import { describe, expect, it } from 'vitest'

import { createWysiwygDelegate } from '../../components/WysiwygEditor/delegate'

function parseAndSerialize(markdown: string) {
  const delegate = createWysiwygDelegate()

  try {
    const doc = delegate.stringToDoc(markdown)
    return { markdown: delegate.docToString(doc), text: doc.textContent }
  } finally {
    delegate.manager.destroy()
  }
}

describe('hard line break markdown serialization', () => {
  it.each([
    { name: 'two trailing spaces', markdown: 'Name: Ann  \nCity: Rome  \nAge: 30' },
    { name: 'more than two trailing spaces', markdown: 'one    \ntwo' },
    { name: 'a trailing backslash', markdown: 'one\\\ntwo\\\nthree' },
    { name: 'inline marks around the break', markdown: '**one  \ntwo** and *three\\\nfour*' },
    { name: 'inline HTML before the break', markdown: '<kbd>Ctrl</kbd>  \nnext line' },
    { name: 'images on both sides', markdown: '![a](a.png)  \n![b](b.png)\\\nend' },
    { name: 'a blockquote', markdown: '> one  \n> two' },
    { name: 'text after the paragraph', markdown: 'one  \ntwo\n\nthree' },
  ])('keeps every line with $name', ({ markdown }) => {
    expect(parseAndSerialize(markdown).markdown).toBe(markdown)
  })

  it('keeps the second line of a list item', () => {
    expect(parseAndSerialize('- one  \n  two\n- three').text).toBe('one  \ntwothree')
  })

  it('drops the indentation of the next line, as for a soft line break', () => {
    expect(parseAndSerialize('one  \n   two').markdown).toBe('one  \ntwo')
    expect(parseAndSerialize('one\\\n   two').markdown).toBe('one\\\ntwo')
    expect(parseAndSerialize('one\n   two').markdown).toBe('one\ntwo')
  })

  it('does not treat trailing spaces or a backslash at the end of a paragraph as a break', () => {
    expect(parseAndSerialize('one  \n\ntwo').markdown).toBe('one\n\ntwo')
    expect(parseAndSerialize('one\\\n\ntwo').markdown).toBe('one\\\n\ntwo')
  })
})
