import type { InitOptions, Resource } from 'i18next'
import i18next, { addMissingResources, deepMerge, initialize } from './core'
import { locales, type Langs } from './types'

export * from './core'
export { default } from './core'

const loaders = {
  ru: () =>
    Promise.all([import('../../../locales/ru.json'), import('../../../locales/editor/ru.json')]),
  en: () =>
    Promise.all([import('../../../locales/en.json'), import('../../../locales/editor/en.json')]),
  cn: () =>
    Promise.all([import('../../../locales/zh-CN.json'), import('../../../locales/editor/cn.json')]),
  frFR: () =>
    Promise.all([
      import('../../../locales/fr-FR.json'),
      import('../../../locales/editor/frFR.json'),
    ]),
  es: () =>
    Promise.all([import('../../../locales/es.json'), import('../../../locales/editor/es.json')]),
  ja: () =>
    Promise.all([import('../../../locales/ja.json'), import('../../../locales/editor/ja.json')]),
  vi: () =>
    Promise.all([import('../../../locales/vi.json'), import('../../../locales/editor/vi.json')]),
  'pt-BR': () =>
    Promise.all([import('../../../locales/pt-BR.json'), import('../../../locales/editor/ptBR.json')]),
  'ar-EG': () =>
    Promise.all([import('../../../locales/ar-EG.json'), import('../../../locales/editor/arEG.json')]),
  tr: () =>
    Promise.all([import('../../../locales/tr.json'), import('../../../locales/editor/tr.json')]),
}
const pending = new Map<Langs, Promise<Record<string, unknown>>>()
const languageKey = (lng?: string): Langs =>
  lng && Object.prototype.hasOwnProperty.call(locales, lng) ? (lng as Langs) : 'en'

async function loadLanguage(lng: Langs): Promise<Resource> {
  let resource = pending.get(lng)
  if (!resource) {
    resource = loaders[lng]()
      .then(([desktop, editor]) => deepMerge(desktop.default, editor.default.editor))
      .catch((error: unknown) => {
        pending.delete(lng)
        throw error
      })
    pending.set(lng, resource)
  }
  // i18next removes namespaces in place. Keep the cached dictionary outside
  // the mutable wrapper so a removed bundle can be restored without a reload.
  return { [lng]: { translation: await resource } }
}

export async function i18nInit(options?: InitOptions) {
  const lng = languageKey(options?.lng)
  const resources = Object.assign(
    {},
    ...(await Promise.all([...new Set<Langs>(['en', lng])].map(loadLanguage))),
  ) as Resource
  await initialize({ ...options, lng, resources: { ...resources, ...options?.resources } })
}

let languageRequest = 0
let pendingChange: { lng: Langs; result: Promise<typeof i18next.t> } | undefined

export function changeLng(lng: Langs) {
  // Saving a preference also notifies the originating window. Share the
  // outcome so that a refresh cannot suppress the settings panel's error.
  if (pendingChange?.lng === lng) return pendingChange.result
  const request = ++languageRequest
  const result = applyLanguage(lng, request).finally(() => {
    if (request === languageRequest) pendingChange = undefined
  })
  pendingChange = { lng, result }
  return result
}

async function applyLanguage(lng: Langs, request: number) {
  // Returning to the current language still supersedes a pending selection.
  if (i18next.isInitialized && i18next.language === lng && i18next.hasResourceBundle(lng, 'translation')) {
    return i18next.t
  }
  let resources: Resource
  try {
    resources = await loadLanguage(lng)
  } catch (error) {
    if (request !== languageRequest) return i18next.t
    throw error
  }
  // A slow earlier selection must not replace the user's newer language.
  if (request !== languageRequest) return i18next.t
  if (!i18next.isInitialized) await i18nInit({ lng })
  else {
    addMissingResources(resources)
    await i18next.changeLanguage(lng)
  }
  return i18next.t
}

// Refresh only languages already in use. The Desktop HMR boundary calls this
// from the updated module, whose JSON imports point to Vite's latest resources.
export async function reloadDesktopResources() {
  if (!i18next.isInitialized) return

  const languages = (Object.keys(locales) as Langs[]).filter((lng) =>
    i18next.hasResourceBundle(lng, 'translation'),
  )
  pending.clear()
  const resources = await Promise.all(languages.map(loadLanguage))

  for (const resource of resources) {
    for (const [lng, namespaces] of Object.entries(resource)) {
      // Replacing the bundle also removes deleted keys while keeping other
      // namespaces and the shared i18next instance intact.
      i18next.removeResourceBundle(lng, 'translation')
      i18next.addResourceBundle(lng, 'translation', namespaces.translation)
    }
  }

  // Notify React and editor subscribers without changing the user's language,
  // including a language selected while the resources were loading.
  await i18next.changeLanguage(i18next.language)
}
