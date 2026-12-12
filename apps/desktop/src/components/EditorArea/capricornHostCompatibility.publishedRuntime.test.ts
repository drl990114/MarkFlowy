import { createKeyboardEvent } from '../../../tests/helpers/keyboard'
import { act } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createCapricornRuntime } from 'virtual:markflowy-capricorn-runtime'
import { isCapricornRuntimeAvailable } from '@/constants/capricornRuntime'
import { createCapricornExportSurface, type CapricornExportSurface } from './capricornExportSurface'
import {
  capricornClipboardCommands,
  createCapricornKeybindingConfiguration,
} from './capricornKeybindings'
import {
  createCapricornRuntimeAdapter,
  type CapricornRuntimeAdapter,
  type CapricornRuntimeFactory,
  type CapricornRuntimeSession,
} from './capricornRuntimeAdapter'
import { getCapricornRuntimeInput } from './capricornRuntimeDom'
import { recordKey } from '@/router/Setting/KeyboardTable/record-key'
import { shortcutString } from '@/commands/keybindingKeys'
import type { ResumePoint } from '@/stores/editorResumeStore'

const createRuntime = createCapricornRuntime as CapricornRuntimeFactory
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
let session: CapricornRuntimeSession | undefined
let adapter: CapricornRuntimeAdapter | undefined
let surface: CapricornExportSurface | undefined

afterEach(async () => {
  await act(async () => {
    surface?.dispose()
    adapter?.destroy()
    session?.destroy()
  })
  surface = undefined
  adapter = undefined
  session = undefined
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function container() {
  const element = document.createElement('div')
  document.body.append(element)
  return element
}

describe.skipIf(!isCapricornRuntimeAvailable)('published runtime host compatibility', () => {
  it.each(['continuous batch', 'tail after a rendered batch'] as const)(
    'renders all pending native input from a %s before another editor action',
    async (timing) => {
      const source = container()
      const rectangle = (height: number) => new DOMRect(0, 0, 800, height)
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        return rectangle(this === source ? 600 : 24)
      })
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        return this === source ? 600 : 24
      })
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
      vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(rectangle(24))
      vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue(
        [rectangle(24)] as unknown as DOMRectList,
      )
      const onError = vi.fn()
      await act(async () => {
        adapter = createCapricornRuntimeAdapter({
          container: source,
          createRuntime,
          onChange: vi.fn(),
          options: {
            markdown: '',
            autoFocus: true,
            virtualize: { enable: true },
            getScrollableContainer: () => source,
            onError,
          },
        })
        await frame()
        await frame()
      })
      await act(frame)
      const input = getCapricornRuntimeInput(source)!
      expect(input).not.toBeNull()
      expect(document.activeElement).toBe(input)
      const nativeSet = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!
      const renderedText = () =>
        Array.from(source.querySelectorAll('[data-cap-leaf]'), (leaf) => leaf.textContent).join('')
      const typeCharacter = (character: string) => {
        const init = {
          key: character,
          code: character === ' ' ? 'Space' : `Key${character.toUpperCase()}`,
          keyCode: character.toUpperCase().charCodeAt(0),
        }
        input.dispatchEvent(createKeyboardEvent('keydown', init))
        expect(input.dispatchEvent(new InputEvent('beforeinput', {
          inputType: 'insertText',
          data: character,
          bubbles: true,
          cancelable: true,
        }))).toBe(true)
        const position = input.selectionStart
        nativeSet.call(
          input,
          `${input.value.slice(0, position)}${character}${input.value.slice(input.selectionEnd)}`,
        )
        input.setSelectionRange(position + 1, position + 1)
        input.dispatchEvent(new InputEvent('input', {
          inputType: 'insertText',
          data: character,
          bubbles: true,
        }))
        input.dispatchEvent(createKeyboardEvent('keyup', init))
      }
      const expected = 'Unsaved content survives every mode'
      let pendingText = expected
      if (timing === 'tail after a rendered batch') {
        await act(async () => {
          for (const character of expected.slice(0, -2)) typeCharacter(character)
        })
        expect(renderedText()).toBe(expected.slice(0, -2))
        pendingText = expected.slice(-2)
      }
      // Keep consecutive input notifications in one React batch. A separate
      // act per character would force the intermediate commits and hide this.
      await act(async () => {
        for (const character of pendingText) {
          typeCharacter(character)
          await Promise.resolve()
        }
      })
      expect(adapter!.getMarkdown()).toBe(expected)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 650))
      })
      expect(adapter!.getMarkdown()).toBe(expected)
      expect(onError).not.toHaveBeenCalled()
      expect(renderedText()).toBe(expected)
    },
  )
  it.each(['MacIntel', 'Win32', 'Linux x86_64'])(
    'dispatches recorded shortcuts through the installed runtime on %s',
    async (platform) => {
      vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(platform)
      vi.stubGlobal('process', {
        ...process,
        platform: platform === 'MacIntel' ? 'darwin' : platform === 'Win32' ? 'win32' : 'linux',
      })
      const source = container()
      await act(async () => {
        session = createRuntime(source, { markdown: 'Body' })
        session.focus()
        await frame()
      })
      const runtime = session!
      for (const keys of [
        { key: 'k', code: 'KeyK' },
        { key: '+', code: 'Equal', shiftKey: true },
        { key: '1', code: 'Numpad1' },
      ]) {
        const init = {
          ...keys,
          ctrlKey: platform !== 'MacIntel',
          metaKey: platform === 'MacIntel',
          bubbles: true,
          cancelable: true,
        }
        const recorded = recordKey(createKeyboardEvent('keydown', init))!
        const configuration = createCapricornKeybindingConfiguration(
          { toggleH2: shortcutString(recorded) },
          true,
        )
        expect(runtime.keybindings!.validateConfiguration(configuration).ok).toBe(true)
        await act(async () => {
          runtime.commands.setBlockType('paragraph')
          runtime.updateSettings({ keybindingConfiguration: configuration })
          runtime.focus()
          await frame()
        })
        await act(async () => {
          getCapricornRuntimeInput(source)!.dispatchEvent(createKeyboardEvent('keydown', init))
          await frame()
        })
        expect(runtime.getMarkdown(), JSON.stringify(recorded)).toBe('## Body')
      }
    },
  )
  it('keeps the document usable and applies typography when saved shortcuts are unsupported', async () => {
    const source = container()
    const onError = vi.fn()
    const keybindingConfiguration = createCapricornKeybindingConfiguration(
      { toggleH2: 'mod-ArrowUp' },
      true,
    )
    await act(async () => {
      adapter = createCapricornRuntimeAdapter({
        container: source,
        createRuntime,
        onChange: vi.fn(),
        options: { markdown: 'Still editable', keybindingConfiguration, onError },
      })
    })
    expect(adapter!.getMarkdown()).toBe('Still editable')
    expect(onError).toHaveBeenCalledOnce()
    await act(async () =>
      adapter!.updateSettings({ keybindingConfiguration, style: { fontSize: 24 } }),
    )
    expect(source.querySelector<HTMLElement>('[data-cap-content]')!.style.fontSize).toBe('24px')
    await act(async () => adapter!.commands.setBlockType('heading-2'))
    expect(adapter!.getMarkdown()).toBe('## Still editable')
  })

  it('removes bold from a web paste without a source-mode round trip (#1331)', async () => {
    const source = container()
    await act(async () => {
      adapter = createCapricornRuntimeAdapter({
        container: source,
        createRuntime,
        onChange: vi.fn(),
        options: { markdown: '', mode: 'edit' },
      })
      adapter.focus()
      await frame()
    })
    const editor = adapter!
    const text = '这段话是加粗的。'
    const data = new DataTransfer()
    data.setData('text/plain', text)
    data.setData(
      'text/html',
      `<strong style="background-color: rgb(247, 247, 248)">${text}</strong>`,
    )
    const paste = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: data,
    })
    await act(async () => {
      getCapricornRuntimeInput(source)!.dispatchEvent(paste)
      await frame()
    })
    expect(editor.getMarkdown()).toBe(`**${text}**`)

    await act(async () => {
      const restored = editor.resume?.restore({
        kind: 'capricorn',
        anchor: { path: [0, 0], offset: 2 },
        focus: { path: [0, 0], offset: 2 + text.length },
      })
      expect(restored).toBe(true)
      editor.commands.toggleMark('bold')
    })
    expect(editor.getMarkdown()).toBe(text)
    await act(async () => editor.commands.undo())
    expect(editor.getMarkdown()).toBe(`**${text}**`)
  })

  it('inserts rows above and below the active cell only in an editable table', async () => {
    const source = container()
    const markdown = 'Intro\n\n| A | B |\n| --- | --- |\n| one | two |'
    const onError = vi.fn()
    const keybindingConfiguration = createCapricornKeybindingConfiguration({
      editor_insertTableRowAbove: ['Alt-[KeyJ]'],
      editor_insertTableRowBelow: ['Alt-[KeyK]'],
    }, true)
    await act(async () => {
      adapter = createCapricornRuntimeAdapter({
        container: source,
        createRuntime,
        onChange: vi.fn(),
        options: { markdown, keybindingConfiguration, onError },
      })
      adapter.focus()
      await frame()
    })
    const editor = adapter!
    const press = async (key: 'j' | 'k') => {
      const event = createKeyboardEvent('keydown', {
        key,
        code: key === 'j' ? 'KeyJ' : 'KeyK',
        altKey: true,
        bubbles: true,
        cancelable: true,
      })
      await act(async () => {
        getCapricornRuntimeInput(source)!.dispatchEvent(event)
        await frame()
      })
      return event.defaultPrevented
    }
    expect(await press('j')).toBe(false)
    expect(editor.getMarkdown()).toBe(markdown)

    const cell = { path: [2, 0, 0], offset: 0 }
    await act(async () => {
      expect(editor.resume?.restore({ kind: 'capricorn', anchor: cell, focus: cell })).toBe(true)
      await frame()
    })
    expect(await press('j')).toBe(true)
    expect(editor.getMarkdown()).toContain('|  |  |\n| one | two |')
    await act(async () => {
      editor.commands.undo()
      editor.resume?.restore({ kind: 'capricorn', anchor: cell, focus: cell })
    })
    expect(await press('k')).toBe(true)
    expect(editor.getMarkdown()).toContain('| one | two |\n|  |  |')
    await act(async () => editor.commands.undo())
    expect(editor.getMarkdown()).toBe(markdown)

    await act(async () => {
      editor.updateSettings({ readOnly: true })
      await frame()
    })
    expect(await press('k')).toBe(false)
    expect(editor.getMarkdown()).toBe(markdown)
    expect(onError).not.toHaveBeenCalled()
  })
  it.each([
    ['windows', 'Win32', 'Windows NT 10.0', 'win32'],
    ['linux', 'Linux x86_64', 'X11; Linux x86_64', 'linux'],
    ['mac', 'MacIntel', 'Mac OS X', 'darwin'],
  ])(
    'applies, updates and disables user shortcuts on %s without resetting history',
    async (_platform, platform, userAgent, nodePlatform) => {
      vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
      vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
      vi.stubGlobal('process', { ...process, platform: nodePlatform })
      const source = container()
      const keymap = { toggleH2: 'mod-Alt-2', undo: 'mod-z', redo: 'mod-Shift-z' }
      await act(async () => {
        session = createRuntime(source, {
          markdown: 'Body',
          commands: capricornClipboardCommands,
          keybindingConfiguration: createCapricornKeybindingConfiguration(keymap, true),
        })
        session.focus()
        await frame()
      })
      const press = async (key: string, altKey = false) => {
        const event = createKeyboardEvent('keydown', {
          key,
          code: key === 'z' ? 'KeyZ' : `Digit${key}`,
          altKey,
          ctrlKey: _platform !== 'mac',
          metaKey: _platform === 'mac',
          bubbles: true,
          cancelable: true,
        })
        await act(async () => {
          getCapricornRuntimeInput(source)!.dispatchEvent(event)
          await frame()
        })
        return event
      }
      await press('2')
      expect(session!.getMarkdown()).toBe('Body')
      expect((await press('2', true)).defaultPrevented).toBe(true)
      expect(session!.getMarkdown()).toBe('## Body')
      const state = session!.getUiState()
      await act(async () =>
        session!.updateSettings({
          keybindingConfiguration: createCapricornKeybindingConfiguration(
            { ...keymap, toggleH2: '' },
            true,
          ),
        }),
      )
      expect(session!.getUiState().canUndo).toBe(state.canUndo)
      await press('z')
      expect(session!.getMarkdown()).toBe('Body')
      await press('2', true)
      await press('2')
      expect(session!.getMarkdown()).toBe('Body')
    },
  )

  it('exports all paragraphs while retaining the virtualized live editor and its focus', async () => {
    const source = container()
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return {
        top: 0,
        bottom: this === source ? 600 : 24,
        width: 800,
        height: this === source ? 600 : 24,
      } as DOMRect
    })
    const markdown = Array.from({ length: 300 }, (_, index) => `Paragraph ${index} end`).join(
      '\n\n',
    )
    await act(async () => {
      session = createRuntime(source, {
        markdown,
        virtualize: { enable: true, firstPaintBlockSize: 3, bufferRange: 0 },
        getScrollableContainer: () => source,
      })
      session.focus()
      await frame()
    })
    expect(source.textContent).not.toContain('Paragraph 299 end')
    const input = getCapricornRuntimeInput(source)
    expect(document.activeElement).toBe(input)
    await act(async () => {
      surface = await createCapricornExportSurface({
        source,
        markdown,
        options: { colorScheme: 'dark', style: { fontFamily: 'serif', fontSize: 24 } },
        loadRuntime: async () => createRuntime,
      })
    })
    expect(surface!.element.textContent).toContain('Paragraph 299 end')
    expect(surface!.element.querySelectorAll('p')).toHaveLength(300)
    expect(surface!.element.querySelector<HTMLElement>('[data-cap-content]')!.style.fontSize).toBe(
      '24px',
    )
    expect(document.activeElement).toBe(input)
    expect(session!.getMarkdown()).toBe(markdown)
    expect(session!.getUiState().canUndo).toBe(false)
    const element = surface!.element
    await act(async () => surface!.dispose())
    expect(element.isConnected).toBe(false)
    expect(source.isConnected).toBe(true)
  })

  it('resolves an unmounted heading from a visible paragraph after a scroll jump', async () => {
    const source = container()
    const markdown = [
      '# First',
      ...Array(100).fill('First section'),
      '# Second',
      ...Array(100).fill('Second section'),
      '# Third',
      ...Array(100).fill('Third section'),
    ].join('\n\n')
    await act(async () => {
      adapter = createCapricornRuntimeAdapter({
        container: source,
        createRuntime,
        onChange: vi.fn(),
        options: { markdown, virtualize: { enable: false } },
      })
    })
    const headings = adapter!.headings.getAll()
    const documentNode = source.querySelector('[data-cap-editable][data-cap-key]')!
    const blocks = Array.from(documentNode.children)
    // Simulate the runtime's virtual window after a scrollbar jump: only
    // paragraphs deep in section two remain, with both heading DOM nodes gone.
    const anchor = blocks[150]
    expect(anchor.textContent).toContain('Second section')
    documentNode.replaceChildren(anchor)
    vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue({ top: -10, bottom: 40 } as DOMRect)
    vi.spyOn(source, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 600 } as DOMRect)
    const readHeadings = vi.spyOn(adapter!.headings, 'getAll')
    const exportMarkdown = vi.spyOn(adapter!, 'getMarkdown')
    expect(adapter!.getActiveHeadingId!(headings, source)).toBe(headings[1].id)
    expect(readHeadings).not.toHaveBeenCalled()
    expect(exportMarkdown).not.toHaveBeenCalled()
    // Restore the React-owned DOM before destroying the runtime.
    documentNode.replaceChildren(...blocks)
  })

  it.each([
    { name: 'nested list text', body: '- Parent\n  - Nested target', word: 'target' },
    { name: 'table cell text', body: '| Header |\n| --- |\n| Cell target |', word: 'target' },
    { name: 'embedded code text', body: '```js\nconst target = 1\n```', word: 'target' },
    { name: 'inline image before edge', body: 'Before ![alt](image.png) after', point: { path: [2, 1], edge: 'before' } },
    { name: 'inline image after edge', body: 'Before ![alt](image.png) after', point: { path: [2, 1], edge: 'after' } },
    { name: 'code block edge', body: '```js\nconst target = 1\n```', point: { path: [2], edge: 'after' } },
    { name: 'table edge', body: '| Header |\n| --- |\n| Cell target |', point: { path: [2], edge: 'before' } },
  ] satisfies { name: string; body: string; word?: string; point?: ResumePoint }[])(
    'locates the selection section for $name in the pinned runtime',
    async ({ body, word, point }) => {
      const markdown = `Intro\n\n# First\n\n${body}\n\n# Last\n\nLast paragraph`
      await act(async () => {
        adapter = createCapricornRuntimeAdapter({
          container: container(),
          createRuntime,
          onChange: vi.fn(),
          options: { markdown, autoFocus: false },
        })
      })
      const runtime = adapter!
      const headings = runtime.headings.getAll()
      let focus: ResumePoint | undefined = point
      if (word) {
        const offset = markdown.indexOf(word)
        const mapped = await runtime.markdownSelection!.resolve(markdown, { anchor: offset, head: offset })
        expect(mapped?.kind).toBe('capricorn')
        if (mapped?.kind === 'capricorn') focus = mapped.focus
      }
      expect(focus).toBeDefined()
      if (!focus) return
      await act(async () => expect(runtime.resume!.restore({
        kind: 'capricorn', anchor: { path: [1, 0], offset: 0 }, focus,
      })).toBe(true))
      const readHeadings = vi.spyOn(runtime.headings, 'getAll')
      const exportMarkdown = vi.spyOn(runtime, 'getMarkdown')
      expect(runtime.getSelectionHeadingId!(headings)).toBe(headings[0].id)
      expect(readHeadings).not.toHaveBeenCalled()
      expect(exportMarkdown).not.toHaveBeenCalled()
      // Follow the moving end of a backward selection rather than its anchor.
      await act(async () => expect(runtime.resume!.restore({
        kind: 'capricorn', anchor: focus!, focus: { path: [0, 0], offset: 1 },
      })).toBe(true))
      expect(runtime.getSelectionHeadingId!(headings)).toBeNull()
      await act(async () => runtime.destroy())
      expect(runtime.getSelectionHeadingId!(headings)).toBeNull()
    },
  )
})
