import { editorSnapshotRegistry } from '@/components/EditorArea/editorSnapshotRegistry'
import type { IFile } from '@markflowy/interface'
import { describe, expect, it, vi } from 'vitest'
import { markdownSections } from './markdownSections'

vi.mock('@/helper/files', () => ({ getFileObject: vi.fn() }))
vi.mock('@/stores/useEditorStore', () => ({
  default: { getState: () => ({ activeId: undefined, opened: [] }) },
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
import {
  MAX_EDITOR_CONTEXT_TOKENS,
  addEditorContextReference,
  allocateFairTokenBudgets,
  freezeEditorContexts,
  serializeEditorContexts,
} from './editorContext'

const file = (overrides: Partial<IFile>): IFile => ({
  id: 'file',
  kind: 'file',
  name: 'file.md',
  ...overrides,
})

describe('editor context snapshots', () => {
  it('deduplicates references by normalized path and enforces the eight-file limit', () => {
    const first = { id: 'a', name: 'a.md', path: '/workspace/a.md' }
    expect(addEditorContextReference([first], { ...first, id: 'other' })).toEqual([first])

    const eight = Array.from({ length: 8 }, (_, index) => ({
      id: String(index),
      name: `${index}.md`,
    }))
    expect(addEditorContextReference(eight, { id: '9', name: '9.md' })).toEqual(eight)
  })

  it('uses the latest cached unsaved content before disk', async () => {
    const readFile = async () => ({ code: 'Success', content: 'disk' })
    const result = await freezeEditorContexts(
      [{ id: 'a', name: 'a.md', path: '/a.md' }],
      { getFile: () => file({ id: 'a', path: '/a.md', content: 'unsaved' }), readFile },
    )

    expect(result).toMatchObject({ ok: true, contexts: [{ content: 'unsaved' }] })
  })

  it.each([
    ['missing', undefined, 'Success'],
    ['binary', file({ content: undefined, path: '/a' }), 'Binary'],
    ['unreadable', file({ content: undefined, path: '/a' }), 'PermissionDenied'],
  ] as const)('blocks the batch when a file is %s', async (code, current, resultCode) => {
    const result = await freezeEditorContexts(
      [{ id: 'a', name: 'a.md', path: '/a' }],
      {
        getFile: () => current,
        readFile: async () => ({ code: resultCode, content: '' }),
      },
    )
    expect(result).toEqual({
      ok: false,
      failures: [{ id: 'a', name: 'a.md', path: '/a', code }],
    })
  })

  it('blocks a deleted on-disk file even when an unsaved cache snapshot exists', async () => {
    const result = await freezeEditorContexts(
      [{ id: 'a', name: 'a.md', path: '/a' }],
      {
        getFile: () => file({ id: 'a', path: '/a', content: 'unsaved' }),
        readFile: async () => ({ code: 'NotFound', content: '' }),
      },
    )
    expect(result).toMatchObject({ ok: false, failures: [{ code: 'unreadable' }] })
  })

  it('allocates the total budget fairly without penalizing small files', () => {
    expect(allocateFairTokenBudgets([1_000, 4_000, 4_000], 8_000)).toEqual([
      1_000, 3_500, 3_500,
    ])
    expect(allocateFairTokenBudgets([9, 9], 1)).toEqual([1, 0])
  })

  it('caps each file at 4k and all files at 8k with explicit truncation markers', async () => {
    const files = new Map([
      ['a', file({ id: 'a', name: 'a.md', content: '你'.repeat(6_000) })],
      ['b', file({ id: 'b', name: 'b.md', content: '你'.repeat(6_000) })],
      ['c', file({ id: 'c', name: 'c.md', content: '你'.repeat(6_000) })],
    ])
    const result = await freezeEditorContexts(
      [...files.values()].map(({ id, name }) => ({ id, name })),
      {
        getFile: (id) => files.get(id),
        readFile: async () => ({ code: 'Success', content: '' }),
      },
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.contexts.reduce((sum, context) => sum + context.tokenCount, 0)).toBe(
      MAX_EDITOR_CONTEXT_TOKENS,
    )
    expect(result.contexts.every((context) => context.truncated)).toBe(true)
    expect(serializeEditorContexts('question', result.contexts)).toContain(
      '[Context truncated at the token budget]',
    )
  })
})

it('reads staged edits and blocks unfinished composition before attaching any text', async () => {
  let pending = true
  let composing = true
  const unregister = editorSnapshotRegistry.register('dirty', 'editor', {
    canRead: () => !composing,
    isVisible: () => true,
    hasPending: () => pending,
    flush: () => {
      pending = false
      return true
    },
    onSyncDemandChanged: vi.fn(),
  })
  try {
    const ref = { id: 'dirty', name: 'note.md', path: '/private/me/note.md' }
    const read = () =>
      freezeEditorContexts([ref], {
        getFile: () => file({ ...ref, content: pending ? 'old' : 'fresh' }),
        readFile: async () => ({ code: 'Success', content: 'disk' }),
      })
    expect((await read()).ok).toBe(false)
    composing = false
    const result = await read()
    expect(result).toMatchObject({ ok: true, contexts: [{ content: 'fresh' }] })
    if (result.ok) expect(serializeEditorContexts('', result.contexts)).not.toContain('/private')
  } finally {
    unregister()
  }
})

it('selects a chapter including subsections, ignores fenced headings, and fails closed on removal', async () => {
  const text =
    '# Start\n' +
    'x'.repeat(18000) +
    '\n## Plan\ntext\n~~~\n# fake\n~~~\n### Next\nmore\n## Plan\nend'
  const sections = markdownSections(text)
  expect(sections.map((s) => s.title)).toEqual(['Start', 'Plan', 'Next', 'Plan (2)'])
  const ref = { id: 'a', name: 'a.md', section: sections[1].select() }
  const read = (content: string) =>
    freezeEditorContexts([ref], {
      getFile: () => file({ ...ref, content }),
      readFile: vi.fn(),
    })
  expect(await read(text)).toMatchObject({
    ok: true,
    contexts: [{ truncated: false, content: '## Plan\ntext\n~~~\n# fake\n~~~\n### Next\nmore' }],
  })
  expect(await read('# Changed')).toMatchObject({
    ok: false,
    failures: [{ code: 'section-missing' }],
  })
})

describe('selected section identity at submit time', () => {
  const repeated = '## Plan\nPUBLIC_A\n## Plan\nPRIVATE_B'
  const unique = '## Plan\nPUBLIC_A\n## Other\nPRIVATE_B'

  function read(original: string, content: string, index = 0) {
    const section = markdownSections(original)[index].select()
    return freezeEditorContexts([{ id: 'file', name: 'file.md', section }], {
      getFile: () => file({ content }),
      readFile: vi.fn(),
    })
  }

  it.each([
    ['renamed first occurrence', repeated, '## Renamed\nPUBLIC_A\n## Plan\nPRIVATE_B'],
    ['removed first occurrence', repeated, '## Plan\nPRIVATE_B'],
    ['inserted duplicate', unique, '## Plan\nPRIVATE_B\n' + unique],
    ['swapped duplicates', repeated, '## Plan\nPRIVATE_B\n## Plan\nPUBLIC_A'],
    ['reordered headings', unique, '## Other\nPRIVATE_B\n## Plan\nPUBLIC_A'],
    ['edited duplicate', repeated, '## Plan\nEdited\n## Plan\nPRIVATE_B'],
    ['removed boundary', unique, '## Plan\nPUBLIC_A\nPRIVATE_B'],
    ['demoted boundary', unique, '## Plan\nPUBLIC_A\n### Other\nPRIVATE_B'],
  ])('requires reselection after a structural or ambiguous edit (%s)', async (_, before, after) => {
    const result = await read(before, after)
    expect(result).toMatchObject({ ok: false, failures: [{ code: 'section-missing' }] })
    expect(JSON.stringify(result)).not.toContain('PRIVATE_B')
  })

  it('accepts fresh unsaved edits within unique headings without relying on line numbers', async () => {
    const current = 'intro\r\n\r\n## Plan\r\nUpdated\r\nmore\r\n## Other\r\nPRIVATE_B'
    const result = await read(unique, current)
    expect(result).toMatchObject({ ok: true, contexts: [{ content: '## Plan\nUpdated\nmore' }] })
    expect(JSON.stringify(result)).not.toContain('PRIVATE_B')
  })

  it('accepts an unchanged second occurrence without exposing the other section', async () => {
    expect(JSON.stringify(markdownSections(repeated)[1].select())).not.toContain('PRIVATE_B')
    const result = await read(repeated, repeated, 1)
    expect(result).toMatchObject({ ok: true, contexts: [{ content: '## Plan\nPRIVATE_B' }] })
    expect(JSON.stringify(result)).not.toContain('PUBLIC_A')
  })
})
