import { describe, expect, it, vi } from 'vitest'

vi.mock('zens', () => ({ toast: { error: vi.fn() } }))
vi.mock('@/helper/logger', () => ({ logger: { error: vi.fn() } }))
vi.mock('@/services/windows', () => ({
  currentWebview: { setZoom: vi.fn() },
}))
vi.mock('@/i18n', () => ({
  changeLng: vi.fn(),
  i18n: { t: (key: string) => key },
  locales: { en: 'English', 'zh-CN': '简体中文' },
}))

import { changeLng } from '@/i18n'
import { logger } from '@/helper/logger'
import { toast } from 'zens'
import { getSettingMap } from './settingMap'

describe('AI setting map', () => {
  it('gives every provider tab a stable semantic id', () => {
    const providers = getSettingMap().ai.model.children.map((child) => child.providerId)

    expect(providers).toEqual(['openai', 'deepseek', 'ollama', 'google'])
  })

  it('keeps Ollama model configuration visible alongside discovery', () => {
    const ollama = getSettingMap().ai.model.children.find((child) => child.providerId === 'ollama')

    expect(ollama).toBeDefined()
    expect(ollama).toHaveProperty('models')
    expect(ollama).toHaveProperty('ApiBase')
    expect(ollama).toHaveProperty('requestHeaders')
  })

  it('defaults AI chat send shortcut to Enter with Shift+Enter as an option', () => {
    const sendShortcut = getSettingMap().ai.chat.sendShortcut

    expect(sendShortcut).toMatchObject({
      key: 'ai_chat_send_shortcut',
      type: 'select',
      defaultValue: 'enter',
    })
    expect(sendShortcut.options.map((option) => option.value)).toEqual(['enter', 'shift_enter'])
  })
})

describe('Editor setting map', () => {
  it('keeps visual first-line indentation optional and off by default', () => {
    expect(getSettingMap().editor.Style.firstLineIndent).toMatchObject({
      key: 'editor_first_line_indent',
      type: 'switch',
      defaultValue: false,
    })
  })

  it('enables preview tabs independently of the Markdown display mode', () => {
    expect(getSettingMap().editor.Tabs.enablePreview).toMatchObject({
      key: 'editor_enable_preview_tabs',
      type: 'switch',
      defaultValue: true,
    })
  })

  it('offers Preview as a Markdown default mode', () => {
    const options = getSettingMap().editor.Behavior.mdDefaultMode.options

    expect(options.map((option) => option.value)).toEqual([
      'wysiwyg',
      'sourceCode',
      'preview',
    ])
  })

  it('offers automatic and always-split live preview block behaviors', () => {
    const setting = getSettingMap().editor.Wysiwyg.livePreviewBlockBehavior

    expect(setting.key).toBe('wysiwyg_editor_live_preview_block_behavior')
    expect(setting.options.map((option) => option.value)).toEqual(['auto', 'always-split'])
  })

  it('separates source and embedded presentation while sharing editing behavior', () => {
    const { CodeEditing, SourceCode, EmbeddedCode, Style, Wysiwyg } = getSettingMap().editor
    expect(CodeEditing.indentSize.options.map((option) => option.value)).toEqual([
      'default', '2', '4', '8',
    ])
    expect(CodeEditing.whitespace.options.map((option) => option.value)).toEqual([
      'off', 'trailing', 'all',
    ])
    for (const [scope, group] of [['source', SourceCode], ['embedded', EmbeddedCode]] as const) {
      expect(group.lineWrap.key).toBe(`${scope}_code_editor_line_wrap`)
      expect(group.lineWrap.defaultValue).toBe('default')
      expect(group.lineNumbers.options.map((option) => option.value)).toEqual([
        'default', 'off', 'all', 'sparse',
      ])
      expect(group.highlightActiveLine.options.map((option) => option.value)).toEqual([
        'default', 'on', 'off',
      ])
    }
    expect(SourceCode.sourceFontSize.key).toBe('editor_source_font_size')
    expect(Style).not.toHaveProperty('sourceFontSize')
    expect(Wysiwyg).not.toHaveProperty('mdDefaultMode')
    expect(EmbeddedCode.fontSize).toMatchObject({
      key: 'editor_code_font_size', optionalValue: { initial: 14 }, scope: [12, 40],
    })
    expect(EmbeddedCode.lineHeight).toMatchObject({
      key: 'editor_code_line_height', optionalValue: { initial: 1.6 },
      saveToString: true, step: 0.1, scope: [1, 2],
    })
  })
})

describe('General setting map', () => {
  it('enables opening standalone files in new windows by default', () => {
    expect(getSettingMap().general.App.open_file_in_new_window).toMatchObject({
      key: 'open_file_in_new_window',
      type: 'switch',
      defaultValue: true,
    })
  })

  it('reports a failed language change after saving the preference', async () => {
    const failure = new Error('language chunk unavailable')
    vi.mocked(changeLng).mockRejectedValueOnce(failure)
    await getSettingMap().general.Misc.language.afterWrite('tr')
    expect(logger.error).toHaveBeenCalledWith(expect.any(String), failure)
    expect(toast.error).toHaveBeenCalledWith('settings.general.misc.language.load_failed')
  })

  it('uses a translation key for the file-exclusion placeholder', () => {
    expect(getSettingMap().general.Misc.fileExcludePatterns.placeholderI18nKey).toBe(
      'settings.general.misc.file_exclude_patterns.placeholder',
    )
  })
})

describe('Export setting map', () => {
  it('registers the compact Pandoc export page', () => {
    expect(getSettingMap().export).toMatchObject({
      i18nKey: 'settings.export.label',
      iconName: 'ri-file-transfer-line',
      desc: { i18nKey: 'settings.export.desc' },
    })
  })
})


describe('Dock startup settings', () => {
  it('offers each side assigned panels in their saved order', () => {
    const { Startup } = getSettingMap({}, undefined, {
      left: ['toc', 'explorer', 'search'], right: ['bookmarks', 'ai'],
    }).general
    expect(Startup.leftStartup.options.map(({ value }) => value)).toEqual(['restore', 'toc', 'explorer', 'search'])
    expect(Startup.rightStartup.options.map(({ value }) => value)).toEqual(['restore', 'bookmarks', 'ai'])
  })

  it('only offers restore for a side with no assigned panels', () => {
    const { Startup } = getSettingMap({}, undefined, {
      left: ['explorer', 'search', 'bookmarks', 'toc', 'ai'], right: [],
    }).general
    expect(Startup.rightStartup.options.map(({ value }) => value)).toEqual(['restore'])
  })
})


describe('Update settings', () => {
  it('keeps notification checks separate from general settings with an hourly default', () => {
    const settings = getSettingMap()
    expect(settings.general.App).not.toHaveProperty('auto_update')
    expect(settings.updates.Checks.interval).toMatchObject({
      key: 'update_check_interval', defaultValue: '60',
    })
    expect(settings.updates.Checks.interval.options.map(({ value }) => value)).toEqual([
      '0', '60', '120', '240',
    ])
  })
})
