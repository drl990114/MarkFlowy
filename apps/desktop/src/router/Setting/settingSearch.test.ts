import { describe, expect, it, vi } from 'vitest'
import { getSettingMap } from './settingMap'
import {
  createSettingSearchIndex,
  filterSettingSearchEntries,
} from './settingSearch'

vi.mock('@/services/windows', () => ({
  currentWebview: { setZoom: vi.fn() },
}))

const translations: Record<string, string> = {
  'settings.general.label': 'General',
  'settings.general.autosave.label': 'Auto Save',
  'settings.general.autosave.autosaveInterval.label': 'Save interval',
  'settings.general.autosave.autosaveInterval.desc': 'How often files are saved',
  'settings.ai.label': 'AI',
  'settings.ai.model.label': 'Provider',
  'settings.ai.Google.label': 'Google',
  'settings.ai.Google.api_key.label': 'API key',
  'settings.display.theme.dark_theme.label': 'Dark theme',
  'settings.display.theme.dark_theme.desc': 'Theme used in dark mode',
  'settings.themeStore.label': 'Theme Store',
  'settings.export.label': 'Export',
  'settings.export.pdf.label': 'PDF export',
  'settings.export.pdf.executable.label': 'PDF export browser',
  'settings.export.pdf.executable.desc': 'Chrome, Chromium or Edge browser for PDF bookmarks',
}

const translate = (key: string) => translations[key] ?? key

describe('settings search index', () => {
  const entries = createSettingSearchIndex(getSettingMap(), translate)

  it('reuses translated labels for every query and refreshes them for the next language', () => {
    const t = vi.fn(translate)
    const index = createSettingSearchIndex(getSettingMap(), t)
    const labels = new Set(t.mock.calls.map(([key]) => key))
    expect(t).toHaveBeenCalledTimes(labels.size)
    t.mockClear()
    for (const query of ['save', 'save interval', 'general', 'google']) {
      expect(filterSettingSearchEntries(index, query).length).toBeGreaterThan(0)
    }
    expect(t).not.toHaveBeenCalled()

    const localized = createSettingSearchIndex(getSettingMap(), (key) => {
      if (key === 'settings.general.autosave.autosaveInterval.label') return 'İlk satır'
      if (key === 'settings.general.label') return 'Yapı'
      return translate(key)
    })
    for (const query of ['ilk satır', 'İlk Satır', 'ILK SATIR', 'I\u0307lk satir']) {
      expect(filterSettingSearchEntries(localized, query)).toContainEqual(
        expect.objectContaining({ settingKey: 'autosave_interval', title: 'İlk satır' }),
      )
    }
    expect(filterSettingSearchEntries(localized, 'api key').length).toBeGreaterThan(0)
    expect(filterSettingSearchEntries(localized, 'API').map((entry) => entry.categoryKey))
      .not.toContain('general')
    expect(filterSettingSearchEntries(localized, 'save interval')).toEqual([])
  })

  it('finds an ASCII initialism typed with a Turkish dotless i when no literal result exists', () => {
    const index = createSettingSearchIndex(getSettingMap(), (key) =>
      key === 'settings.ai.Google.api_key.label' ? 'API Anahtarı' : translate(key),
    )
    expect(filterSettingSearchEntries(index, 'apı anahtarı')).toContainEqual(
      expect.objectContaining({ title: 'API Anahtarı' }),
    )
  })

  it.each(['Görünüm', 'الأول'])('matches canonically equivalent %s labels without changing the title', (word) => {
    for (const title of [word, word.normalize('NFD')]) {
      const localized = createSettingSearchIndex(getSettingMap(), (key) =>
        key === 'settings.general.autosave.autosaveInterval.label' ? title : translate(key),
      )
      for (const query of [word, word.normalize('NFD')]) {
        expect(filterSettingSearchEntries(localized, query)).toContainEqual(
          expect.objectContaining({ settingKey: 'autosave_interval', title }),
        )
      }
    }
  })

  it('matches field titles and descriptions and preserves their path', () => {
    const titleResult = filterSettingSearchEntries(entries, 'save interval').find(
      (entry) => entry.settingKey === 'autosave_interval',
    )
    const descriptionResult = filterSettingSearchEntries(entries, 'how often').find(
      (entry) => entry.settingKey === 'autosave_interval',
    )

    expect(titleResult).toBeDefined()
    expect(descriptionResult).toBeDefined()
    expect(titleResult!.path).toEqual(['General', 'Auto Save'])
  })

  it('keeps provider identity so a result can open and focus the right AI tab', () => {
    const result = entries.find((entry) => entry.settingKey === 'extensions_google_apikey')

    expect(result).toMatchObject({
      categoryKey: 'ai',
      childId: 'google',
      settingKey: 'extensions_google_apikey',
    })
    expect(result!.path).toEqual(['AI', 'Provider', 'Google'])
  })

  it('includes fields rendered outside the declarative setting map', () => {
    const results = filterSettingSearchEntries(entries, 'dark theme')

    expect(results).toContainEqual(
      expect.objectContaining({ categoryKey: 'display', settingKey: 'dark_theme' }),
    )
  })

  it('returns no results for a blank query', () => {
    expect(filterSettingSearchEntries(entries, '   ')).toEqual([])
  })

  it('finds Theme Store as a separate settings category', () => {
    expect(getSettingMap()).toHaveProperty('themeStore')
    expect(filterSettingSearchEntries(entries, 'Theme Store')).toContainEqual(
      expect.objectContaining({ categoryKey: 'themeStore', kind: 'category' }),
    )
  })

  it('finds the PDF browser setting from browser names and reveals the PDF group', () => {
    const result = filterSettingSearchEntries(entries, 'chromium').find(
      (entry) => entry.settingKey === 'pdf_browser_executable_path',
    )
    expect(result).toMatchObject({ categoryKey: 'export', groupKey: 'pdf' })
    expect(result!.path).toEqual(['Export', 'PDF export'])
  })
})
