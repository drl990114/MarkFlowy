import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as SnapshotModule from '@/components/EditorArea/editorSnapshotRegistry'
import type * as HistoryModule from './local-history'

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  read: vi.fn(),
  listen: vi.fn(),
  opened: [] as string[],
  dirty: true,
  content: 'draft',
  diskRevision: 'disk:old',
  path: '/workspace/note.md' as string | undefined,
  file: undefined as { id: string; name: string; kind: string; path?: string; content: string } | undefined,
  release: vi.fn(),
  waitForIdle: vi.fn(),
  hasSources: vi.fn(),
  atBaseline: vi.fn(),
  readRevision: vi.fn(),
  pending: vi.fn(),
  sourceViews: vi.fn(),
  conflict: vi.fn(),
}))
vi.mock('@/components/EditorArea/conditionalFileWrite', () => ({
  getFileWriteRevision: mocks.readRevision,
}))
vi.mock('@/stores/useExternalFileChangeStore', () => ({
  isExternalFileSaveBlocked: mocks.conflict,
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke, isTauri: () => true }))
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ label: 'main' }) }))
vi.mock('@tauri-apps/api/event', () => ({ listen: mocks.listen }))
vi.mock('@/helper/logger', () => ({ logger: { error: vi.fn() } }))
vi.mock('@/helper/files', () => ({
  getFileObject: () => mocks.file ?? { id: 'file', name: 'note.md', path: mocks.path, kind: 'file' },
  releaseFileContent: mocks.release,
}))
vi.mock('@/components/EditorArea/editorSnapshotRegistry', async (importOriginal) => ({
  ...(await importOriginal<typeof SnapshotModule>()),
  editorSnapshotRegistry: {
    hasSources: mocks.hasSources,
    canRead: () => true,
    hasPending: mocks.pending,
  },
}))
vi.mock('@/components/EditorArea/sourceCodeEditorInstances', () => ({
  sourceCodeViewRegistry: { getAll: mocks.sourceViews },
}))
vi.mock('@/stores/useEditorStore', () => ({
  default: {
    getState: () => ({
      opened: mocks.opened,
      getRootPath: () => '/workspace',
      getEditorContent: mocks.read,
    }),
    subscribe: () => () => {},
  },
}))
vi.mock('@/stores/useEditorStateStore', () => ({
  default: {
    getState: () => ({
      idStateMap: new Map([['file', { hasUnsavedChanges: mocks.dirty }]]),
      setIdStateMap: (_id: string, state: { hasUnsavedChanges: boolean }) => {
        mocks.dirty = state.hasUnsavedChanges
      },
      delIdStateMap: () => { mocks.dirty = false },
    }),
  },
}))
vi.mock('@/components/EditorArea/fileSaveCoordinator', () => ({
  fileSaveCoordinator: {
    isAtSavedSnapshot: mocks.atBaseline,
    runExclusive: (_id: string, run: () => Promise<void>) => run(),
    getDiskRevision: () => mocks.diskRevision,
    getPersistedFormat: () => ({ encoding: 'gbk', bom: 'none' }),
    getTextMetadata: () => ({ format: { encoding: 'gbk', bom: 'none' } }),
    recordFormat: vi.fn(),
    waitForIdle: mocks.waitForIdle,
    releaseWhenIdle: async (_id: string, guard: () => boolean, cleanup: () => void) => {
      await mocks.waitForIdle()
      if (!guard()) return false
      cleanup()
      return true
    },
  },
}))

const doc = {
  id: 'document',
  workspace: '/workspace',
  path: '/workspace/note.md',
  name: 'note.md',
  generation: 0,
}
const calls = (operation: string) =>
  mocks.invoke.mock.calls.filter(([, p]) => p.operation === operation).map(([, p]) => p.payload)
let history: typeof HistoryModule

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers()
  mocks.opened = []
  mocks.path = doc.path
  mocks.dirty = true
  mocks.content = 'draft'
  mocks.diskRevision = 'disk:old'
  mocks.atBaseline.mockReset().mockReturnValue(false)
  mocks.readRevision.mockReset().mockResolvedValue(mocks.diskRevision)
  mocks.sourceViews.mockReset().mockReturnValue([])
  mocks.pending.mockReset().mockReturnValue(false)
  mocks.conflict.mockReset().mockReturnValue(false)
  mocks.file = undefined
  mocks.release.mockReset()
  mocks.waitForIdle.mockReset().mockResolvedValue(undefined)
  mocks.hasSources.mockReset().mockReturnValue(false)
  mocks.read.mockReset().mockImplementation(() => mocks.content)
  mocks.listen.mockReset().mockResolvedValue(() => {})
  mocks.invoke
    .mockReset()
    .mockImplementation(async (_command, { operation }) =>
      operation === 'register' || operation === 'document' ? doc : { persisted: true },
    )
  history = await import('./local-history')
  await history.startDraftProtection()
  mocks.opened = ['file']
})
afterEach(() => {
  vi.useRealTimers()
})

describe('background draft protection', () => {
  it('retires a reverted draft only after verifying the saved text, format and disk revision', async () => {
    mocks.atBaseline.mockReturnValue(true)
    history.protectLocalEdit('file')
    expect(mocks.readRevision).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(mocks.atBaseline).toHaveBeenCalledWith('file', mocks.content)
    expect(mocks.readRevision).toHaveBeenCalledWith(doc.path)
    expect(mocks.dirty).toBe(false)
    expect(calls('finishDraft').at(-1)).toMatchObject({ writer: calls('draft')[0].writer })
  })

  it.each(['changed', 'unreadable', 'conflict', 'pending', 'paused', 'different format'])(
    'keeps the draft when verifying a possible undo is unsafe (%s)',
    async (reason) => {
      mocks.atBaseline.mockReturnValue(reason !== 'different format')
      if (reason === 'changed') mocks.readRevision.mockResolvedValue('disk:new')
      if (reason === 'unreadable') mocks.readRevision.mockRejectedValue(new Error('missing'))
      if (reason === 'conflict') mocks.conflict.mockReturnValue(true)
      if (reason === 'pending') mocks.pending.mockReturnValue(true)
      if (reason === 'paused') history.pauseHistoryAutosave('file', true)
      history.protectLocalEdit('file')
      await vi.advanceTimersByTimeAsync(1000)
      expect(mocks.dirty).toBe(true)
      expect(calls('finishDraft')).toEqual([])
      if (reason !== 'changed' && reason !== 'unreadable') expect(mocks.readRevision).not.toHaveBeenCalled()
    },
  )

  it.each(['before', 'during'])('protects a source pane starting composition %s the disk check', async (when) => {
    const cm = { compositionStarted: when === 'before', composing: false }
    mocks.sourceViews.mockReturnValue([
      { isDestroyed: false, cm: { compositionStarted: false } },
      { isDestroyed: false, cm },
    ])
    mocks.atBaseline.mockReturnValue(true)
    mocks.readRevision.mockImplementation(async () => {
      cm.compositionStarted = true
      return mocks.diskRevision
    })
    history.protectLocalEdit('file')
    await vi.advanceTimersByTimeAsync(1000)
    expect(mocks.dirty).toBe(true)
    expect(calls('draft')).toHaveLength(1)
    expect(calls('finishDraft')).toEqual([])
    expect(mocks.readRevision).toHaveBeenCalledTimes(when === 'before' ? 0 : 1)
  })

  it('ignores a destroyed source pane when retiring a reverted draft', async () => {
    mocks.sourceViews.mockReturnValue([{ isDestroyed: true, cm: { compositionStarted: true } }])
    mocks.atBaseline.mockReturnValue(true)
    history.protectLocalEdit('file')
    await vi.advanceTimersByTimeAsync(1000)
    expect(mocks.dirty).toBe(false)
    expect(calls('finishDraft')).toHaveLength(1)
  })

  it('never clears a newer edit made while checking the disk', async () => {
    let finish!: (revision: string) => void
    mocks.atBaseline.mockReturnValue(true)
    mocks.readRevision.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    history.protectLocalEdit('file')
    await vi.advanceTimersByTimeAsync(1000)
    mocks.content = 'new work'
    history.protectLocalEdit('file')
    finish(mocks.diskRevision)
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.dirty).toBe(true)
    expect(calls('finishDraft')).toEqual([])
  })

  it('detaches a retained recovery writer without retiring its protected body', async () => {
    const draft = { document: doc, writer: 'main:recovered', sequence: 12, content: 'recovered', paused: true }
    await history.bindRecoveredDraft('file', draft)
    expect(history.ownsHistoryDraft('file', draft)).toBe(true)
    await history.retainHistoryDraftOnClose('file')
    expect(history.ownsHistoryDraft('file', draft)).toBe(false)
    expect(calls('presence')).toContainEqual({ documentId: doc.id, owner: draft.writer, dirty: false })
    expect(calls('finishDraft')).toEqual([])
  })
  it('persists a stable disk baseline without changing the live CAS revision', async () => {
    const fingerprint = `existing:1:2:136:1791132580162384580:sha256:${'a'.repeat(64)}`
    const revision = `${fingerprint}:path-generation:3:file-generation:3`
    mocks.diskRevision = revision
    await history.flushDraftProtection('file')
    expect(calls('draft')[0].diskRevision).toBe(fingerprint)
    expect(mocks.diskRevision).toBe(revision)
  })

  it('protects the latest input with a newer sequence after a dirty path migration', async () => {
    const renamed = { ...doc, id: 'renamed-document', path: '/workspace/renamed.md' }
    const persisted = new Map<string, { sequence: number; content?: string }>()
    let completeRegistration!: (document: typeof doc) => void
    const registration = new Promise<typeof doc>((resolve) => { completeRegistration = resolve })
    let registrationStarted!: () => void
    const registering = new Promise<void>((resolve) => { registrationStarted = resolve })
    mocks.invoke.mockImplementation(async (_command, { operation, payload }) => {
      if (operation === 'register') {
        if (payload.path !== renamed.path) return doc
        registrationStarted()
        return registration
      }
      if (operation === 'draft') {
        const key = `${payload.document.id}:${payload.writer}`
        if (payload.sequence <= (persisted.get(key)?.sequence ?? -1)) return { persisted: false }
        persisted.set(key, { sequence: payload.sequence, content: payload.content })
      } else if (operation === 'finishDraft') {
        const key = `${payload.documentId}:${payload.writer}`
        if (payload.sequence >= (persisted.get(key)?.sequence ?? -1))
          persisted.set(key, { sequence: payload.sequence })
      }
      return { persisted: true }
    })
    await history.flushDraftProtection('file')
    mocks.path = renamed.path
    mocks.content = 'before migration'
    const flushing = history.flushDraftProtection('file')
    await registering
    mocks.content = 'edited while migrating'
    completeRegistration(renamed)
    await expect(flushing).resolves.toBeUndefined()
    const migrated = calls('draft').filter((draft) => draft.document.id === renamed.id)
    expect(migrated).toHaveLength(2)
    expect(migrated[1].sequence).toBeGreaterThan(migrated[0].sequence)
    expect(persisted.get(`${renamed.id}:main:file`)?.content).toBe('edited while migrating')
    expect(history.useHistoryProtection.getState().status.file).toBe('protected')
  })

  it('returns only the descriptor of the acknowledged writer and refuses stale exit references', async () => {
    await history.flushDraftProtection('file')
    const persisted = calls('draft').at(-1)
    const original = mocks.invoke.getMockImplementation()!
    let descriptor = { document: doc, writer: persisted.writer, sequence: persisted.sequence, hash: 'sha256', paused: false }
    mocks.invoke.mockImplementation((command, args) => args.operation === 'draftDescriptor'
      ? Promise.resolve(descriptor) : original(command, args))
    expect(await history.protectedDraftDescriptor('file')).toEqual(descriptor)
    expect(calls('draftDescriptor')).toEqual([{ document: doc, writer: persisted.writer }])
    descriptor = { ...descriptor, sequence: persisted.sequence - 1 }
    await expect(history.protectedDraftDescriptor('file')).rejects.toThrow('not been durably protected')
  })
  it('retains the original recovery writer until a hidden draft has been validated', async () => {
    const { registerDraftRecovery } = await import('./draftRecoveryState')
    const ready = registerDraftRecovery('file', vi.fn())
    try {
      history.protectLocalEdit('file')
      await history.flushDraftProtection('file')
      expect(calls('register')).toEqual([])
      expect(calls('draft')).toEqual([])
      ready()
      history.protectLocalEdit('file')
      await history.flushDraftProtection('file')
      expect(calls('draft')).toHaveLength(1)
    } finally {
      ready()
    }
  })

  it('coalesces a thousand edits without serializing on each keystroke', async () => {
    for (let n = 0; n < 1000; n++) {
      mocks.content = `edit ${n}`
      history.protectLocalEdit('file')
    }
    expect(mocks.read).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls('draft')).toHaveLength(1)
    expect(calls('draft')[0].content).toBe('edit 999')
    expect(mocks.readRevision).not.toHaveBeenCalled()
    expect(calls('boundary')).toHaveLength(1)
    expect(history.useHistoryProtection.getState().status.file).toBe('protected')
  })

  it('keeps only the latest pending draft while persistence is slow', async () => {
    let finish!: (value: object) => void
    const original = mocks.invoke.getMockImplementation()!
    mocks.invoke.mockImplementation((command, args) => {
      if (args.operation === 'draft' && !finish)
        return new Promise((resolve) => {
          finish = resolve
        })
      return original(command, args)
    })
    history.protectLocalEdit('file')
    await vi.advanceTimersByTimeAsync(1000)
    for (let n = 0; n < 1000; n++) {
      mocks.content = `later ${n}`
      history.protectLocalEdit('file')
    }
    const flushed = history.flushDraftProtection('file')
    expect(calls('draft')).toHaveLength(1)
    expect(history.useHistoryProtection.getState().status.file).toBe('pending')
    finish({ persisted: true })
    await flushed
    expect(calls('draft')).toHaveLength(2)
    expect(calls('draft')[1].content).toBe('later 999')
    expect(history.useHistoryProtection.getState().status.file).toBe('protected')
  })

  it('persists restored draft pause and retires the same writer after a manual save', async () => {
    await history.historyDocument('file')
    history.pauseHistoryAutosave('file', true)
    await history.flushDraftProtection('file')
    const saved = calls('draft')[0]
    expect(saved.paused).toBe(true)
    mocks.dirty = false
    history.historyFileSaved('file')
    await history.flushDraftProtection('file')
    expect(history.isHistoryAutosavePaused('file')).toBe(false)
    expect(calls('finishDraft').at(-1)).toMatchObject({ writer: saved.writer })
    expect(calls('finishDraft').at(-1).sequence).toBeGreaterThan(saved.sequence)
  })

  it('retries a pending draft after IME cancellation even without another edit', async () => {
    const { EditorComposingError } = await import('@/components/EditorArea/editorSnapshotRegistry')
    let composing = true
    mocks.read.mockImplementation(() => {
      if (composing) throw new EditorComposingError()
      return mocks.content
    })
    history.protectLocalEdit('file')
    await vi.advanceTimersByTimeAsync(2000)
    expect(calls('draft')).toEqual([])
    expect(history.useHistoryProtection.getState().status.file).toBe('pending')
    await expect(history.flushDraftProtection('file')).rejects.toThrow(EditorComposingError)
    composing = false
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls('draft')).toMatchObject([{ content: 'draft' }])
    expect(history.useHistoryProtection.getState().status.file).toBe('protected')
  })

  it('reports disk failures and retries the newest text', async () => {
    const original = mocks.invoke.getMockImplementation()!
    let fail = true
    mocks.invoke.mockImplementation((command, args) => {
      if (args.operation === 'draft' && fail) return Promise.reject(new Error('disk full'))
      return original(command, args)
    })
    history.protectLocalEdit('file')
    await vi.advanceTimersByTimeAsync(1000)
    expect(history.useHistoryProtection.getState().status.file).toBe('failed')
    fail = false
    mocks.content = 'latest retry'
    await history.flushDraftProtection('file')
    expect(calls('draft').at(-1).content).toBe('latest retry')
    expect(history.useHistoryProtection.getState().status.file).toBe('protected')
  })

  it('assigns outside files to independent history and keeps untitled drafts in their workspace', () => {
    expect(history.historyWorkspaceForPath('/workspace/a.md')).toBe('/workspace')
    expect(history.historyWorkspaceForPath('/workspace-two/a.md')).toBe('')
    expect(history.historyWorkspaceForPath()).toBe('/workspace')
  })
})

describe('closed document content lifetime', () => {
  beforeEach(() => {
    mocks.file = { id: 'file', name: 'note.md', path: mocks.path, kind: 'file', content: 'draft' }
  })

  it('waits for pending saves and rechecks whether the document reopened', async () => {
    mocks.opened = []
    mocks.dirty = false
    let finish!: () => void
    mocks.waitForIdle.mockReturnValue(new Promise<void>((resolve) => { finish = resolve }))
    const release = history.releaseClosedFileContent('file')
    expect(mocks.release).not.toHaveBeenCalled()
    mocks.opened = ['file']
    finish()
    expect(await release).toBe(false)
    expect(mocks.release).not.toHaveBeenCalled()
    mocks.opened = []
    expect(await history.releaseClosedFileContent('file')).toBe(true)
    expect(mocks.release).toHaveBeenCalledExactlyOnceWith('file')
  })

  it('retains dirty text until the exact discarded content is acknowledged', async () => {
    mocks.opened = []
    expect(await history.releaseClosedFileContent('file')).toBe(false)
    await history.protectDiscard(['file'])
    mocks.file = { ...mocks.file!, content: 'edited during checkpoint' }
    expect(await history.releaseClosedFileContent('file')).toBe(false)
    expect(mocks.release).not.toHaveBeenCalled()
    mocks.content = mocks.file.content
    await history.protectDiscard(['file'])
    expect(await history.releaseClosedFileContent('file')).toBe(true)
    expect(mocks.release).toHaveBeenCalledExactlyOnceWith('file')
  })

  it('retains bodies after a failed save or discard checkpoint', async () => {
    mocks.opened = []
    mocks.waitForIdle.mockRejectedValueOnce(new Error('write failed'))
    await expect(history.releaseClosedFileContent('file')).rejects.toThrow('write failed')
    mocks.invoke.mockRejectedValueOnce(new Error('history failed'))
    await expect(history.protectDiscard(['file'])).rejects.toThrow('history failed')
    expect(await history.releaseClosedFileContent('file')).toBe(false)
    expect(mocks.release).not.toHaveBeenCalled()
  })

  it('keeps live editor sources and unvalidated recovery drafts resident', async () => {
    mocks.opened = []
    mocks.dirty = false
    mocks.hasSources.mockReturnValue(true)
    expect(await history.releaseClosedFileContent('file')).toBe(false)
    mocks.hasSources.mockReturnValue(false)
    const { registerDraftRecovery } = await import('./draftRecoveryState')
    const ready = registerDraftRecovery('file', vi.fn())
    expect(await history.releaseClosedFileContent('file')).toBe(false)
    ready()
    expect(await history.releaseClosedFileContent('file')).toBe(true)
  })
})
