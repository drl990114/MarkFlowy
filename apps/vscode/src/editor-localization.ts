import type { CapricornLocalizationAdapter } from '@drl990114/capricorn-runtime'
import { createInstance } from 'i18next'
import * as ar from '../../../locales/ar-EG.json'
import * as en from '../../../locales/en.json'
import * as es from '../../../locales/es.json'
import * as fr from '../../../locales/fr-FR.json'
import * as ja from '../../../locales/ja.json'
import * as pt from '../../../locales/pt-BR.json'
import * as ru from '../../../locales/ru.json'
import * as tr from '../../../locales/tr.json'
import * as vi from '../../../locales/vi.json'
import * as zh from '../../../locales/zh-CN.json'
import type { EditorLanguage } from './editor-settings.ts'

// Use named JSON exports so esbuild can omit unrelated Desktop strings.
export const editorLabels = {
  en: { capricorn: en.capricorn, toolbar: en.toolbar, sidebar: en.sidebar, close: en.common.close },
  'zh-CN': {
    capricorn: zh.capricorn,
    toolbar: zh.toolbar,
    sidebar: zh.sidebar,
    close: zh.common.close,
  },
  ja: { capricorn: ja.capricorn, toolbar: ja.toolbar, sidebar: ja.sidebar, close: ja.common.close },
  'fr-FR': {
    capricorn: fr.capricorn,
    toolbar: fr.toolbar,
    sidebar: fr.sidebar,
    close: fr.common.close,
  },
  es: { capricorn: es.capricorn, toolbar: es.toolbar, sidebar: es.sidebar, close: es.common.close },
  'pt-BR': {
    capricorn: pt.capricorn,
    toolbar: pt.toolbar,
    sidebar: pt.sidebar,
    close: pt.common.close,
  },
  ru: { capricorn: ru.capricorn, toolbar: ru.toolbar, sidebar: ru.sidebar, close: ru.common.close },
  vi: { capricorn: vi.capricorn, toolbar: vi.toolbar, sidebar: vi.sidebar, close: vi.common.close },
  'ar-EG': {
    capricorn: ar.capricorn,
    toolbar: ar.toolbar,
    sidebar: ar.sidebar,
    close: ar.common.close,
  },
  tr: { capricorn: tr.capricorn, toolbar: tr.toolbar, sidebar: tr.sidebar, close: tr.common.close },
} satisfies Record<EditorLanguage, unknown>

export function createEditorLocalization(language: EditorLanguage) {
  const i18n = createInstance()
  void i18n.init({
    lng: language,
    initImmediate: false,
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
    resources: Object.fromEntries(
      Object.entries(editorLabels).map(([lng, labels]) => [lng, { translation: labels.capricorn }]),
    ),
  })
  const localization: CapricornLocalizationAdapter = {
    getLocale: () => i18n.language,
    getDirection: () => i18n.dir(),
    translate: ({ key, defaultValue, values }) => i18n.t(key, { defaultValue, ...values }),
    subscribe(listener) {
      i18n.on('languageChanged', listener)
      return () => i18n.off('languageChanged', listener)
    },
  }
  return {
    localization,
    setLanguage(next: EditorLanguage) {
      if (i18n.language !== next) void i18n.changeLanguage(next)
    },
  }
}
