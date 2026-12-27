export const editorLanguages = [
  'en',
  'zh-CN',
  'ja',
  'fr-FR',
  'es',
  'pt-BR',
  'ru',
  'vi',
  'ar-EG',
  'tr',
] as const

export const toolbarItems = [
  'undo',
  'redo',
  'h1',
  'h2',
  'h3',
  'bold',
  'italic',
  'strike',
  'highlight',
  'code',
  'quote',
  'bulletList',
  'orderedList',
  'taskList',
  'codeBlock',
  'table',
] as const

export type EditorLanguage = (typeof editorLanguages)[number]
export type ToolbarItem = (typeof toolbarItems)[number]

export interface EditorSettings {
  showToolbar: boolean
  toolbarItems: ToolbarItem[]
  showOutline: boolean
  outlineDepth: number
  language: EditorLanguage
}

export function editorLanguage(value: unknown, hostLanguage: string): EditorLanguage {
  const explicit = editorLanguages.find((language) => language === value)
  if (explicit) return explicit
  const base = hostLanguage.toLowerCase().split(/[-_]/)[0]
  return editorLanguages.find((language) => language.split('-')[0] === base) ?? 'en'
}

export function readEditorSettings(
  config: { get: (key: string) => unknown },
  hostLanguage: string,
): EditorSettings {
  const items = config.get('toolbarItems')
  const depth = config.get('outlineDepth')
  return {
    showToolbar: config.get('showToolbar') !== false,
    toolbarItems: Array.isArray(items)
      ? [...new Set(items)].filter((item): item is ToolbarItem => toolbarItems.includes(item))
      : [...toolbarItems],
    showOutline: config.get('showOutline') === true,
    outlineDepth:
      typeof depth === 'number' && Number.isInteger(depth) && depth >= 1 && depth <= 6 ? depth : 6,
    language: editorLanguage(config.get('language'), hostLanguage),
  }
}
