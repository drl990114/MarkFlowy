import type {
  ExportedMessageRepository,
  ExportedMessageRepositoryItem,
  ThreadHistoryAdapter,
  ThreadMessage,
  ThreadMessageLike,
} from '@assistant-ui/react'
import { ExportedMessageRepository as MessageRepository } from '@assistant-ui/react'
import { LazyStore } from '@tauri-apps/plugin-store'
export { getAskWorkspaceKey } from './askWorkspaceKey'

export const ASK_HISTORY_STORE_FILE = '.markflowy_ai_ask.dat'
export const ASK_HISTORY_MAX_MESSAGES = 100
export const ASK_HISTORY_MAX_BYTES = 5 * 1024 * 1024
export const ASK_HISTORY_MAX_SESSIONS = 50
export const LEGACY_AI_STORAGE_KEY = 'ai-storage-v2'

export interface AskSessionDocument {
  key: string
  name: string
  path?: string
}

export interface AskSessionSummary {
  id: string
  title: string
  document?: AskSessionDocument
  messageCount: number
  createdAt: number
  updatedAt: number
}

export interface AskSessionRecord {
  id: string
  title: string
  document?: AskSessionDocument
  createdAt: number
  updatedAt: number
  repository: ExportedMessageRepository
}

export interface AskWorkspaceSessionsState {
  version: 2
  activeSessionId: string
  sessions: AskSessionRecord[]
}

export interface AskSessionsSnapshot {
  activeSessionId: string
  sessions: AskSessionSummary[]
}

export interface AskHistoryStore {
  get: <T>(key: string) => Promise<T | undefined>
  set: (key: string, value: unknown) => Promise<void>
  save: () => Promise<void>
}

let sharedStore: LazyStore | undefined

function getSharedStore(): LazyStore {
  sharedStore ??= new LazyStore(ASK_HISTORY_STORE_FILE, { defaults: {}, autoSave: false })
  return sharedStore
}

function getStoreKey(workspaceKey: string): string {
  return `workspace:${encodeURIComponent(workspaceKey)}`
}

let sessionSequence = 0

function createSessionId(): string {
  sessionSequence += 1
  return `session-${Date.now()}-${sessionSequence}`
}

function createEmptySessionRecord(document?: AskSessionDocument): AskSessionRecord {
  const now = Date.now()
  return {
    id: createSessionId(),
    title: '',
    ...(document ? { document } : {}),
    createdAt: now,
    updatedAt: now,
    repository: { messages: [] },
  }
}

function toSessionSummary(record: AskSessionRecord): AskSessionSummary {
  return {
    id: record.id,
    title: record.title || deriveSessionTitle(record.repository),
    ...(record.document ? { document: record.document } : {}),
    messageCount: record.repository.messages.length,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

export function deriveSessionTitle(repository: ExportedMessageRepository): string {
  for (const { message } of repository.messages) {
    if (message.role !== 'user') continue
    const text = message.content
      .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
      .map((part) => part.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (text) return text.length > 48 ? `${text.slice(0, 48)}…` : text
  }
  return ''
}

function normalizeSessionDocument(value: unknown): AskSessionDocument | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.key !== 'string' || !value.key.trim()) return undefined
  if (typeof value.name !== 'string' || !value.name.trim()) return undefined
  return {
    key: value.key,
    name: value.name,
    ...(typeof value.path === 'string' && value.path.trim() ? { path: value.path } : {}),
  }
}

function normalizeSessionRecord(
  raw: unknown,
  seenIds: Set<string>,
): AskSessionRecord | undefined {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id || seenIds.has(raw.id)) {
    return undefined
  }
  seenIds.add(raw.id)
  const repository = normalizeStoredRepository(raw.repository)
  const createdAt =
    typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
      ? raw.createdAt
      : Date.now()
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
      ? raw.updatedAt
      : createdAt
  const document = normalizeSessionDocument(raw.document)
  const title =
    typeof raw.title === 'string' && raw.title.trim()
      ? raw.title.trim()
      : deriveSessionTitle(repository)
  return {
    id: raw.id,
    title,
    ...(document ? { document } : {}),
    createdAt,
    updatedAt,
    repository,
  }
}

function normalizeWorkspaceSessionsState(value: unknown): AskWorkspaceSessionsState {
  if (isRecord(value) && value.version === 2 && Array.isArray(value.sessions)) {
    const seenIds = new Set<string>()
    const sessions = value.sessions
      .map((raw) => normalizeSessionRecord(raw, seenIds))
      .filter((record): record is AskSessionRecord => Boolean(record))

    if (sessions.length > 0) {
      const activeSessionId =
        typeof value.activeSessionId === 'string' && seenIds.has(value.activeSessionId)
          ? value.activeSessionId
          : sessions[0].id
      return {
        version: 2,
        activeSessionId,
        sessions: sessions.slice(0, ASK_HISTORY_MAX_SESSIONS),
      }
    }
  }

  // Backward compatibility: migrate legacy v1 single-repository state into a session.
  const legacyRepository = normalizeStoredRepository(value)
  const initial = createEmptySessionRecord()
  if (legacyRepository.messages.length > 0) {
    const timestamps = legacyRepository.messages.map(({ message }) => message.createdAt.getTime())
    initial.repository = legacyRepository
    initial.title = deriveSessionTitle(legacyRepository)
    initial.createdAt = Math.min(...timestamps)
    initial.updatedAt = Math.max(...timestamps)
  }
  return {
    version: 2,
    activeSessionId: initial.id,
    sessions: [initial],
  }
}

export class TauriAskThreadHistoryAdapter implements ThreadHistoryAdapter {
  private operation = Promise.resolve()
  private clearedAt = Number.NEGATIVE_INFINITY
  private cachedState: AskWorkspaceSessionsState | undefined
  private cachedSnapshot: AskSessionsSnapshot = { activeSessionId: '', sessions: [] }
  private listeners = new Set<() => void>()

  constructor(
    readonly workspaceKey: string,
    private readonly store: AskHistoryStore = getSharedStore(),
  ) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot(): AskSessionsSnapshot {
    return this.cachedSnapshot
  }

  private buildSnapshot(state: AskWorkspaceSessionsState): AskSessionsSnapshot {
    return {
      activeSessionId: state.activeSessionId,
      sessions: [...state.sessions]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map(toSessionSummary),
    }
  }

  private emitChange() {
    this.listeners.forEach((listener) => listener())
  }

  async load(): Promise<ExportedMessageRepository> {
    await this.operation
    const state = await this.loadStateDirect()
    return this.getActiveSessionRecord(state).repository
  }

  async listSessions(): Promise<AskSessionsSnapshot> {
    await this.operation
    const state = await this.loadStateDirect()
    return this.buildSnapshot(state)
  }

  async createSession(document?: AskSessionDocument): Promise<{
    session: AskSessionSummary
    repository: ExportedMessageRepository
  }> {
    this.clearedAt = Date.now()
    let created!: AskSessionRecord
    await this.enqueue(async () => {
      const state = await this.loadStateDirect()
      created = createEmptySessionRecord(document)
      const nonEmptyExisting = state.sessions.filter(
        (session) => session.repository.messages.length > 0,
      )
      const nextSessions = [created, ...nonEmptyExisting].slice(0, ASK_HISTORY_MAX_SESSIONS)
      await this.writeState({
        version: 2,
        activeSessionId: created.id,
        sessions: nextSessions,
      })
    })
    return { session: toSessionSummary(created), repository: created.repository }
  }

  async switchSession(sessionId: string): Promise<
    | {
        session: AskSessionSummary
        repository: ExportedMessageRepository
      }
    | undefined
  > {
    let target: AskSessionRecord | undefined
    await this.enqueue(async () => {
      const state = await this.loadStateDirect()
      const found = state.sessions.find((session) => session.id === sessionId)
      if (!found) return
      target = found
      if (state.activeSessionId === found.id) return
      await this.writeState({
        ...state,
        activeSessionId: found.id,
      })
    })
    return target ? { session: toSessionSummary(target), repository: target.repository } : undefined
  }

  async deleteSession(sessionId: string): Promise<{
    activeSessionId: string
    sessions: AskSessionSummary[]
    repository: ExportedMessageRepository
    switchedActive: boolean
  }> {
    let result!: {
      activeSessionId: string
      sessions: AskSessionSummary[]
      repository: ExportedMessageRepository
      switchedActive: boolean
    }
    await this.enqueue(async () => {
      const state = await this.loadStateDirect()
      const remaining = state.sessions.filter((session) => session.id !== sessionId)
      const wasActive = state.activeSessionId === sessionId
      let nextSessions = remaining
      if (nextSessions.length === 0) {
        nextSessions = [createEmptySessionRecord()]
      }
      const nextActive = wasActive
        ? [...nextSessions].sort((a, b) => b.updatedAt - a.updatedAt)[0]
        : (nextSessions.find((session) => session.id === state.activeSessionId) ?? nextSessions[0])
      const nextState: AskWorkspaceSessionsState = {
        version: 2,
        activeSessionId: nextActive.id,
        sessions: nextSessions,
      }
      await this.writeState(nextState)
      result = {
        activeSessionId: this.cachedSnapshot.activeSessionId,
        sessions: this.cachedSnapshot.sessions,
        repository: nextActive.repository,
        switchedActive: wasActive,
      }
    })
    return result
  }

  async assignSessionDocument(sessionId: string, document?: AskSessionDocument): Promise<void> {
    return this.enqueue(async () => {
      const state = await this.loadStateDirect()
      const target = state.sessions.find((session) => session.id === sessionId)
      if (!target) return
      if (target.document?.key === document?.key && target.document?.name === document?.name) return
      const updatedSessions = state.sessions.map((session) =>
        session.id === sessionId
          ? {
              ...session,
              document,
            }
          : session,
      )
      await this.writeState({
        ...state,
        sessions: updatedSessions,
      })
    })
  }

  async renameSession(sessionId: string, title: string): Promise<void> {
    return this.enqueue(async () => {
      const state = await this.loadStateDirect()
      const target = state.sessions.find((session) => session.id === sessionId)
      if (!target) return
      const trimmed = title.trim()
      const nextTitle = trimmed || deriveSessionTitle(target.repository)
      if (target.title === nextTitle) return
      const updatedSessions = state.sessions.map((session) =>
        session.id === sessionId
          ? {
              ...session,
              title: nextTitle,
            }
          : session,
      )
      await this.writeState({
        ...state,
        sessions: updatedSessions,
      })
    })
  }

  async deleteSessionsByDocumentKey(documentKey?: string): Promise<{
    activeSessionId: string
    sessions: AskSessionSummary[]
    repository: ExportedMessageRepository
    switchedActive: boolean
  }> {
    let result!: {
      activeSessionId: string
      sessions: AskSessionSummary[]
      repository: ExportedMessageRepository
      switchedActive: boolean
    }
    await this.enqueue(async () => {
      const state = await this.loadStateDirect()
      const matchesGroup = (session: AskSessionRecord) =>
        documentKey ? session.document?.key === documentKey : !session.document
      const remaining = state.sessions.filter((session) => !matchesGroup(session))
      const activeWasRemoved = !remaining.some((session) => session.id === state.activeSessionId)
      let nextSessions = remaining
      if (nextSessions.length === 0) {
        nextSessions = [createEmptySessionRecord()]
      }
      const nextActive = activeWasRemoved
        ? [...nextSessions].sort((a, b) => b.updatedAt - a.updatedAt)[0]
        : (nextSessions.find((session) => session.id === state.activeSessionId) ?? nextSessions[0])
      const nextState: AskWorkspaceSessionsState = {
        version: 2,
        activeSessionId: nextActive.id,
        sessions: nextSessions,
      }
      await this.writeState(nextState)
      result = {
        activeSessionId: this.cachedSnapshot.activeSessionId,
        sessions: this.cachedSnapshot.sessions,
        repository: nextActive.repository,
        switchedActive: activeWasRemoved,
      }
    })
    return result
  }

  async append(item: ExportedMessageRepositoryItem): Promise<void> {
    if (item.message.createdAt.getTime() < this.clearedAt) return
    return this.enqueue(async () => {
      if (item.message.createdAt.getTime() < this.clearedAt) return
      const state = await this.loadStateDirect()
      const active = this.getActiveSessionRecord(state)
      const messages = [...active.repository.messages]
      const existingIndex = messages.findIndex(({ message }) => message.id === item.message.id)
      if (existingIndex >= 0) messages[existingIndex] = item
      else messages.push(item)
      const pruned = pruneAskHistory({ messages, headId: item.message.id })
      const updatedActive: AskSessionRecord = {
        ...active,
        title: active.title || deriveSessionTitle(pruned),
        updatedAt: Date.now(),
        repository: pruned,
      }
      await this.writeState({
        ...state,
        sessions: state.sessions.map((session) =>
          session.id === active.id ? updatedActive : session,
        ),
      })
    })
  }

  async delete(items: ExportedMessageRepositoryItem[]): Promise<void> {
    if (items.length === 0) return
    return this.enqueue(async () => {
      const state = await this.loadStateDirect()
      const active = this.getActiveSessionRecord(state)
      const next = pruneAskHistory(
        deleteHistoryMessages(
          active.repository,
          new Set(items.map(({ message }) => message.id)),
        ),
      )
      const updatedActive: AskSessionRecord = {
        ...active,
        title: deriveSessionTitle(next),
        updatedAt: Date.now(),
        repository: next,
      }
      await this.writeState({
        ...state,
        sessions: state.sessions.map((session) =>
          session.id === active.id ? updatedActive : session,
        ),
      })
    })
  }

  async clear(): Promise<void> {
    this.clearedAt = Date.now()
    return this.enqueue(async () => {
      const state = await this.loadStateDirect()
      const active = this.getActiveSessionRecord(state)
      const updatedActive: AskSessionRecord = {
        ...active,
        title: '',
        updatedAt: Date.now(),
        repository: { messages: [] },
      }
      await this.writeState({
        ...state,
        sessions: state.sessions.map((session) =>
          session.id === active.id ? updatedActive : session,
        ),
      })
    })
  }

  async replace(repository: ExportedMessageRepository): Promise<void> {
    return this.enqueue(async () => {
      const state = await this.loadStateDirect()
      const active = this.getActiveSessionRecord(state)
      const pruned = pruneAskHistory(repository)
      const updatedActive: AskSessionRecord = {
        ...active,
        title: active.title || deriveSessionTitle(pruned),
        updatedAt: Date.now(),
        repository: pruned,
      }
      await this.writeState({
        ...state,
        sessions: state.sessions.map((session) =>
          session.id === active.id ? updatedActive : session,
        ),
      })
    })
  }

  async setHead(headId: string | null | undefined): Promise<void> {
    return this.enqueue(async () => {
      const state = await this.loadStateDirect()
      const active = this.getActiveSessionRecord(state)
      const repository = active.repository
      const normalizedHead =
        headId && repository.messages.some(({ message }) => message.id === headId)
          ? headId
          : undefined
      if (repository.headId === normalizedHead) return
      const updatedActive: AskSessionRecord = {
        ...active,
        repository: {
          messages: repository.messages,
          ...(normalizedHead ? { headId: normalizedHead } : {}),
        },
      }
      await this.writeState(
        {
          ...state,
          sessions: state.sessions.map((session) =>
            session.id === active.id ? updatedActive : session,
          ),
        },
        false,
      )
    })
  }

  private getActiveSessionRecord(state: AskWorkspaceSessionsState): AskSessionRecord {
    return (
      state.sessions.find((session) => session.id === state.activeSessionId) ?? state.sessions[0]
    )
  }

  private enqueue(operation: () => Promise<void>): Promise<void> {
    const result = this.operation.then(operation, operation)
    this.operation = result.catch(() => undefined)
    return result
  }

  private async loadStateDirect(): Promise<AskWorkspaceSessionsState> {
    if (this.cachedState) return this.cachedState
    const value = await this.store.get<unknown>(getStoreKey(this.workspaceKey))
    const normalized = normalizeWorkspaceSessionsState(value)
    this.cachedState = normalized
    this.cachedSnapshot = this.buildSnapshot(normalized)
    return normalized
  }

  private async writeState(state: AskWorkspaceSessionsState, notify = true) {
    this.cachedState = state
    if (notify) {
      this.cachedSnapshot = this.buildSnapshot(state)
    }
    await this.store.set(getStoreKey(this.workspaceKey), state)
    await this.store.save()
    if (notify) {
      this.emitChange()
    }
  }
}

export function normalizeStoredRepository(value: unknown): ExportedMessageRepository {
  if (!isRecord(value) || !Array.isArray(value.messages)) return { messages: [] }

  const messages: ExportedMessageRepositoryItem[] = []
  const seenIds = new Set<string>()
  for (const candidate of value.messages) {
    if (!isRecord(candidate) || !isRecord(candidate.message)) continue
    const message = normalizeStoredMessage(candidate.message)
    if (!message || seenIds.has(message.id)) continue
    const parentId = typeof candidate.parentId === 'string' ? candidate.parentId : null
    const runConfig =
      isRecord(candidate.runConfig) &&
      (candidate.runConfig.custom === undefined || isRecord(candidate.runConfig.custom))
        ? { custom: candidate.runConfig.custom }
        : undefined
    messages.push({
      message,
      parentId,
      ...(runConfig ? { runConfig } : {}),
    })
    seenIds.add(message.id)
  }

  // A corrupted/mid-write parent link must never make the entire Ask panel fail.
  const linkedIds = new Set<string>()
  const normalized = messages.map((item) => {
    const normalizedItem = {
      ...item,
      parentId: item.parentId && linkedIds.has(item.parentId) ? item.parentId : null,
    }
    linkedIds.add(item.message.id)
    return normalizedItem
  })
  const candidateHead = typeof value.headId === 'string' ? value.headId : undefined

  return {
    messages: normalized,
    ...(candidateHead && seenIds.has(candidateHead) ? { headId: candidateHead } : {}),
  }
}

function normalizeStoredMessage(value: Record<string, unknown>): ThreadMessage | undefined {
  if (
    typeof value.id !== 'string' ||
    (value.role !== 'user' && value.role !== 'assistant' && value.role !== 'system') ||
    !Array.isArray(value.content)
  ) {
    return undefined
  }

  const createdAtValue = value.createdAt
  const createdAt =
    createdAtValue instanceof Date
      ? createdAtValue
      : new Date(typeof createdAtValue === 'string' ? createdAtValue : Date.now())
  if (Number.isNaN(createdAt.getTime())) return undefined

  try {
    return MessageRepository.fromArray([
      { ...value, createdAt } as ThreadMessageLike,
    ]).messages[0]?.message
  } catch {
    return undefined
  }
}

export function pruneAskHistory(
  input: ExportedMessageRepository,
  maxMessages = ASK_HISTORY_MAX_MESSAGES,
  maxBytes = ASK_HISTORY_MAX_BYTES,
): ExportedMessageRepository {
  let repository = normalizeStoredRepository(input)

  while (
    repository.messages.length > 1 &&
    (repository.messages.length > maxMessages || getSerializedSize(repository) > maxBytes)
  ) {
    const removedIds = getEarliestTurnIds(repository)
    if (removedIds.size === 0) break
    repository = deleteHistoryMessages(repository, removedIds)
  }

  return repository
}

function getEarliestTurnIds(repository: ExportedMessageRepository): Set<string> {
  const roots = repository.messages.filter(({ parentId }) => parentId === null)
  if (roots.length === 0) return new Set()
  roots.sort((a, b) => a.message.createdAt.getTime() - b.message.createdAt.getTime())

  const first = roots[0]
  const removed = new Set([first.message.id])
  if (first.message.role !== 'user') return removed

  for (const item of repository.messages) {
    if (item.parentId === first.message.id && item.message.role === 'assistant') {
      removed.add(item.message.id)
    }
  }
  return removed
}

export function deleteHistoryMessages(
  repository: ExportedMessageRepository,
  removedIds: ReadonlySet<string>,
): ExportedMessageRepository {
  if (removedIds.size === 0) return repository
  const byId = new Map(repository.messages.map((item) => [item.message.id, item]))

  const findNearestParent = (parentId: string | null): string | null => {
    let current = parentId
    const visited = new Set<string>()
    while (current && removedIds.has(current) && !visited.has(current)) {
      visited.add(current)
      current = byId.get(current)?.parentId ?? null
    }
    return current && byId.has(current) && !removedIds.has(current) ? current : null
  }

  const messages = repository.messages
    .filter(({ message }) => !removedIds.has(message.id))
    .map((item) => ({ ...item, parentId: findNearestParent(item.parentId) }))
  const remainingIds = new Set(messages.map(({ message }) => message.id))
  const headId = repository.headId && remainingIds.has(repository.headId)
    ? repository.headId
    : findNewestHead(messages)

  return { messages, ...(headId ? { headId } : {}) }
}

function findNewestHead(messages: ExportedMessageRepositoryItem[]) {
  if (messages.length === 0) return undefined
  const parentIds = new Set(messages.map(({ parentId }) => parentId).filter(Boolean))
  return [...messages]
    .filter(({ message }) => !parentIds.has(message.id))
    .sort((a, b) => b.message.createdAt.getTime() - a.message.createdAt.getTime())[0]?.message.id
}

function getSerializedSize(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength
}

interface LegacyAIChatMessage {
  key?: unknown
  role?: unknown
  content?: unknown
  status?: unknown
  timestamp?: unknown
  sources?: unknown
}

export interface LegacyAskMigrationResult {
  repository: ExportedMessageRepository
  provider?: string
  model?: string
}

export function parseLegacyAskStorage(raw: string | null): LegacyAskMigrationResult | undefined {
  if (!raw) return undefined

  try {
    const parsed = JSON.parse(raw) as unknown
    if (!isRecord(parsed)) return undefined
    const state = isRecord(parsed.state) ? parsed.state : parsed
    const rawMessages = Array.isArray(state.chatList) ? state.chatList : []
    const messages: ThreadMessageLike[] = []

    for (const [index, value] of rawMessages.entries()) {
      if (!isRecord(value)) continue
      const legacy = value as LegacyAIChatMessage
      if ((legacy.role !== 'user' && legacy.role !== 'ai') || typeof legacy.content !== 'string') {
        continue
      }
      const isActive = legacy.status === 'pending' || legacy.status === 'streaming'
      if (isActive && !legacy.content.trim()) continue

      const common = {
        id: typeof legacy.key === 'string' ? legacy.key : `legacy-${index}`,
        createdAt: new Date(
          typeof legacy.timestamp === 'number' && Number.isFinite(legacy.timestamp)
            ? legacy.timestamp
            : Date.now(),
        ),
      }
      if (legacy.role === 'user') {
        messages.push({ ...common, role: 'user', content: legacy.content })
      } else {
        const sources = normalizeLegacySources(legacy.sources)
        messages.push({
          ...common,
          role: 'assistant',
          content: [{ type: 'text', text: legacy.content }, ...sources],
          status:
            legacy.status === 'done'
              ? { type: 'complete', reason: 'stop' }
              : {
                  type: 'incomplete',
                  reason: legacy.status === 'error' ? 'error' : 'cancelled',
                },
        })
      }
    }

    const aiProvider = typeof state.aiProvider === 'string' ? state.aiProvider : undefined
    const currentModels = isRecord(state.aiProviderCurModel) ? state.aiProviderCurModel : undefined
    const currentModel =
      aiProvider && currentModels && typeof currentModels[aiProvider] === 'string'
        ? (currentModels[aiProvider] as string)
        : undefined

    return {
      repository: MessageRepository.fromArray(messages),
      provider: aiProvider,
      model: currentModel,
    }
  } catch {
    return undefined
  }
}

function normalizeLegacySources(value: unknown) {
  if (!Array.isArray(value)) return []
  return value.flatMap((source, index) => {
    if (!isRecord(source) || typeof source.url !== 'string') return []
    return [{
      type: 'source' as const,
      sourceType: 'url' as const,
      id: typeof source.id === 'string' ? source.id : `legacy-source-${index}`,
      url: source.url,
      ...(typeof source.title === 'string' ? { title: source.title } : {}),
    }]
  })
}

export async function migrateLegacyAskStorage(options: {
  workspaceKey: string
  setModelPreference: (provider: string, model: string) => void
  storage?: Pick<Storage, 'getItem' | 'removeItem'>
  store?: AskHistoryStore
}): Promise<boolean> {
  const storage = options.storage ?? localStorage
  const raw = storage.getItem(LEGACY_AI_STORAGE_KEY)
  const migration = parseLegacyAskStorage(raw)
  if (!migration) return false

  const adapter = new TauriAskThreadHistoryAdapter(
    options.workspaceKey,
    options.store ?? getSharedStore(),
  )
  const existing = await adapter.load()
  const migrationIds = new Set(
    migration.repository.messages.map(({ message }) => message.id),
  )
  const existingIds = new Set(existing.messages.map(({ message }) => message.id))
  const existingIsMigrationSubset = existing.messages.every(({ message }) =>
    migrationIds.has(message.id),
  )
  const mergedMessages = [
    ...existing.messages,
    ...migration.repository.messages.filter(({ message }) => !existingIds.has(message.id)),
  ]
  const headId = existingIsMigrationSubset
    ? migration.repository.headId
    : existing.headId ?? migration.repository.headId
  await adapter.replace({
    messages: mergedMessages,
    ...(headId ? { headId } : {}),
  })
  if (migration.provider && migration.model) {
    options.setModelPreference(migration.provider, migration.model)
  }
  storage.removeItem(LEGACY_AI_STORAGE_KEY)
  return true
}

export function exportAskHistoryMarkdown(repository: ExportedMessageRepository): string {
  const branch = getHeadBranch(repository)
  return branch
    .flatMap((message) => {
      const text = message.content
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join('\n')
        .trim()
      const attachments =
        message.role === 'user' && message.attachments.length > 0
          ? `\n\n${message.attachments.map(({ name }) => `- 📎 ${name}`).join('\n')}`
          : ''
      const sources =
        message.role === 'assistant'
          ? message.content
              .filter((part) => part.type === 'source' && part.sourceType === 'url')
              .map((part) => `- [${part.title || part.url}](${part.url})`)
          : []
      if (!text && !attachments && sources.length === 0) return []
      const heading = message.role === 'user' ? '## You' : '## Assistant'
      return [`${heading}\n\n${text}${attachments}${
        sources.length ? `\n\n### Sources\n\n${sources.join('\n')}` : ''
      }`]
    })
    .join('\n\n')
}

function getHeadBranch(repository: ExportedMessageRepository): ThreadMessage[] {
  const byId = new Map(repository.messages.map((item) => [item.message.id, item]))
  let currentId = repository.headId || findNewestHead(repository.messages)
  const reversed: ThreadMessage[] = []
  const visited = new Set<string>()
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId)
    const item = byId.get(currentId)
    if (!item) break
    reversed.push(item.message)
    currentId = item.parentId || undefined
  }
  return reversed.reverse()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
