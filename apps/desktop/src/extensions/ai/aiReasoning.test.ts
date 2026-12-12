import { describe, expect, it } from 'vitest'
import {
  buildReasoningProviderOptions,
  getModelReasoningEfforts,
  getSupportedReasoningEfforts,
  normalizeAIReasoningEffort,
  resolveReasoningEffortForModel,
} from './aiReasoning'

describe('AI reasoning options', () => {
  it('normalizes unknown values to default', () => {
    expect(normalizeAIReasoningEffort(undefined)).toBe('default')
    expect(normalizeAIReasoningEffort('off')).toBe('default')
    expect(normalizeAIReasoningEffort('minimal')).toBe('minimal')
    expect(normalizeAIReasoningEffort('low')).toBe('low')
    expect(normalizeAIReasoningEffort('medium')).toBe('medium')
    expect(normalizeAIReasoningEffort('high')).toBe('high')
    expect(normalizeAIReasoningEffort('max')).toBe('max')
  })

  it('returns model catalog reasoningEfforts for known reasoning models and hides menu for others', () => {
    expect(getSupportedReasoningEfforts('openai', 'gpt-5')).toEqual([
      'default',
      'minimal',
      'low',
      'medium',
      'high',
    ])
    expect(getModelReasoningEfforts('openai', 'gpt-5.2')?.max).toBe('xhigh')
    expect(getSupportedReasoningEfforts('openai', 'o3-mini')).toEqual([
      'default',
      'low',
      'medium',
      'high',
    ])
    expect(getSupportedReasoningEfforts('openai', 'claude-sonnet-4')).toEqual([
      'default',
      'low',
      'medium',
      'high',
    ])
    expect(getSupportedReasoningEfforts('openai', 'gpt-4o')).toEqual([])
    expect(getSupportedReasoningEfforts('deepseek', 'deepseek-reasoner')).toEqual([
      'default',
      'low',
      'high',
      'max',
    ])
    expect(getSupportedReasoningEfforts('deepseek', 'deepseek-chat')).toEqual([])
    expect(getSupportedReasoningEfforts('google', 'gemini-3-flash-preview')).toEqual([
      'default',
      'minimal',
      'low',
      'medium',
      'high',
    ])
    expect(getSupportedReasoningEfforts('google', 'gemini-2.5-pro')).toEqual([
      'default',
      'low',
      'medium',
      'high',
    ])
    expect(getSupportedReasoningEfforts('openai', 'custom-unknown-model')).toEqual([])
    expect(getSupportedReasoningEfforts('ollama', 'deepseek-r1:8b')).toEqual([])
  })

  it('falls back to Auto when switching to a model that does not support the current tier', () => {
    expect(resolveReasoningEffortForModel('deepseek', 'deepseek-reasoner', 'medium')).toBe(
      'default',
    )
    expect(resolveReasoningEffortForModel('deepseek', 'deepseek-reasoner', 'max')).toBe('max')
    expect(resolveReasoningEffortForModel('openai', 'gpt-4o', 'high')).toBe('default')
    expect(resolveReasoningEffortForModel('openai', 'o3', 'high')).toBe('high')
  })

  it('omits providerOptions when resolved reasoning effort is Auto or model has no reasoning catalog', () => {
    expect(buildReasoningProviderOptions('openai', 'o3', 'default')).toBeUndefined()
    expect(buildReasoningProviderOptions('openai', 'gpt-4o', 'high')).toBeUndefined()
    expect(buildReasoningProviderOptions('openai', 'unknown-model', 'high')).toBeUndefined()
    expect(buildReasoningProviderOptions('ollama', 'qwen3:8b', 'high')).toBeUndefined()
  })

  it.each(['gpt-5', 'gpt-5-mini', 'openai/gpt-5-nano-2025-08-07'])(
    'does not offer or send xhigh for %s',
    (model) => {
      expect(getSupportedReasoningEfforts('openai', model)).not.toContain('max')
      expect(buildReasoningProviderOptions('openai', model, 'max')).toBeUndefined()
      expect(buildReasoningProviderOptions('openai', model, 'minimal')).toEqual({
        openai: { reasoningEffort: 'minimal' },
      })
    },
  )

  it('only offers tiers supported by the selected model variant', () => {
    expect(getSupportedReasoningEfforts('openai', 'gpt-5.1')).toEqual([
      'default',
      'low',
      'medium',
      'high',
    ])
    expect(getSupportedReasoningEfforts('openai', 'gpt-5.2')).not.toContain('minimal')
    expect(getSupportedReasoningEfforts('google', 'gemini-3-pro-preview')).toEqual([
      'default',
      'low',
      'high',
    ])
    expect(getSupportedReasoningEfforts('google', 'gemini-3-pro-image-preview')).toEqual([])
  })

  it.each(['gemini-2.5-pro', 'models/gemini-2.5-flash', 'gemini-2.5-flash-lite'])(
    'uses increasing token budgets instead of thinking levels for %s',
    (model) => {
      const budgets = (['low', 'medium', 'high'] as const).map(
        (tier) => buildReasoningProviderOptions('google', model, tier)?.google.thinkingConfig,
      )
      expect(budgets).toEqual(
        [1024, 4096, 8192].map((thinkingBudget) => ({
          includeThoughts: true,
          thinkingBudget,
        })),
      )
      expect(buildReasoningProviderOptions('google', model, 'default')).toBeUndefined()
    },
  )

  it('decouples UI effort labels from provider API parameter values', () => {
    expect(buildReasoningProviderOptions('openai', 'gpt-5.2', 'max')).toEqual({
      openai: { reasoningEffort: 'xhigh' },
    })
    expect(buildReasoningProviderOptions('openai', 'o3', 'medium')).toEqual({
      openai: { reasoningEffort: 'medium' },
    })
    expect(buildReasoningProviderOptions('google', 'gemini-3-pro-preview', 'high')).toEqual({
      google: {
        thinkingConfig: {
          includeThoughts: true,
          thinkingLevel: 'high',
        },
      },
    })
    expect(buildReasoningProviderOptions('deepseek', 'deepseek-reasoner', 'max')).toEqual({
      deepseek: { reasoningEffort: 'max' },
    })
  })
})
