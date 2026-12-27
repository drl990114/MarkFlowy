import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import i18n, { changeLng, i18nInit } from '../../../../packages/i18n/src/desktop'

beforeEach(async () => {
  await i18nInit({ lng: 'tr' })
})

afterEach(() => {
  vi.doUnmock('../../../../locales/ar-EG.json')
  vi.doUnmock('../../../../locales/vi.json')
  vi.doUnmock('../../../../locales/fr-FR.json')
})

it('supersedes an earlier choice when returning to the active language without notifying every editor', async () => {
  const changed = vi.fn()
  i18n.on('languageChanged', changed)
  try {
    const prior = changeLng('ja')
    await changeLng('tr')
    await prior
    await changeLng('tr')
    expect(i18n.language).toBe('tr')
    expect(changed).not.toHaveBeenCalled()
    i18n.removeResourceBundle('tr', 'translation')
    await changeLng('tr')
    expect(i18n.t('quick_open.title')).toBe('Hızlı Aç')
    expect(changed).toHaveBeenCalledOnce()
  } finally {
    i18n.off('languageChanged', changed)
  }
})

it('ignores superseded chunk failures but reports the current failure and permits retry', async () => {
  vi.doMock('../../../../locales/ar-EG.json', () => { throw new Error('chunk unavailable') })
  const previous = changeLng('ar-EG')
  await changeLng('tr')
  await expect(previous).resolves.toBeTypeOf('function')
  await expect(changeLng('ar-EG')).rejects.toThrow()
  expect(i18n.language).toBe('tr')
  vi.doUnmock('../../../../locales/ar-EG.json')
  await changeLng('ar-EG')
  expect(i18n.language).toBe('ar-EG')
  expect(i18n.t('toolbar.bold')).toBe('عريض')
})

it('reports the same failed switch to the settings panel and its concurrent window refresh, then retries once', async () => {
  vi.doMock('../../../../locales/vi.json', () => { throw new Error('chunk unavailable') })
  const selection = changeLng('vi')
  const refresh = changeLng('vi')
  const results = await Promise.allSettled([selection, refresh])
  expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected'])
  expect(i18n.language).toBe('tr')

  vi.doUnmock('../../../../locales/vi.json')
  const changed = vi.fn()
  i18n.on('languageChanged', changed)
  try {
    await Promise.all([changeLng('vi'), changeLng('vi')])
    expect(i18n.language).toBe('vi')
    expect(changed).toHaveBeenCalledExactlyOnceWith('vi')
  } finally {
    i18n.off('languageChanged', changed)
  }
})

it('ignores a superseded failure for both callers even when that language is selected again', async () => {
  vi.doMock('../../../../locales/fr-FR.json', () => { throw new Error('chunk unavailable') })
  const first = changeLng('frFR')
  const refresh = changeLng('frFR')
  const current = changeLng('tr')
  const retry = changeLng('frFR')
  const results = await Promise.allSettled([first, refresh, current, retry])
  expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled', 'rejected'])
  expect(i18n.language).toBe('tr')
})
