import type {
  ExportedMessageRepository,
  ExportedMessageRepositoryItem,
  ThreadHistoryAdapter,
  ThreadMessage,
  ThreadMessageLike,
} from '@assistant-ui/react'
import { ExportedMessageRepository as MessageRepository } from '@assistant-ui/react'
import { invoke } from '@tauri-apps/api/core'
import { LazyStore } from '@tauri-apps/plugin-store'
import { nanoid } from 'nanoid'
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
  // An explicit general chat (null) must never inherit the active editor on first send.
  document?: AskSessionDocument | null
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
  get: (key: string) => Promise<unknown>
  compareAndSet: (
    key: string,
    expectedRevision: number,
    state: AskWorkspaceSessionsState,
  ) => Promise<boolean>
}

const sharedStore = new LazyStore(ASK_HISTORY_STORE_FILE, { defaults: {}, autoSave: false })
const historyStore: AskHistoryStore = {
  get: (key) => sharedStore.get(key),
  compareAndSet: (key, expectedRevision, state) =>
    invoke<boolean>('save_ask_history', { key, expectedRevision, state }),
}

export class AskSessionLimitError extends Error {
  constructor() {
    super('Ask session limit reached')
  }
}

function createEmptySessionRecord(document?: AskSessionDocument | null): AskSessionRecord {
  const now = Date.now()
  return {
    id: nanoid(),
    title: '',
    document,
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

function normalizeSessionRecord(raw: unknown, seenIds: Set<string>): AskSessionRecord | undefined {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id || seenIds.has(raw.id)) {
    return undefined
  }
  seenIds.add(raw.id)
  const repository = normalizeStoredRepository(raw.repository)
  const createdAt =
    typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now()
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt
  const document = raw.document === null ? null : normalizeSessionDocument(raw.document)
  const title =
    typeof raw.title === 'string' && raw.title.trim()
      ? raw.title.trim()
      : deriveSessionTitle(repository)
  return {
    id: raw.id,
    title,
    document,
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
        sessions,
      }
    }
  }

  // Backward compatibility: migrate legacy v1 single-repository state into a session.
  const legacyRepository = normalizeStoredRepository(value)
  const initial = createEmptySessionRecord()
  // Before the first v2 write, every reader must identify the same legacy thread.
  initial.id = 'initial'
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

function mergeLegacyMessages(
  existing: ExportedMessageRepository,
  legacy: ExportedMessageRepository,
): ExportedMessageRepository {
  const migrationIds = new Set(legacy.messages.map(({ message }) => message.id))
  const existingIds = new Set(existing.messages.map(({ message }) => message.id))
  const existingIsMigrationSubset = existing.messages.every(({ message }) =>
    migrationIds.has(message.id),
  )
  const mergedMessages = [
    ...existing.messages,
    ...legacy.messages.filter(({ message }) => !existingIds.has(message.id)),
  ]
  const headId = existingIsMigrationSubset ? legacy.headId : (existing.headId ?? legacy.headId)
  return {
    messages: mergedMessages,
    ...(headId ? { headId } : {}),
  }
}

function activeRepository(state: AskWorkspaceSessionsState): ExportedMessageRepository {
  const active = state.sessions.find((session) => session.id === state.activeSessionId)
  return active?.repository ?? { messages: [] }
}

function sessionsToKeepOnCreate(state: AskWorkspaceSessionsState) {
  // Only replace this window's active, untitled empty draft. Another window
  // may still be composing in a different empty session.
  const remaining = state.sessions.filter(
    (session) =>
      session.id !== state.activeSessionId ||
      session.title.length > 0 ||
      session.repository.messages.length > 0,
  )
  if (remaining.length >= ASK_HISTORY_MAX_SESSIONS) throw new AskSessionLimitError()
  return remaining
}

type HistoryUpdate = (state: AskWorkspaceSessionsState) => AskWorkspaceSessionsState | undefined
type VersionedHistory = {
  revision: number
  state: AskWorkspaceSessionsState
  needsMigration?: boolean
}
const MAX_HISTORY_WRITE_ATTEMPTS = 8

export class TauriAskThreadHistoryAdapter implements ThreadHistoryAdapter {
  private operation = Promise.resolve()
  private clearedAt = Number.NEGATIVE_INFINITY
  private cachedHistory?: VersionedHistory
  private cachedSnapshot: AskSessionsSnapshot = { activeSessionId: '', sessions: [] }
  private listeners = new Set<() => void>()

  constructor(
    readonly workspaceKey: string,
    private readonly store: AskHistoryStore = historyStore,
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

  async load(): Promise<ExportedMessageRepository> {
    return activeRepository(await this.transact())
  }

  async listSessions(): Promise<AskSessionsSnapshot> {
    await this.transact()
    return this.cachedSnapshot
  }

  async checkSessionCapacity(): Promise<void> {
    sessionsToKeepOnCreate(await this.transact())
  }

  async createSession(document?: AskSessionDocument) {
    const created = createEmptySessionRecord(document ?? null)
    await this.transact((state) => ({
      version: 2,
      activeSessionId: created.id,
      sessions: [created, ...sessionsToKeepOnCreate(state)],
    }))
    this.clearedAt = created.createdAt
    return { session: toSessionSummary(created), repository: created.repository }
  }

  async switchSession(sessionId: string) {
    const state = await this.transact((current) => {
      if (!current.sessions.some((session) => session.id === sessionId)) return
      return { ...current, activeSessionId: sessionId }
    })
    const target = state.sessions.find((session) => session.id === sessionId)
    return target ? { session: toSessionSummary(target), repository: target.repository } : undefined
  }

  async deleteSession(sessionId: string) {
    return this.deleteSessions((session) => session.id === sessionId)
  }

  async deleteSessionsByDocumentKey(
    documentKey: string | undefined,
    confirmedIds: readonly string[],
  ) {
    const confirmed = new Set(confirmedIds)
    return this.deleteSessions(
      (session) => confirmed.has(session.id) && session.document?.key === documentKey,
    )
  }

  private async deleteSessions(matches: (session: AskSessionRecord) => boolean) {
    let switchedActive = false
    const state = await this.transact((current) => {
      const sessions = current.sessions.filter((session) => !matches(session))
      switchedActive = current.sessions.some(
        (session) => session.id === current.activeSessionId && matches(session),
      )
      if (sessions.length === current.sessions.length) return
      if (sessions.length === 0) sessions.push(createEmptySessionRecord())
      const activeSessionId = switchedActive
        ? [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)[0].id
        : current.activeSessionId
      return { version: 2, activeSessionId, sessions }
    })
    return {
      ...this.cachedSnapshot,
      repository: activeRepository(state),
      switchedActive,
    }
  }

  async assignSessionDocument(sessionId: string, document?: AskSessionDocument): Promise<void> {
    await this.updateSession(sessionId, (target) => ({ ...target, document: document ?? null }))
  }

  async renameSession(sessionId: string, title: string): Promise<void> {
    await this.updateSession(sessionId, (target) => ({
      ...target,
      title: title.trim() || deriveSessionTitle(target.repository),
    }))
  }

  async append(
    item: ExportedMessageRepositoryItem,
    activeDocument?: AskSessionDocument,
  ): Promise<void> {
    if (item.message.createdAt.getTime() < this.clearedAt) return
    await this.updateSession(
      undefined,
      (active) => {
        if (item.message.createdAt.getTime() < this.clearedAt) return
        const messages = [...active.repository.messages]
        // Don't restore a reply whose question was deleted in a different window.
        if (
          item.message.role === 'assistant' &&
          item.parentId &&
          !messages.some(({ message }) => message.id === item.parentId)
        ) {
          return
        }
        const firstQuestion = messages.length === 0 && item.message.role === 'user'
        const existingIndex = messages.findIndex(({ message }) => message.id === item.message.id)
        if (existingIndex >= 0) messages[existingIndex] = item
        else messages.push(item)
        const repository = pruneAskHistory({ messages, headId: item.message.id })
        return {
          ...active,
          document:
            firstQuestion && active.document === undefined ? activeDocument : active.document,
          title: active.title || deriveSessionTitle(repository),
          updatedAt: Date.now(),
          repository,
        }
      },
      { createIfMissing: item.message.role === 'user' },
    )
  }

  async delete(items: ExportedMessageRepositoryItem[]): Promise<void> {
    if (items.length === 0) return
    const removedIds = new Set(items.map(({ message }) => message.id))
    await this.updateSession(undefined, (active) => {
      const repository = pruneAskHistory(deleteHistoryMessages(active.repository, removedIds))
      return {
        ...active,
        title: deriveSessionTitle(repository),
        updatedAt: Date.now(),
        repository,
      }
    })
  }

  async clear(): Promise<void> {
    this.clearedAt = Date.now()
    await this.updateSession(undefined, (active) => ({
      ...active,
      title: '',
      updatedAt: Date.now(),
      repository: { messages: [] },
    }))
  }

  async mergeLegacy(legacy: ExportedMessageRepository): Promise<void> {
    await this.updateSession(undefined, (active) => {
      const repository = pruneAskHistory(mergeLegacyMessages(active.repository, legacy))
      return {
        ...active,
        title: active.title || deriveSessionTitle(repository),
        updatedAt: Date.now(),
        repository,
      }
    })
  }

  async setHead(headId: string | null | undefined): Promise<void> {
    await this.updateSession(
      undefined,
      (active) => {
        const { repository } = active
        if (headId && !repository.messages.some(({ message }) => message.id === headId)) return
        if (repository.headId === (headId ?? undefined)) return
        return { ...active, repository: { ...repository, headId: headId ?? undefined } }
      },
      { notify: false },
    )
  }

  private async updateSession(
    sessionId: string | undefined,
    update: (session: AskSessionRecord) => AskSessionRecord | undefined,
    { notify = true, createIfMissing = false } = {},
  ): Promise<void> {
    await this.transact((state) => {
      const id = sessionId ?? state.activeSessionId
      const target = state.sessions.find((session) => session.id === id)
      if (!target && !createIfMissing) return
      const updated = update(target ?? createEmptySessionRecord())
      if (!updated) return
      if (!target) {
        // Only a new user message may replace a chat deleted in another window.
        return {
          version: 2,
          activeSessionId: updated.id,
          sessions: [updated, ...sessionsToKeepOnCreate(state)],
        }
      }
      return {
        ...state,
        sessions: state.sessions.map((session) => (session === target ? updated : session)),
      }
    }, notify)
  }

  private async readHistory(key: string): Promise<VersionedHistory> {
    const value = await this.store.get(key)
    if (value === undefined) {
      // v1.4.2 rewrites its entire single conversation. Copy that repository (or
      // an earlier multi-session preview) once, leaving the original key intact.
      const legacy = await this.store.get(`workspace:${encodeURIComponent(this.workspaceKey)}`)
      return {
        revision: 0,
        state: normalizeWorkspaceSessionsState(legacy),
        needsMigration: legacy !== undefined,
      }
    }
    const revision = isRecord(value) && typeof value.revision === 'number' ? value.revision : 0
    return { revision, state: normalizeWorkspaceSessionsState(value) }
  }

  private publishSnapshot(state: AskWorkspaceSessionsState) {
    this.cachedSnapshot = {
      activeSessionId: state.activeSessionId,
      sessions: [...state.sessions].sort((a, b) => b.updatedAt - a.updatedAt).map(toSessionSummary),
    }
    this.listeners.forEach((listener) => listener())
  }

  // Reads refresh the cache. Writes reuse it only if the native store still has
  // that revision. On conflict, replay the edit against the latest history.
  private transact(update?: HistoryUpdate, notify = true): Promise<AskWorkspaceSessionsState> {
    const result = this.operation.then(async () => {
      const key = `workspace:v2:${encodeURIComponent(this.workspaceKey)}`
      for (let attempt = 0; attempt < MAX_HISTORY_WRITE_ATTEMPTS; attempt += 1) {
        const { state, revision, needsMigration } =
          update && this.cachedHistory ? this.cachedHistory : await this.readHistory(key)
        // The persisted selection is only the default for a newly opened window.
        const activeSessionId = this.cachedSnapshot.activeSessionId || state.activeSessionId
        const local = { ...state, activeSessionId }
        const next = update?.(local)
        // The versioned record is also the migration marker. A competing
        // window's first write wins and the losing window reloads it below.
        const candidate = next ?? (needsMigration ? state : undefined)
        if (candidate) {
          const saved = candidate.sessions.some((session) => session.id === candidate.activeSessionId)
            ? candidate
            : { ...candidate, activeSessionId: candidate.sessions[0].id }
          if (!(await this.store.compareAndSet(key, revision, saved))) {
            this.cachedHistory = undefined
            continue
          }
          this.cachedHistory = { revision: revision + 1, state: saved }
        } else {
          this.cachedHistory = { revision, state }
        }
        if (notify) this.publishSnapshot(next ?? local)
        return next ?? local
      }
      throw new Error('Ask history changed repeatedly while saving')
    })
    this.operation = result.then(
      () => undefined,
      () => undefined,
    )
    return result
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
    options.store,
  )
  await adapter.mergeLegacy(migration.repository)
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
