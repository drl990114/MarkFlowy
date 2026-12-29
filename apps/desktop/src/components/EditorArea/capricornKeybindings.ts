import {
  getDefaultKeybindings,
  keybindingCommands,
  shortcutAlternatives,
  type EditorShortcutMap,
} from '@/commands/keybindingCatalog'
import { canonicalKeyMap, keybindingPlatform, normalizeKeyMap } from '@/commands/keybindingKeys'
import { editorKeymap } from '@/commands/keybindingValidation'
import { shortcutCode } from '@/helper/bindkeys'
import type {
  CapricornKeybindingConfiguration,
  CapricornRuntimeOptions,
  CapricornRuntimeSession,
} from './capricornRuntimeAdapter'

export function supplyCapricornShortcutCode(event: KeyboardEvent) {
  if (
    event.defaultPrevented ||
    (event.code && event.code !== 'Unidentified') ||
    !(event.target instanceof Element && event.target.closest('[data-cap-input], [data-cap-content]'))
  )
    return
  // The runtime reads code directly. Keep the original event so it can cancel
  // the native action and apply its own keymap without a second dispatch.
  const code = shortcutCode(event)
  if (code) Reflect.defineProperty(event, 'code', { configurable: true, value: code })
}

export function toCapricornShortcut(shortcut: string): string {
  const keys = normalizeKeyMap(shortcut.split(/-(?!$)/))
  if (!keys?.length) return ''
  const seen = new Set<string>()
  const mac = keybindingPlatform() === 'mac'
  const modifiers = keys.slice(0, -1).filter((modifier) => {
    const resolved = modifier === 'CommandOrCtrl' ? (mac ? 'Meta' : 'Ctrl') : modifier
    if (seen.has(resolved)) return false
    seen.add(resolved)
    return true
  })
  return [
    ...modifiers.map((modifier) => (modifier === 'CommandOrCtrl' ? 'mod' : modifier)),
    keys.at(-1)!,
  ].join('+')
}

export function createCapricornKeybindingConfiguration(
  keymap: Readonly<EditorShortcutMap>,
  loaded: boolean,
): CapricornKeybindingConfiguration {
  const configuration: CapricornKeybindingConfiguration = {
    inheritDefaults: true,
    customizations: [{ type: 'disable', targetRuleId: 'editor.find.open.default' }],
  }
  // Reserve the outline shortcuts even while the saved keymap is loading.
  const shortcuts = loaded ? keymap : editorKeymap(getDefaultKeybindings(keybindingPlatform()))
  const customizations = keybindingCommands.flatMap<
    CapricornKeybindingConfiguration['customizations'][number]
  >((command) => {
    const editor = command.editor
    if (!editor || (!loaded && !editor.capricornRule?.startsWith('editor.heading.'))) return []
    const keys = shortcutAlternatives(shortcuts[editor.rme ?? command.id] ?? [])
      .map(toCapricornShortcut)
      .filter(Boolean)
    if (editor.capricornCommand && keys.length) {
      return [{
        type: 'add',
        rule: {
          id: `${command.id}.custom`,
          command: editor.capricornCommand,
          keys,
          when: { context: 'editor.focused', op: 'truthy' },
        },
      }]
    }
    const targetRuleId = editor.capricornRule
    if (!targetRuleId) return []
    return [
      keys.length
        ? { type: 'replace', targetRuleId, keys }
        : { type: 'disable', targetRuleId },
    ]
  })

  customizations.push(...configuration.customizations)

  // Copy and paste are native-only. Cut may have additional application aliases.
  const cutKeys = shortcutAlternatives(shortcuts.cut ?? [])
    .filter(
      (keys) => canonicalKeyMap(keys.split(/-(?!$)/)) !== canonicalKeyMap(['CommandOrCtrl', 'x']),
    )
    .map(toCapricornShortcut)
    .filter(Boolean)
  if (cutKeys.length)
    customizations.push({
      type: 'add',
      rule: {
        id: 'host.clipboard.cut.custom',
        command: 'host.clipboard.cut',
        keys: cutKeys,
        when: { context: 'editor.focused', op: 'truthy' },
      },
    })
  return { ...configuration, customizations }
}

export function createCapricornTableRowCommands(
  getSession: () => CapricornRuntimeSession | undefined,
): NonNullable<CapricornRuntimeOptions['commands']> {
  return ([
    ['host.table.insertRowAbove', 'Insert row above', 'before'],
    ['host.table.insertRowBelow', 'Insert row below', 'after'],
  ] as const).map(([id, label, position]) => ({
    id,
    label,
    precondition: {
      op: 'all',
      conditions: [
        { context: 'editor.editable', op: 'truthy' },
        { context: 'editor.inTable', op: 'truthy' },
      ],
    },
    execute: () => {
      const session = getSession()
      if (session?.commands.insertTableRow) return session.commands.insertTableRow(position)
      if (!session?.execute) return false
      session.execute('insertMarkdownTableRow', position)
      return true
    },
  }))
}

export const capricornClipboardCommands: CapricornRuntimeOptions['commands'] = [
  {
    id: 'host.clipboard.cut',
    label: 'cut',
    precondition: { context: 'editor.editable', op: 'truthy' },
    execute: ({ event }) => {
      const input = event?.target
      if (!(input instanceof HTMLTextAreaElement) || !input.hasAttribute('data-cap-input'))
        return false
      const { value, selectionStart, selectionEnd, selectionDirection } = input
      try {
        input.value = ' '
        input.select()
        return input.ownerDocument.execCommand('cut')
      } finally {
        input.value = value
        input.setSelectionRange(selectionStart, selectionEnd, selectionDirection)
      }
    },
  },
]
