import { afterEach, describe, expect, it, vi } from 'vitest'
import { getCapricornActiveHeadingId, getCapricornSelectionHeadingId } from './capricornHeadingViewport'
import type { CapricornHeading, CapricornRuntimeSession } from './capricornRuntimeAdapter'

function heading(id: string): CapricornHeading {
  return { id, level: 1, number: null, text: id, title: id }
}

function createSession(paths: Record<string, readonly number[]>, focus: string | null) {
  const getPath = vi.fn((key: string) => paths[key])
  const controller = {
    view: { getPath },
    value: { selection: focus ? { focus: { key: focus } } : null, document: { getPath } },
  }
  const session = {
    query: (read: (value: typeof controller) => unknown) => read(controller),
  } as unknown as CapricornRuntimeSession
  return { session, getPath }
}

describe('Capricorn viewport heading lookup', () => {
  afterEach(() => document.body.replaceChildren())

  function mount(count: number) {
    const container = document.createElement('div')
    container.dataset.capContent = ''
    const editor = document.createElement('div')
    editor.dataset.capEditable = ''
    editor.dataset.capKey = 'root'
    document.body.append(container)
    container.append(editor)
    const paths: Record<string, number[]> = {}
    const headings: CapricornHeading[] = []
    const read = vi.fn((index: number) => new DOMRect(0, index * 10, 200, 10))
    editor.append(document.createElement('div'))
    for (let index = 0; index < count; index++) {
      const block = document.createElement('div')
      const id = String(index)
      block.dataset.capKey = id
      block.getBoundingClientRect = () => read(index)
      editor.append(block)
      paths[id] = [index]
      if (index % 2 === 0) headings.push(heading(id))
    }
    editor.append(document.createElement('div'))
    const { session } = createSession(paths, null)
    const active = (top: number) => {
      container.getBoundingClientRect = () => new DOMRect(0, top - 16, 200, 100)
      return getCapricornActiveHeadingId(session, container, headings, container)
    }
    return { active, editor, read, paths }
  }

  it('finds the first intersecting block between spacers with logarithmic layout reads', () => {
    const { active, read } = mount(512)
    for (const top of [-1, 0, 20, 21, 4500, 4501, 5100, 5120, 9000]) {
      read.mockClear()
      const index = Math.min(511, Math.max(0, Math.ceil(top / 10) - 1))
      expect(active(top)).toBe(String(index - index % 2))
      expect(read.mock.calls.length).toBeLessThanOrEqual(index === 511 ? 10 : 9)
    }
  })

  it('keeps logarithmic reads past a folded last block', () => {
    const { active, read } = mount(512)
    read.mockImplementation((index) => index === 511 ? new DOMRect() : new DOMRect(0, index * 10, 200, 10))
    expect(active(5120)).toBe('510')
    expect(read.mock.calls.length).toBeLessThanOrEqual(10)
  })

  it('does not rescan a resolved prefix when the remaining range contains hidden blocks', () => {
    const { active, read } = mount(512)
    read.mockImplementation((index) => index >= 504 ? new DOMRect() : new DOMRect(0, index * 10, 200, 10))
    expect(active(5120)).toBe('502')
    expect(read.mock.calls.length).toBeLessThanOrEqual(16)
  })

  it('matches a linear scan at every boundary across combinations of collapsed blocks', () => {
    const { active, read } = mount(6)
    for (let mask = 0; mask < 64; mask++) {
      const visible = [0, 1, 2, 3, 4, 5].filter((index) => mask & (1 << index))
      read.mockImplementation((index) => visible.includes(index)
        ? new DOMRect(0, index * 10, 200, 10)
        : new DOMRect())
      for (const top of [-1, 10, 11, 20, 21, 30, 31, 40, 41, 50, 51, 60, 61]) {
        const anchor = visible.find((index) => (index + 1) * 10 >= top) ?? visible.at(-1)
        const expected = anchor === undefined ? null : String(anchor - anchor % 2)
        expect(active(top), `visible mask ${mask}, top ${top}`).toBe(expected)
      }
    }
  })

  it('ignores a collapsed tail and reports no anchor for an entirely hidden document', () => {
    const { active, editor } = mount(3)
    editor.children[3].getBoundingClientRect = () => new DOMRect()
    expect(active(21)).toBe('0')
    for (const child of editor.children) child.getBoundingClientRect = () => new DOMRect()
    expect(active(21)).toBeNull()
  })

  it('skips internal spacers and waits for a valid block when keys disappear', () => {
    const { active, editor, paths } = mount(5)
    editor.children[3].removeAttribute('data-cap-key')
    expect(active(21)).toBe('2')
    delete paths['3']
    expect(active(21)).toBeNull()
    editor.replaceChildren(document.createElement('div'))
    expect(active(21)).toBeNull()
  })
})

describe('Capricorn selection heading lookup', () => {
  it.each([
    { label: 'no selection', focus: null, path: [], expected: null },
    { label: 'intro before the first heading', focus: 'focus', path: [0, 0], expected: null },
    { label: 'heading text', focus: 'focus', path: [1, 0], expected: 'first' },
    { label: 'nested table text', focus: 'focus', path: [4, 2, 1, 0], expected: 'first' },
    { label: 'atomic block edge', focus: 'focus', path: [5], expected: 'second' },
    { label: 'deleted focus', focus: 'missing', path: [9, 0], expected: null },
    { label: 'document edge', focus: 'focus', path: [], expected: null },
  ])('resolves $label from the current model', ({ focus, path, expected }) => {
    const { session } = createSession({ first: [1], second: [5], focus: path }, focus)
    expect(getCapricornSelectionHeadingId(session, [heading('first'), heading('second')])).toBe(expected)
  })

  it('waits for a fresh heading snapshot when a searched heading has been removed', () => {
    const { session } = createSession({ first: [1], focus: [6, 0] }, 'focus')
    expect(getCapricornSelectionHeadingId(session, [heading('first'), heading('removed')])).toBeNull()
  })

  it('uses a logarithmic number of indexed path lookups for a large cached outline', () => {
    const headings = Array.from({ length: 4096 }, (_, index) => heading(`heading-${index}`))
    const paths = Object.fromEntries(headings.map(({ id }, index) => [id, [index * 2 + 1]]))
    const { session, getPath } = createSession({ ...paths, focus: [4096, 1, 0] }, 'focus')
    expect(getCapricornSelectionHeadingId(session, headings)).toBe('heading-2047')
    expect(getPath.mock.calls.length).toBeLessThanOrEqual(14)
  })

  it('returns no heading when the runtime query bridge or outline is unavailable', () => {
    const { session, getPath } = createSession({}, null)
    expect(getCapricornSelectionHeadingId(session, [])).toBeNull()
    expect(getPath).not.toHaveBeenCalled()
    expect(getCapricornSelectionHeadingId({} as CapricornRuntimeSession, [heading('first')])).toBeNull()
  })
})
