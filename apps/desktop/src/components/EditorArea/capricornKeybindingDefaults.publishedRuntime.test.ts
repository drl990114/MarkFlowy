import { act } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createCapricornRuntime } from 'virtual:markflowy-capricorn-runtime'
import { getDefaultKeybindings } from '@/commands/keybindingCatalog'
import { keybindingPlatform } from '@/commands/keybindingKeys'
import { editorKeymap } from '@/commands/keybindingValidation'
import { isCapricornRuntimeAvailable } from '@/constants/capricornRuntime'
import {
  createCapricornKeybindingConfiguration,
  supplyCapricornShortcutCode,
} from './capricornKeybindings'
import {
  CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS,
  type CapricornRuntimeFactory,
  type CapricornRuntimeSession,
} from './capricornRuntimeAdapter'
import { getCapricornRuntimeInput } from './capricornRuntimeDom'

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
let session: CapricornRuntimeSession | undefined

afterEach(async () => {
  await act(async () => session?.destroy())
  session = undefined
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

async function mount(markdown: string, loaded = true) {
  const container = document.createElement('div')
  document.body.append(container)
  await act(async () => {
    session = (createCapricornRuntime as CapricornRuntimeFactory)(container, {
      markdown,
      autoFocus: true,
      virtualize: CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS,
      keybindingConfiguration: createCapricornKeybindingConfiguration(
        loaded ? editorKeymap(getDefaultKeybindings(keybindingPlatform())) : {},
        loaded,
      ),
    })
    await frame()
    await frame()
  })
  await act(async () => {
    session!.find.search({ query: 'Selected' })
    await session!.find.next()
    session!.find.close()
    session!.focus()
    await frame()
  })
  const input = getCapricornRuntimeInput(container)!
  expect(input).not.toBeNull()
  expect(document.activeElement).toBe(input)
  return { container, input }
}

async function press(input: HTMLTextAreaElement, key: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    key,
    code: key === 'Tab' ? 'Tab' : key === '[' ? 'BracketLeft' : 'BracketRight',
    keyCode: key === 'Tab' ? 9 : key.charCodeAt(0),
    bubbles: true,
    cancelable: true,
    ...options,
  })
  // Happy DOM reports AltGraph for every Alt press. Keep those modifiers independent.
  if (options.altKey) {
    const modifier = event.getModifierState.bind(event)
    Object.defineProperty(event, 'getModifierState', {
      value: (name: string) =>
        name === 'AltGraph' ? options.modifierAltGraph === true : modifier(name),
    })
  }
  await act(async () => {
    input.dispatchEvent(event)
    input.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, ...options }))
    await frame()
  })
  return event
}

describe.skipIf(!isCapricornRuntimeAvailable)('Desktop shortcut defaults with the runtime', () => {
  it('folds and unfolds with shifted WebView2 keys missing their physical code', async () => {
    const markdown = '# First\n\nSelected\n\n# Second\n\nBody'
    const { input, container } = await mount(markdown)
    const heading = () => container.querySelector('h1 [aria-expanded]')?.getAttribute('aria-expanded')
    const modifiers = { ctrlKey: true, shiftKey: true, code: '' }
    window.addEventListener('keydown', supplyCapricornShortcutCode, true)
    try {
      expect(heading()).toBe('true')
      await press(input, '{', { ...modifiers, keyCode: 219 })
      expect(heading()).toBe('false')
      await press(input, '}', { ...modifiers, keyCode: 221 })
      expect(heading()).toBe('true')
      expect(session!.getMarkdown()).toBe(markdown)
      expect(session!.getUiState().canUndo).toBe(false)
    } finally {
      window.removeEventListener('keydown', supplyCapricornShortcutCode, true)
    }
  })

  it.each([
    ['MacIntel', 'Mac OS X', false],
    ['MacIntel', 'Mac OS X', true],
    ['Win32', 'Windows NT 10.0', true],
    ['Linux x86_64', 'Linux', true],
  ] as const)(
    'keeps body folding separate from outline shortcuts on %s (%s, loaded=%s)',
    async (platform, userAgent, loaded) => {
      vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
      const markdown = '# First\n\nSelected\n\n# Second\n\nBody'
      const { input, container } = await mount(markdown, loaded)
      const expanded = () =>
        [...container.querySelectorAll('h1 [aria-expanded]')].map((button) =>
          button.getAttribute('aria-expanded'),
        )
      const outline = platform === 'MacIntel' ? { metaKey: true } : { ctrlKey: true }
      for (const key of ['[', ']']) {
        expect((await press(input, key, { ...outline, altKey: true })).defaultPrevented).toBe(false)
      }
      expect(expanded()).toEqual(['true', 'true'])
      const section = { ctrlKey: true, shiftKey: true }
      await press(input, '[', section)
      expect(expanded()).toEqual(['false', 'true'])
      await press(input, ']', section)
      expect(expanded()).toEqual(['true', 'true'])
      await press(input, '[', { ...section, altKey: true, modifierAltGraph: true })
      expect(expanded()).toEqual(['true', 'true'])
      await press(input, '[', { ...section, altKey: true })
      expect(expanded()).toEqual(['false', 'false'])
      await press(input, ']', { ...section, altKey: true })
      expect(expanded()).toEqual(['true', 'true'])
      expect(session!.getMarkdown()).toBe(markdown)
      expect(session!.getUiState().canUndo).toBe(false)
    },
  )

  it.each([
    ['MacIntel', 'Mac OS X', { metaKey: true }],
    ['Win32', 'Windows NT 10.0', { ctrlKey: true }],
  ] as const)(
    'retains the bracket defaults with saved host settings on %s',
    async (platform, userAgent, modifier) => {
      vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
      const original = '- Parent\n- Selected\n- Next'
      const { input } = await mount(original)
      expect((await press(input, ']', modifier)).defaultPrevented).toBe(true)
      expect(session!.getMarkdown()).toBe('- Parent\n    - Selected\n- Next')
      expect((await press(input, '[', modifier)).defaultPrevented).toBe(true)
      expect(session!.getMarkdown()).toBe(original)
      expect((await press(input, '[')).defaultPrevented).toBe(false)
      expect((await press(input, ']')).defaultPrevented).toBe(false)
      expect(session!.getMarkdown()).toBe(original)
    },
  )
})
