import type { ExportedMessageRepository, ThreadMessageLike } from '@assistant-ui/react'
import { ExportedMessageRepository as MessageRepository } from '@assistant-ui/react'
import { describe, expect, it, vi } from 'vitest'
import {
  ASK_HISTORY_MAX_SESSIONS,
  LEGACY_AI_STORAGE_KEY,
  TauriAskThreadHistoryAdapter,
  exportAskHistoryMarkdown,
  getAskWorkspaceKey,
  migrateLegacyAskStorage,
  parseLegacyAskStorage,
  pruneAskHistory,
  type AskHistoryStore,
  type AskWorkspaceSessionsState,
} from './askHistory'

class MemoryStore implements AskHistoryStore {
  data = new Map<string, unknown>()
  async get(key: string) { return structuredClone(this.data.get(key)) }
  async compareAndSet(key: string, expected: number, state: AskWorkspaceSessionsState) {
    const previous = this.data.get(key) as { revision?: number } | undefined
    if ((previous?.revision ?? 0) !== expected) return false
    this.data.set(key, structuredClone({ ...state, revision: expected + 1 }))
    return true
  }
}

const makeRepository = (count: number) => {
  const messages: ThreadMessageLike[] = Array.from({ length: count }, (_, index) => ({
    id: `m-${index}`,
    role: index % 2 === 0 ? 'user' as const : 'assistant' as const,
    content: `message ${index}`,
    createdAt: new Date(index),
  }))
  return MessageRepository.fromArray(messages)
}

function userMessage(id: string) {
  return MessageRepository.fromArray([
    { id, role: 'user', content: id, createdAt: new Date(Date.now() + 10) },
  ]).messages[0]
}

describe('Ask thread history', () => {
  it('normalizes workspace paths and keeps no-workspace separate', () => {
    expect(getAskWorkspaceKey('/workspace/')).toBe('/workspace')
    expect(getAskWorkspaceKey('C:\\Workspace\\')).toBe('c:/workspace')
    expect(getAskWorkspaceKey()).toContain('temporary')
  })

  it('isolates workspaces and restores dates through Tauri storage', async () => {
    const store = new MemoryStore()
    const a = new TauriAskThreadHistoryAdapter('/a', store)
    const b = new TauriAskThreadHistoryAdapter('/b', store)
    const item = makeRepository(1).messages[0]
    await a.append(item)

    expect((await a.load()).messages[0].message.createdAt).toBeInstanceOf(Date)
    expect((await b.load()).messages).toEqual([])
    await a.clear()
    expect((await a.load()).messages).toEqual([])
  })

  it('does not let a cancelled pre-clear run repopulate a new conversation', async () => {
    const store = new MemoryStore()
    const history = new TauriAskThreadHistoryAdapter('/workspace', store)
    const oldItem = makeRepository(1).messages[0]
    await history.clear()
    await history.append(oldItem)
    expect((await history.load()).messages).toEqual([])
  })

  it('writes to each window’s selected session without overwriting another window’s history', async () => {
    const store = new MemoryStore()
    const first = new TauriAskThreadHistoryAdapter('/workspace', store)
    const second = new TauriAskThreadHistoryAdapter('/workspace', store)
    await first.append(userMessage('original'))
    await second.load()
    const original = second.getSnapshot().activeSessionId
    const { session } = await first.createSession()
    await first.append(userMessage('new chat'))
    await second.append(userMessage('old chat follow-up'))

    expect(second.getSnapshot().activeSessionId).toBe(original)
    expect((await first.listSessions()).activeSessionId).toBe(session.id)
    const reopened = new TauriAskThreadHistoryAdapter('/workspace', store)
    expect(
      (await reopened.switchSession(original))?.repository.messages.map(
        ({ message }) => message.id,
      ),
    ).toEqual(['original', 'old chat follow-up'])
    expect(
      (await reopened.switchSession(session.id))?.repository.messages.map(
        ({ message }) => message.id,
      ),
    ).toEqual(['new chat'])
  })

  it('serializes overlapping updates and keeps both new drafts across windows', async () => {
    const store = new MemoryStore()
    const first = new TauriAskThreadHistoryAdapter('/workspace', store)
    const second = new TauriAskThreadHistoryAdapter('/workspace', store)
    await Promise.all([first.load(), second.load()])
    await Promise.all([first.createSession(), second.createSession()])
    await Promise.all([first.append(userMessage('one')), second.append(userMessage('two'))])
    const reopened = new TauriAskThreadHistoryAdapter('/workspace', store)
    expect((await reopened.listSessions()).sessions.map(({ title }) => title).sort()).toEqual([
      'one',
      'two',
    ])
  })

  it('does not revive a remotely deleted conversation or redirect a new message to its neighbor', async () => {
    const store = new MemoryStore()
    const first = new TauriAskThreadHistoryAdapter('/workspace', store)
    const second = new TauriAskThreadHistoryAdapter('/workspace', store)
    await first.append(userMessage('removed'))
    await second.load()
    const removed = second.getSnapshot().activeSessionId
    await first.createSession()
    await first.append(userMessage('neighbor'))
    await first.deleteSession(removed)
    await second.append(userMessage('next question'))
    const reopened = new TauriAskThreadHistoryAdapter('/workspace', store)
    const { sessions } = await reopened.listSessions()
    expect(sessions.map(({ title }) => title).sort()).toEqual(['neighbor', 'next question'])
    expect(sessions.every((session) => session.messageCount === 1 && session.id !== removed)).toBe(
      true,
    )
  })

  it('only removes confirmed sessions still belonging to the group', async () => {
    const history = new TauriAskThreadHistoryAdapter('/workspace', new MemoryStore())
    const doc = { key: 'path:/note.md', name: 'note.md' }
    const first = await history.createSession(doc)
    await history.append(userMessage('confirmed'))
    const moved = await history.createSession(doc)
    await history.append(userMessage('moved out'))
    const confirmed = [first.session.id, moved.session.id]
    await history.assignSessionDocument(moved.session.id, undefined)
    await history.createSession(doc)
    await history.append(userMessage('added later'))
    const cleared = await history.deleteSessionsByDocumentKey(doc.key, confirmed)
    expect(cleared.sessions.map(({ title }) => title).sort()).toEqual(['added later', 'moved out'])
    expect(cleared.switchedActive).toBe(false)
  })

  it('does not evict another chat when a stale window edits a full workspace', async () => {
    const store = new MemoryStore()
    const first = new TauriAskThreadHistoryAdapter('/workspace', store)
    const stale = new TauriAskThreadHistoryAdapter('/workspace', store)
    await first.append(userMessage('oldest'))
    const original = first.getSnapshot().activeSessionId
    await first.createSession()
    await first.append(userMessage('kept'))
    const target = first.getSnapshot().activeSessionId
    await first.createSession()
    await first.append(userMessage('removed'))
    await stale.load()
    const removed = stale.getSnapshot().activeSessionId
    await first.deleteSession(removed)
    for (let i = 2; i < ASK_HISTORY_MAX_SESSIONS; i += 1) {
      await first.createSession()
      await first.append(userMessage(`question-${i}`))
    }
    await stale.renameSession(target, 'renamed')
    const reopened = await new TauriAskThreadHistoryAdapter('/workspace', store).listSessions()
    expect(reopened.sessions).toHaveLength(ASK_HISTORY_MAX_SESSIONS)
    expect(reopened.sessions.find((item) => item.id === target)?.title).toBe('renamed')
    expect(reopened.sessions.find((item) => item.id === original)?.title).toBe('oldest')
  })

  it('persists branch selection even when no new message is appended', async () => {
    const store = new MemoryStore()
    const history = new TauriAskThreadHistoryAdapter('/workspace', store)
    const repository = MessageRepository.fromBranchableArray(
      [
        { parentId: null, message: { id: 'u', role: 'user', content: 'question' } },
        { parentId: 'u', message: { id: 'a1', role: 'assistant', content: 'first' } },
        { parentId: 'u', message: { id: 'a2', role: 'assistant', content: 'second' } },
      ],
      { headId: 'a2' },
    )
    for (const item of repository.messages) await history.append(item)
    await history.setHead('a1')
    expect((await history.load()).headId).toBe('a1')
  })

  it('drops malformed persisted messages without failing the whole workspace', async () => {
    const store = new MemoryStore()
    store.data.set('workspace:%2Fworkspace', {
      headId: 'bad',
      messages: [
        { parentId: null, message: { id: 'bad', role: 'user', content: [null] } },
      ],
    })
    const history = new TauriAskThreadHistoryAdapter('/workspace', store)
    await expect(history.load()).resolves.toEqual({ messages: [] })
  })

  it('preserves multiple file-bound sessions when creating, switching, and deleting sessions', async () => {
    const store = new MemoryStore()
    const history = new TauriAskThreadHistoryAdapter('/workspace', store)

    const docA = { key: 'path:/workspace/a.md', name: 'a.md', path: '/workspace/a.md' }
    const docB = { key: 'path:/workspace/b.md', name: 'b.md', path: '/workspace/b.md' }

    const first = await history.createSession(docA)
    const msgA = MessageRepository.fromArray([
      { id: 'u-a', role: 'user', content: 'Question about A', createdAt: new Date(Date.now() + 10) },
    ]).messages[0]
    await history.append(msgA)

    const second = await history.createSession(docB)
    const msgB = MessageRepository.fromArray([
      { id: 'u-b', role: 'user', content: 'Question about B', createdAt: new Date(Date.now() + 20) },
    ]).messages[0]
    await history.append(msgB)

    const snapshot = await history.listSessions()
    expect(snapshot.activeSessionId).toBe(second.session.id)
    expect(snapshot.sessions).toHaveLength(2)
    expect(snapshot.sessions.find((s) => s.id === first.session.id)).toMatchObject({
      title: 'Question about A',
      document: docA,
      messageCount: 1,
    })
    expect(snapshot.sessions.find((s) => s.id === second.session.id)).toMatchObject({
      title: 'Question about B',
      document: docB,
      messageCount: 1,
    })

    const switched = await history.switchSession(first.session.id)
    expect(switched?.repository.messages[0].message.id).toBe('u-a')
    expect((await history.load()).messages[0].message.id).toBe('u-a')

    const deleted = await history.deleteSession(first.session.id)
    expect(deleted.switchedActive).toBe(true)
    expect(deleted.activeSessionId).toBe(second.session.id)
    expect(deleted.repository.messages[0].message.id).toBe('u-b')
    expect(deleted.sessions).toHaveLength(1)
  })

  it('supports renaming, moving document category, and clearing a document group', async () => {
    const store = new MemoryStore()
    const history = new TauriAskThreadHistoryAdapter('/workspace', store)

    const docA = { key: 'path:/workspace/a.md', name: 'a.md', path: '/workspace/a.md' }
    const docB = { key: 'path:/workspace/b.md', name: 'b.md', path: '/workspace/b.md' }

    const s1 = await history.createSession(docA)
    await history.append(
      MessageRepository.fromArray([
        { id: 'u1', role: 'user', content: 'First note', createdAt: new Date(Date.now() + 10) },
      ]).messages[0],
    )
    const s2 = await history.createSession(docA)
    await history.append(
      MessageRepository.fromArray([
        { id: 'u2', role: 'user', content: 'Second note', createdAt: new Date(Date.now() + 20) },
      ]).messages[0],
    )

    await history.renameSession(s1.session.id, 'Renamed Chat')
    await history.assignSessionDocument(s2.session.id, docB)

    const updated = await history.listSessions()
    expect(updated.sessions.find((s) => s.id === s1.session.id)?.title).toBe('Renamed Chat')
    expect(updated.sessions.find((s) => s.id === s2.session.id)?.document).toEqual(docB)

    const cleared = await history.deleteSessionsByDocumentKey(docA.key, [s1.session.id])
    expect(cleared.sessions).toHaveLength(1)
    expect(cleared.sessions[0].id).toBe(s2.session.id)
    expect(cleared.switchedActive).toBe(false)
  })

  it('prunes oldest complete turns and keeps every parent link valid', () => {
    const pruned = pruneAskHistory(makeRepository(12), 6, Number.MAX_SAFE_INTEGER)
    const ids = new Set(pruned.messages.map(({ message }) => message.id))
    expect(pruned.messages).toHaveLength(6)
    expect(pruned.messages.every(({ parentId }) => parentId === null || ids.has(parentId))).toBe(true)
    expect(pruned.messages[0].message.id).toBe('m-6')
  })

  it('migrates active responses as interrupted and removes legacy only after writes', async () => {
    const legacy = JSON.stringify({
      state: {
        aiProvider: 'ollama',
        aiProviderCurModel: { ollama: 'llama3.2:latest' },
        chatList: [
          { key: 'u', role: 'user', content: 'question', status: 'done', timestamp: 1 },
          { key: 'a', role: 'ai', content: 'partial', status: 'streaming', timestamp: 2 },
          { key: 'empty', role: 'ai', content: '', status: 'pending', timestamp: 3 },
        ],
      },
    })
    const parsed = parseLegacyAskStorage(legacy)
    expect(parsed?.repository.messages).toHaveLength(2)
    expect(parsed?.repository.messages[1].message).toMatchObject({
      status: { type: 'incomplete', reason: 'cancelled' },
    })

    const removeItem = vi.fn()
    const setModelPreference = vi.fn()
    const migrated = await migrateLegacyAskStorage({
      workspaceKey: '/workspace',
      setModelPreference,
      storage: { getItem: () => legacy, removeItem },
      store: new MemoryStore(),
    })
    expect(migrated).toBe(true)
    expect(setModelPreference).toHaveBeenCalledWith('ollama', 'llama3.2:latest')
    expect(removeItem).toHaveBeenCalledWith(LEGACY_AI_STORAGE_KEY)
  })

  it('retries an interrupted atomic migration without duplicating messages', async () => {
    const legacy = JSON.stringify({
      state: {
        chatList: [
          { role: 'user', content: 'question', timestamp: 1 },
          { role: 'ai', content: 'answer', status: 'done', timestamp: 2 },
        ],
      },
    })
    const store = new MemoryStore()
    vi.spyOn(store, 'compareAndSet').mockRejectedValueOnce(new Error('disk full'))
    const removeItem = vi.fn()
    const options = {
      workspaceKey: '/workspace',
      setModelPreference: vi.fn(),
      storage: { getItem: () => legacy, removeItem },
      store,
    }

    await expect(migrateLegacyAskStorage(options)).rejects.toThrow('disk full')
    expect(removeItem).not.toHaveBeenCalled()
    await expect(migrateLegacyAskStorage(options)).resolves.toBe(true)

    const migrated = await new TauriAskThreadHistoryAdapter('/workspace', store).load()
    expect(migrated.messages.map(({ message }) => message.id)).toEqual(['legacy-0', 'legacy-1'])
    expect(removeItem).toHaveBeenCalledOnce()
  })

  it('exports only visible text, attachment names and sources', () => {
    const repository = MessageRepository.fromArray([
      {
        id: 'u',
        role: 'user',
        content: 'question',
        attachments: [{
          id: 'ctx', type: 'document', name: 'secret.md', status: { type: 'complete' },
          content: [{ type: 'text', text: 'hidden file body' }],
        }],
      },
      {
        id: 'a', role: 'assistant', content: [
          { type: 'text', text: 'answer' },
          { type: 'source', sourceType: 'url', id: 's', url: 'https://example.com', title: 'Source' },
        ],
      },
    ]) as ExportedMessageRepository
    const markdown = exportAskHistoryMarkdown(repository)
    expect(markdown).toContain('secret.md')
    expect(markdown).toContain('[Source](https://example.com)')
    expect(markdown).not.toContain('hidden file body')
  })
})
