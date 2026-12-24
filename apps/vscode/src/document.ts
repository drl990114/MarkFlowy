import type { EditorSettings } from './editor-settings.ts'

export type HistoryDirection = 'undo' | 'redo'

export interface Snapshot {
  type: 'snapshot'
  version: number
  text: string
  eol: '\n' | '\r\n'
  history?: HistoryDirection
}

export interface Edit {
  type: 'edit'
  version: number
  start: number
  end: number
  text: string
}

export type HostMessage =
  | Snapshot
  | { type: 'settings'; settings: EditorSettings }
  | { type: 'revealAnchor'; fragment: string }
  | { type: 'rejected' }
  | { type: 'draftOpened'; ok: boolean }
  | { type: 'flush'; id: number }
export type ViewMessage =
  | Edit
  | { type: 'ready' }
  | { type: 'openLink'; href: string }
  | { type: 'anchorNotFound' }
  | { type: 'closeOutline' }
  | { type: 'recoverDraft'; text: string }
  | { type: HistoryDirection }
  | { type: 'flushed'; id: number; ok: boolean }

// VS Code uses UTF-16 offsets. positionAt cannot represent the middle of CRLF.
export function isBoundary(text: string, offset: number) {
  const previous = text.charCodeAt(offset - 1)
  const next = text.charCodeAt(offset)
  return (
    !(previous === 13 && next === 10) &&
    !(previous >= 0xd800 && previous <= 0xdbff && next >= 0xdc00 && next <= 0xdfff)
  )
}

export function isValidEdit(message: unknown, version: number, source: string): message is Edit {
  if (!message || typeof message !== 'object') return false
  const edit = message as Partial<Edit>
  const { start, end, text } = edit
  return (
    edit.type === 'edit' &&
    edit.version === version &&
    typeof start === 'number' &&
    Number.isSafeInteger(start) &&
    typeof end === 'number' &&
    Number.isSafeInteger(end) &&
    start >= 0 &&
    end >= start &&
    end <= source.length &&
    isBoundary(source, start) &&
    isBoundary(source, end) &&
    typeof text === 'string' &&
    source.slice(start, end) !== text
  )
}
