import useLayoutStore from '@/stores/useLayoutStore'
import { create } from 'zustand'

export interface PendingAIQuote {
  id: number
  text: string
  fileName?: string
}

interface AIQuoteBridgeStore {
  pendingQuote: PendingAIQuote | null
  enqueueQuote: (quote: Omit<PendingAIQuote, 'id'>) => void
  consumeQuote: (id: number) => void
}

let quoteSequence = 0

export const useAIQuoteBridge = create<AIQuoteBridgeStore>((set) => ({
  pendingQuote: null,
  enqueueQuote: ({ text, fileName }) => {
    const trimmed = text.trim()
    if (!trimmed) return
    quoteSequence += 1
    set({
      pendingQuote: {
        id: quoteSequence,
        text: trimmed,
        ...(fileName ? { fileName } : {}),
      },
    })
  },
  consumeQuote: (id) =>
    set((state) => (state.pendingQuote?.id === id ? { pendingQuote: null } : state)),
}))

export function formatQuoteForAiComposer(
  selectedText: string,
  existingDraft: string,
  fileName?: string,
): string {
  const normalized = selectedText.replace(/\r\n/g, '\n').trim()
  if (!normalized) return existingDraft

  const quotedLines = normalized
    .split('\n')
    .map((line) => (line.trim() ? `> ${line}` : '>'))
    .join('\n')
  const header = fileName ? `> **${fileName}**\n` : ''
  const block = `${header}${quotedLines}\n\n`

  const trimmedDraft = existingDraft.trimEnd()
  return trimmedDraft ? `${trimmedDraft}\n\n${block}` : block
}

export function quoteTextToAi(payload: { text: string; fileName?: string }): void {
  const trimmed = payload.text.trim()
  if (!trimmed) return
  useLayoutStore.getState().openDockPanel('ai')
  useAIQuoteBridge.getState().enqueueQuote({
    text: trimmed,
    fileName: payload.fileName,
  })
}
