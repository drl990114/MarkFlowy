import { expect, it } from 'vitest'
import i18n, {
  changeLng,
  i18nInit,
  locales,
  reloadDesktopResources,
} from '../../../../packages/i18n/src/desktop'
import russian from '../../../../locales/ru.json'
import turkish from '../../../../locales/tr.json'
import editorRussian from '../../../../locales/editor/ru.json'
import editorTurkish from '../../../../locales/editor/tr.json'

it('initializes Russian, switches both dictionaries and retains Russian after resource reload', async () => {
  expect(locales.ru).toBe('Русский')
  await i18nInit({ lng: 'ru' })
  expect(Object.keys(i18n.services.resourceStore.data).sort()).toEqual(['en', 'ru'])
  expect(i18n.t('find_replace.match_case')).toBe('Учитывать регистр')
  expect(i18n.t('toolbar.undo')).toBe('Отмена')
  expect(i18n.t('blockType.heading', { level: 2 })).toBe('Заголовок 2')
  expect(i18n.t('find_replace.result_count', { current: 2, total: 5 })).toBe('2 из 5')
  await changeLng('en')
  expect(i18n.t('toolbar.undo')).toBe('Undo')
  await changeLng('ru')
  await reloadDesktopResources()
  expect(i18n.language).toBe('ru')
  expect(i18n.t('toolbar.undo')).toBe('Отмена')
  const legacy = await import('../../../../packages/i18n/src/index')
  expect(legacy.desktopResources.ru.translation).toEqual(russian)
  expect(legacy.editorResources.ru.translation).toEqual(editorRussian.editor)
  expect(legacy.default).toBe(i18n)
})

it('switches both Turkish dictionaries and restores LTR after Arabic without fallback', async () => {
  expect(locales.tr).toBe('Türkçe')
  await i18nInit({ lng: 'en' })
  i18n.removeResourceBundle('tr', 'translation')
  i18n.removeResourceBundle('ar-EG', 'translation')
  await changeLng('tr')
  expect(i18n.t('quick_open.title')).toBe('Hızlı Aç')
  expect(i18n.t('slashMenu.searchPlaceholder')).toBe('Menü öğelerinde ara...')
  expect(i18n.t('blockType.heading', { level: 3 })).toBe('Başlık 3')
  expect(i18n.t('settings.ai.provider.found', { total: 7 })).toContain('7 model')
  expect(i18n.t('capricorn.selectionToolbar.clear')).toBe('Biçimlendirmeyi temizle')
  expect(i18n.t('capricorn.codeBlock.copy')).toBe('Kodu kopyala')
  expect(i18n.t('capricorn.emoji.category.-1')).toBe('Son kullanılanlar')
  expect(i18n.t('capricorn.frontmatter.listValue', { index: 5 })).toBe('Liste değeri 5')
  await changeLng('ar-EG')
  expect(i18n.dir()).toBe('rtl')
  expect(i18n.t('toolbar.bold')).toBe('عريض')
  expect(i18n.t('capricorn.codeBlock.copy')).toBe('نسخ الكود')
  for (const key of ['file_deletion.permanent_title', 'file_deletion.trash_title']) {
    expect(i18n.t(key, { name: '.env' })).toContain('“\u2068.env\u2069”')
  }
  for (const key of ['zenMode.exitHint', 'capricorn.selection.selectAllHint', 'capricorn.selection.selectAllTableHint']) {
    expect(i18n.t(key, { shortcut: '⌘⇧F' })).toContain('\u2066⌘⇧F\u2069')
  }
  expect(i18n.t('capricorn.codeBlock.pressEnterToUse', { language: 'Nova++' }))
    .toContain('«\u2066Nova++\u2069»')
  expect(i18n.t('capricorn.codeMirror.replacedMatches').replace('$', '51')).toContain('51')
  expect(i18n.t('capricorn.emoji.category.-1')).toBe('المستخدمة مؤخرًا')
  expect(i18n.t('capricorn.frontmatter.listValue', { index: 12 })).toContain('12')
  expect(i18n.t('slashMenu.searchPlaceholder')).toBe('بحث في عناصر القائمة...')
  await changeLng('tr')
  await reloadDesktopResources()
  expect(i18n.language).toBe('tr')
  expect(i18n.dir()).toBe('ltr')
  expect(i18n.t('toolbar.bold')).toBe('Kalın')
  const legacy = await import('../../../../packages/i18n/src/index')
  expect(legacy.desktopResources.tr.translation).toEqual(turkish)
  expect(legacy.editorResources.tr.translation).toEqual(editorTurkish.editor)
})

function strings(object: object, prefix = ''): Record<string, string> {
  return Object.fromEntries(Object.entries(object).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key
    return typeof value === 'string' ? [[path, value]] : Object.entries(strings(value, path))
  }))
}

function checkMessages(base: object, translated: object) {
  const source = strings(base)
  const target = strings(translated)
  expect(Object.keys(target).sort()).toEqual(Object.keys(source).sort())
  const variables = (value: string) => (value.match(/\{\{[^}]+\}\}|\$\{[^}]+\}/g) ?? []).sort()
  for (const [key, value] of Object.entries(source)) {
    expect(target[key].trim(), key).not.toBe('')
    expect(variables(target[key]), key).toEqual(variables(value))
    if (key.startsWith('capricorn.codeMirror.')) {
      expect(target[key].split('$').length, key).toBe(value.split('$').length)
    }
  }
}

it.each(Object.keys(locales))('preserves both %s dictionaries and their substitution variables', async (language) => {
  const { desktopResources, editorResources } = await import('../../../../packages/i18n/src/index')
  checkMessages(desktopResources.en.translation, desktopResources[language].translation)
  checkMessages(editorResources.en.translation, editorResources[language].translation)
})
