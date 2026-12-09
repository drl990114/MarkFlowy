import type { streamText } from 'ai'
import type { AIProviderId } from './aiProvidersService'

export const AI_REASONING_EFFORTS = ['default', 'minimal', 'low', 'medium', 'high', 'max'] as const

export type AIReasoningEffort = (typeof AI_REASONING_EFFORTS)[number]

/**
 * Decouples UI effort options (keys) from the actual API parameter values (values).
 * A `null` value means omit the override and let the model use its server default.
 */
export type AIReasoningEffortMap = Partial<Record<AIReasoningEffort, string | null>>

export type AIStreamProviderOptions = Parameters<typeof streamText>[0]['providerOptions']

type ModelReasoningCatalogEntry = {
  match: (normalizedModelId: string) => boolean
  reasoningEfforts: AIReasoningEffortMap
}

const OPENAI_GPT5_EFFORTS: AIReasoningEffortMap = {
  default: null,
  minimal: 'minimal',
  low: 'low',
  medium: 'medium',
  high: 'high',
  max: 'xhigh',
}

const STANDARD_THREE_TIER_EFFORTS: AIReasoningEffortMap = {
  default: null,
  low: 'low',
  medium: 'medium',
  high: 'high',
}

const DEEPSEEK_REASONING_EFFORTS: AIReasoningEffortMap = {
  default: null,
  low: 'low',
  high: 'high',
  max: 'max',
}

const GEMINI_NEXT_EFFORTS: AIReasoningEffortMap = {
  default: null,
  minimal: 'minimal',
  low: 'low',
  medium: 'medium',
  high: 'high',
}

/**
 * Built-in model catalog for reasoning efforts.
 * Models not matched here return `undefined` so the UI hides the secondary effort menu
 * and requests fall back to server defaults.
 */
const MODEL_REASONING_CATALOG: Record<AIProviderId, readonly ModelReasoningCatalogEntry[]> = {
  openai: [
    {
      match: (id) => /^gpt-5(?:$|[.-])/.test(id),
      reasoningEfforts: OPENAI_GPT5_EFFORTS,
    },
    {
      match: (id) => /^o[134](?:$|[.-])/.test(id),
      reasoningEfforts: STANDARD_THREE_TIER_EFFORTS,
    },
    // Common reasoning models routed through OpenAI-compatible relays.
    {
      match: (id) =>
        id === 'deepseek-reasoner' ||
        /^deepseek-(?:r1|v4)(?:$|[.-])/.test(id) ||
        /^gemini-2\.5(?:$|[.-])/.test(id) ||
        /^gemini-[34](?:$|[.-])/.test(id) ||
        /^claude-(?:3[.-]7|4|sonnet-4|opus-4)/.test(id) ||
        /^grok-3-mini(?:$|[.-])/.test(id),
      reasoningEfforts: STANDARD_THREE_TIER_EFFORTS,
    },
  ],
  deepseek: [
    {
      match: (id) =>
        id === 'deepseek-reasoner' || /^deepseek-(?:r1|v4)(?:$|[.-])/.test(id),
      reasoningEfforts: DEEPSEEK_REASONING_EFFORTS,
    },
  ],
  google: [
    {
      match: (id) => /^gemini-[34](?:$|[.-])/.test(id),
      reasoningEfforts: GEMINI_NEXT_EFFORTS,
    },
    {
      match: (id) =>
        /^gemini-2\.5(?:$|[.-])/.test(id) && !id.includes('image') && !id.includes('tts'),
      reasoningEfforts: STANDARD_THREE_TIER_EFFORTS,
    },
  ],
  ollama: [],
}

function normalizeModelIdForLookup(modelId: string): string {
  const trimmed = modelId.trim().toLowerCase()
  const slashIndex = trimmed.lastIndexOf('/')
  return slashIndex >= 0 ? trimmed.slice(slashIndex + 1) : trimmed
}

export function normalizeAIReasoningEffort(value: unknown): AIReasoningEffort {
  return typeof value === 'string' &&
    (AI_REASONING_EFFORTS as readonly string[]).includes(value)
    ? (value as AIReasoningEffort)
    : 'default'
}

export function getModelReasoningEfforts(
  providerId: AIProviderId,
  modelId: string,
): AIReasoningEffortMap | undefined {
  const normalizedId = normalizeModelIdForLookup(modelId)
  if (!normalizedId) return undefined

  const entry = MODEL_REASONING_CATALOG[providerId].find((item) => item.match(normalizedId))
  return entry?.reasoningEfforts
}

export function getSupportedReasoningEfforts(
  providerId: AIProviderId,
  modelId: string,
): readonly AIReasoningEffort[] {
  const map = getModelReasoningEfforts(providerId, modelId)
  if (!map) return []

  return AI_REASONING_EFFORTS.filter((effort) => Object.hasOwn(map, effort))
}

export function resolveReasoningEffortForModel(
  providerId: AIProviderId,
  modelId: string,
  reasoningEffort?: AIReasoningEffort,
): AIReasoningEffort {
  const normalized = normalizeAIReasoningEffort(reasoningEffort)
  const supported = getSupportedReasoningEfforts(providerId, modelId)
  return supported.includes(normalized) ? normalized : 'default'
}

export function buildReasoningProviderOptions(
  providerId: AIProviderId,
  modelId: string,
  reasoningEffort?: AIReasoningEffort,
): AIStreamProviderOptions {
  const map = getModelReasoningEfforts(providerId, modelId)
  if (!map) return undefined

  const effort = resolveReasoningEffortForModel(providerId, modelId, reasoningEffort)
  const apiValue = map[effort]
  if (!apiValue) return undefined

  switch (providerId) {
    case 'openai':
      return {
        openai: {
          reasoningEffort: apiValue as 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max',
        },
      }
    case 'google':
      return {
        google: {
          thinkingConfig: {
            includeThoughts: true,
            thinkingLevel: apiValue as 'minimal' | 'low' | 'medium' | 'high',
          },
        },
      }
    case 'deepseek':
      return {
        deepseek: {
          reasoningEffort: apiValue as 'low' | 'high' | 'max',
        },
      }
    case 'ollama':
      return undefined
  }
}
