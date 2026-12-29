import { describe, expect, it, vi } from 'vitest'
import {
  createCapricornMarkdownSelectionApi,
  type CapricornMarkdownSelectionApi,
} from './capricornMarkdownSelection'
import type { CapricornRuntimeSession } from './capricornRuntimeAdapter'

function createFixture() {
  let source = 'same😀\r\nsame😀'
  const canonical = source.replace(/\r\n/g, '\n')
  const json = (text: string) => ({ nodes: [{ leaves: [{ text }] }, { type: 'untouched' }] })
  const documentJson = json(canonical)
  const selection = {
    anchor: { path: [0], offset: canonical.length },
    focus: { path: [0], offset: canonical.lastIndexOf('same') },
  }
  let current = true
  const snapshot = vi.fn<CapricornMarkdownSelectionApi['snapshot']>(() => ({
    selection,
    documentJson,
    isCurrent: () => current,
    serialize: async (probe) => probe.nodes![0].leaves![0].text,
    async parse(markdown) {
      const serialized = markdown.replace(/\r\n/g, '\n')
      return { documentJson: json(serialized), serialized }
    },
  }))
  const query = vi.fn(() => {
    throw new Error('Unexpected controller query')
  })
  const session = {
    query,
    getMarkdown: () => canonical,
    markdownSelection: { snapshot },
  } as unknown as CapricornRuntimeSession
  return {
    api: createCapricornMarkdownSelectionApi(session, () => source),
    query,
    documentJson,
    snapshot,
    source,
    selection,
    offsets: { anchor: source.length, head: source.lastIndexOf('same') },
    changeSource: () => {
      source = canonical
    },
    invalidate: () => {
      current = false
    },
  }
}

describe('Markdown selection snapshot bridge', () => {
  it('preserves the second backward range across CRLF and UTF-16 without querying a controller', async () => {
    const { api, source, offsets, selection, query } = createFixture()
    expect(await api.capture()).toEqual({ markdown: source, ...offsets })
    expect(await api.resolve(source, offsets)).toEqual({ kind: 'capricorn', ...selection })
    expect(query).not.toHaveBeenCalled()
  })

  it('never retries a missing snapshot through a private query', async () => {
    const { api, source, offsets, snapshot, query } = createFixture()
    snapshot.mockReturnValue(null)
    expect(await api.capture()).toBeUndefined()
    expect(await api.resolve(source, offsets)).toBeUndefined()
    expect(query).not.toHaveBeenCalled()
  })

  it('shares unchanged branches and isolates each marker in a range', async () => {
    const { api, source, offsets, documentJson, snapshot } = createFixture()
    const saved = snapshot()!
    const serialize = vi.fn(saved.serialize)
    snapshot.mockReturnValue({ ...saved, serialize })
    expect(await api.capture()).toEqual({ markdown: source, ...offsets })
    const [anchor, head] = serialize.mock.calls.map(([probe]) => probe)
    expect(anchor.nodes![1]).toBe(documentJson.nodes[1])
    expect(head.nodes![1]).toBe(documentJson.nodes[1])
    expect(anchor.nodes![0].leaves![0]).not.toBe(head.nodes![0].leaves![0])
    expect(documentJson.nodes[0].leaves![0].text).toBe(source.replace(/\r\n/g, '\n'))
  })

  it.each(['changeSource', 'invalidate'] as const)(
    'rejects pending probes on %s',
    async (change) => {
      const fixture = createFixture()
      const capture = fixture.api.capture()
      const resolve = fixture.api.resolve(fixture.source, fixture.offsets)
      fixture[change]()
      expect(await capture).toBeUndefined()
      expect(await resolve).toBeUndefined()
      expect(fixture.query).not.toHaveBeenCalled()
    },
  )
})
