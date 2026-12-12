import { create } from 'zustand'
import { parseAIModelKey } from './aiProvidersService'
import type { AIModelKey } from './aiProvidersService'
import { normalizeAIReasoningEffort, type AIReasoningEffort } from './aiReasoning'

export const AI_MODEL_PREFERENCE_STORAGE_KEY = 'markflowy-ai-profile-v1'

type StoredAIModelPreference = {
  selectedModelKey?: AIModelKey
  reasoningEffort?: AIReasoningEffort
}

function getStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

function readStoredPreference(): {
  selectedModelKey?: AIModelKey
  reasoningEffort: AIReasoningEffort
} {
  const storage = getStorage()
  if (!storage) return { reasoningEffort: 'default' }

  try {
    const parsed = JSON.parse(
      storage.getItem(AI_MODEL_PREFERENCE_STORAGE_KEY) ?? '{}',
    ) as StoredAIModelPreference | null
    return {
      selectedModelKey: parseAIModelKey(parsed?.selectedModelKey)
        ? parsed?.selectedModelKey
        : undefined,
      reasoningEffort: normalizeAIReasoningEffort(parsed?.reasoningEffort),
    }
  } catch {
    return { reasoningEffort: 'default' }
  }
}

function writeStoredPreference(
  selectedModelKey?: AIModelKey,
  reasoningEffort: AIReasoningEffort = 'default',
) {
  const storage = getStorage()
  if (!storage) return

  try {
    if (selectedModelKey || reasoningEffort !== 'default') {
      const payload: StoredAIModelPreference = {
        ...(selectedModelKey ? { selectedModelKey } : {}),
        ...(reasoningEffort !== 'default' ? { reasoningEffort } : {}),
      }
      storage.setItem(AI_MODEL_PREFERENCE_STORAGE_KEY, JSON.stringify(payload))
    } else {
      storage.removeItem(AI_MODEL_PREFERENCE_STORAGE_KEY)
    }
  } catch {
    // The preference is best-effort (for example private-mode storage can
    // throw); the in-memory selection remains usable for this session.
  }
}

type AIModelPreferenceStore = {
  selectedModelKey?: AIModelKey
  reasoningEffort: AIReasoningEffort
  setSelectedModelKey: (modelKey?: AIModelKey) => void
  setReasoningEffort: (effort: AIReasoningEffort) => void
}

const initialPreference = readStoredPreference()

export const useAIModelPreference = create<AIModelPreferenceStore>((set, get) => ({
  selectedModelKey: initialPreference.selectedModelKey,
  reasoningEffort: initialPreference.reasoningEffort,
  setSelectedModelKey: (selectedModelKey) => {
    if (selectedModelKey && !parseAIModelKey(selectedModelKey)) {
      throw new Error(`Invalid AI model key: ${selectedModelKey}`)
    }
    writeStoredPreference(selectedModelKey, get().reasoningEffort)
    set({ selectedModelKey })
  },
  setReasoningEffort: (effort) => {
    const normalized = normalizeAIReasoningEffort(effort)
    writeStoredPreference(get().selectedModelKey, normalized)
    set({ reasoningEffort: normalized })
  },
}))

export function getPreferredAIModelKey(): AIModelKey | undefined {
  return useAIModelPreference.getState().selectedModelKey
}

export function setPreferredAIModelKey(modelKey: AIModelKey): void {
  useAIModelPreference.getState().setSelectedModelKey(modelKey)
}

export function clearPreferredAIModelKey(): void {
  useAIModelPreference.getState().setSelectedModelKey(undefined)
}

export function getPreferredAIReasoningEffort(): AIReasoningEffort {
  return useAIModelPreference.getState().reasoningEffort
}

export function setPreferredAIReasoningEffort(effort: AIReasoningEffort): void {
  useAIModelPreference.getState().setReasoningEffort(effort)
}
