import { runInNewContext } from 'node:vm'
import { act, cleanup, render } from '@testing-library/react'
import { useMemo, type ComponentType } from 'react'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CapricornRuntimeOptions } from './capricornRuntimeAdapter'
import { resolveCodeEditorPreferences } from './codeEditorSettings'
import { paragraphIndentationStyle } from './paragraphIndentation'
import {
  capricornClipboardCommands,
  createCapricornKeybindingConfiguration,
} from './capricornKeybindings'
import textEditorSource from './TextEditor.tsx?raw'
import { copilotOptions } from '@/extensions/ai/copilot'
import { EditorViewType } from '@/constants/editorViewType'
import useFileTextDirectionStore, {
  getFileTextDirectionKey,
  normalizeEditorTextDirection,
} from '@/stores/useFileTextDirectionStore'

// Exercise the host's real settings selectors, options and memo dependencies
// without mounting file watchers or native services.
const source = ts.createSourceFile(
  'TextEditor.tsx',
  textEditorSource,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
)
const editor = source.statements.find(
  (node): node is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(node) && node.name?.text === 'TextEditor',
)
if (!editor?.body) throw new Error('TextEditor implementation was not found')
const names = new Set([
  'editorRootFontSize',
  'editorRootLineHeight',
  'editorFirstLineIndent',
  'editorSourceFontSize',
  'editorSourceLineHeight',
  'resolveTypography',
  'sourceFontSize',
  'sourceLineHeight',
  'rootLineHeight',
  'editorProps',
  'printStyleToken',
  'themeFontSize',
  'wysiwygRootLineHeight',
  'editorCaretAnimation',
  'editorFocusMode',
  'linkEditMode',
  'globalTextDirection',
  'textDirectionKey',
  'textDirection',
  'editorPlaceholder',
  'codeBlockLineWrapping',
  'codeEditorPreferences',
  'editorKeybingMap',
  'editorKeybindingsLoaded',
  'capricornRuntimeOptions',
])
function bindingNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text]
  return name.elements.flatMap((element) =>
    ts.isBindingElement(element) ? bindingNames(element.name) : [],
  )
}
const found = new Set<string>()
const statements = editor.body.statements.filter((node) => {
  if (!ts.isVariableStatement(node)) return false
  const declared = node.declarationList.declarations.flatMap((declaration) =>
    bindingNames(declaration.name),
  )
  const selected = declared.filter((name) => names.has(name))
  selected.forEach((name) => found.add(name))
  return selected.length > 0
})
if (found.size !== names.size)
  throw new Error('Editor typography declarations were not found')
const compiled = ts.transpileModule(
  `
  function Harness({
    settings, keymap, semanticTheme, onOptions,
    viewType = EditorViewType.WYSIWYG, isHtml = false,
    fileId = 'typography-test', filePath,
  }) {
    const id = fileId;
    const currentViewType = viewType;
    const useAppSettingStore = (selector) => selector({ settingData: settings });
    const useCodeEditorPreferences = () => resolveCodeEditorPreferences(settings);
    const useEditorKeybindingStore = (selector) => selector({
      editorKeybingMap: keymap ?? emptyKeymap,
      editorKeybindingsLoaded: keymap !== undefined,
    });
    ${statements.map((node) => node.getText(source)).join('\n')}
    onOptions(capricornRuntimeOptions, editorProps, printStyleToken);
    return null;
  }
  Harness;
`,
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
).outputText
const Harness = runInNewContext(compiled, {
  useMemo,
  resolveCodeEditorPreferences,
  paragraphIndentationStyle,
  rmeRuntime: undefined,
  useFileTextDirectionStore,
  getFileTextDirectionKey,
  normalizeEditorTextDirection,
  curFile: { id: 'note' },
  content: 'Example',
  delegate: undefined,
  id: 'typography-test',
  fileTypeConfig: {},
  sourceCodeEditorSpellcheck: false,
  EditorViewType,
  editorColorScheme: 'light',
  editorTypewriterScroll: false,
  externalChangeResolving: false,
  savePathReserved: false,
  wysiwygEditorSpellcheck: true,
  delegateOptions: {},
  copilotOptions,
  capricornLocalization: {},
  capricornClipboard: {},
  snippetOptions: { items: [] },
  handleCapricornClipboardResult: vi.fn(),
  capricornClipboardCommands,
  createCapricornKeybindingConfiguration,
  emptyKeymap: {},
  CAPRICORN_DESKTOP_VIRTUALIZE_OPTIONS: {},
}) as ComponentType<{
  settings: {
    editor_root_font_size?: number
    editor_root_line_height?: string
    editor_first_line_indent?: unknown
    editor_source_font_size?: number
    editor_source_line_height?: string
    editor_caret_animation?: unknown
    editor_focus_mode?: unknown
    editor_link_edit_mode?: 'popover' | 'markdown'
    editor_text_direction?: unknown
    editor_placeholder?: boolean
    wysiwyg_editor_codemirror_line_wrap?: boolean
    editor_code_font_size?: number | null
    editor_code_line_height?: string | null
    theme_use_personal_typography?: boolean
    embedded_code_editor_line_numbers?: string
    source_code_editor_line_numbers?: string
  }
  keymap?: Record<string, string>
  fileId?: string
  filePath?: string
  viewType?: (typeof EditorViewType)[keyof typeof EditorViewType]
  isHtml?: boolean
  semanticTheme?: {
    'font.editor.size': string
    'font.editor.lineHeight': string
    'font.source.size'?: string
    'font.source.lineHeight'?: string
  }
  onOptions: (options: CapricornRuntimeOptions) => void
}>

afterEach(() => {
  cleanup()
  useFileTextDirectionStore.setState({ directions: {} })
})

describe('TextEditor Capricorn typography settings', () => {
  it.each([EditorViewType.WYSIWYG, EditorViewType.PREVIEW])(
    'updates visual paragraph indentation in %s without modifying Markdown',
    (viewType) => {
      const onOptions = vi.fn()
      const { rerender } = render(<Harness settings={{}} viewType={viewType} onOptions={onOptions} />)
      expect(onOptions.mock.lastCall?.[0].style['--mf-paragraph-first-line-indent']).toBe('0')
      for (const saved of [true, false, true, undefined, null, 'true']) {
        rerender(<Harness settings={{ editor_first_line_indent: saved }} viewType={viewType} onOptions={onOptions} />)
        expect(onOptions.mock.lastCall?.[0].style['--mf-paragraph-first-line-indent']).toBe(saved === true ? '2em' : '0')
      }
    },
  )

  it('updates caret animation from saved preferences and keeps it disabled for unset or invalid values', () => {
    const onOptions = vi.fn()
    const { rerender } = render(<Harness settings={{}} onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[0].caretAnimation).toBe(false)
    for (const saved of [true, false, true, undefined, null, 'true']) {
      rerender(<Harness settings={{ editor_caret_animation: saved }} onOptions={onOptions} />)
      expect(onOptions.mock.lastCall?.[0].caretAnimation).toBe(saved === true)
    }
  })

  it('only enables focus mode for an explicit true preference and updates it live', () => {
    const onOptions = vi.fn()
    const { rerender } = render(<Harness settings={{}} onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[0].focusMode).toBe(false)
    for (const saved of [true, false, true, undefined, null, 'true']) {
      rerender(<Harness settings={{ editor_focus_mode: saved }} onOptions={onOptions} />)
      expect(onOptions.mock.lastCall?.[0].focusMode).toBe(saved === true)
    }
  })

  it('forwards embedded display and typography while keeping source typography independent', () => {
    const onOptions = vi.fn()
    const settings = {
      editor_root_font_size: 16, editor_source_font_size: 24,
      editor_code_font_size: 20, editor_code_line_height: '1.8',
      embedded_code_editor_line_numbers: 'off', source_code_editor_line_numbers: 'sparse',
    }
    const { rerender } = render(<Harness settings={settings} onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[0].codeEditor.lineNumbers).toBe('off')
    expect(onOptions.mock.lastCall?.[0].style).toMatchObject({
      fontSize: '16px', '--cap-code-font-size': '20px', '--cap-code-line-height': '1.8',
    })
    rerender(<Harness settings={{ ...settings, theme_use_personal_typography: false }} onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[0].style).toMatchObject({
      '--cap-code-font-size': 'calc(16px * 0.875)', '--cap-code-line-height': undefined,
    })
    rerender(<Harness settings={{}} onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[0].codeEditor.lineNumbers).toBeUndefined()
  })
  it('shares overrides between panes of one file while other files keep following the global direction', () => {
    const first = vi.fn()
    const second = vi.fn()
    const other = vi.fn()
    const file = { id: 'note', path: '/notes/mixed.md' }
    const content = (globalDirection: string) => (
      <>
        <Harness
          fileId={file.id}
          filePath={file.path}
          settings={{ editor_text_direction: globalDirection }}
          onOptions={first}
        />
        <Harness
          fileId={file.id}
          filePath={file.path}
          viewType={EditorViewType.PREVIEW}
          settings={{ editor_text_direction: globalDirection }}
          onOptions={second}
        />
        <Harness
          fileId='other'
          filePath='/notes/other.md'
          settings={{ editor_text_direction: globalDirection }}
          onOptions={other}
        />
      </>
    )
    const { rerender } = render(content('ltr'))
    act(() => useFileTextDirectionStore.getState().setDirection(file, 'rtl'))
    expect(first.mock.lastCall?.[0].textDirection).toBe('rtl')
    expect(second.mock.lastCall?.[0].textDirection).toBe('rtl')
    expect(other.mock.lastCall?.[0].textDirection).toBe('ltr')
    act(() => useFileTextDirectionStore.getState().setDirection(file, 'auto'))
    rerender(content('rtl'))
    expect(first.mock.lastCall?.[0].textDirection).toBe('auto')
    expect(second.mock.lastCall?.[0].textDirection).toBe('auto')
    expect(other.mock.lastCall?.[0].textDirection).toBe('rtl')
    act(() => useFileTextDirectionStore.getState().setDirection(file, undefined))
    expect(first.mock.lastCall?.[0].textDirection).toBe('rtl')
    expect(second.mock.lastCall?.[0].textDirection).toBe('rtl')
    rerender(content('ltr'))
    expect(first.mock.lastCall?.[0].textDirection).toBe('ltr')
  })

  it.each([EditorViewType.WYSIWYG, EditorViewType.PREVIEW])(
    'updates body direction and defaults missing or invalid preferences to auto in %s',
    (viewType) => {
      const onOptions = vi.fn()
      const { rerender } = render(
        <Harness settings={{}} viewType={viewType} onOptions={onOptions} />,
      )
      expect(onOptions.mock.lastCall?.[0].textDirection).toBe('auto')
      for (const [saved, expected] of [
        ['rtl', 'rtl'],
        ['ltr', 'ltr'],
        ['auto', 'auto'],
        ['rtl', 'rtl'],
        [undefined, 'auto'],
        [null, 'auto'],
        ['invalid', 'auto'],
      ]) {
        rerender(
          <Harness
            settings={{ editor_text_direction: saved }}
            viewType={viewType}
            onOptions={onOptions}
          />,
        )
        expect(onOptions.mock.lastCall?.[0].textDirection).toBe(expected)
      }
    },
  )

  it('forwards the existing code wrap setting and restores its default when unset', () => {
    const onOptions = vi.fn()
    const { rerender } = render(<Harness settings={{}} onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[0].codeBlockLineWrapping).toBe(true)
    rerender(
      <Harness settings={{ wysiwyg_editor_codemirror_line_wrap: false }} onOptions={onOptions} />,
    )
    expect(onOptions.mock.lastCall?.[0].codeBlockLineWrapping).toBe(false)
    rerender(
      <Harness settings={{ wysiwyg_editor_codemirror_line_wrap: true }} onOptions={onOptions} />,
    )
    expect(onOptions.mock.lastCall?.[0].codeBlockLineWrapping).toBe(true)
    rerender(<Harness settings={{}} onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[0].codeBlockLineWrapping).toBe(true)
  })

  it('forwards link editing mode changes and restores the default when unset', () => {
    const onOptions = vi.fn()
    const { rerender } = render(<Harness settings={{}} onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[0].linkEditMode).toBe('popover')

    rerender(<Harness settings={{ editor_link_edit_mode: 'markdown' }} onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[0].linkEditMode).toBe('markdown')

    rerender(<Harness settings={{}} onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[0].linkEditMode).toBe('popover')
  })

  it.each([undefined, '/note.md'])('forwards placeholder setting changes for path %s', (filePath) => {
    const onOptions = vi.fn()
    const { rerender } = render(
      <Harness filePath={filePath} settings={{ editor_placeholder: false }} onOptions={onOptions} />,
    )
    expect(onOptions.mock.lastCall?.[0].placeholder.enabled).toBe(false)
    rerender(<Harness filePath={filePath} settings={{ editor_placeholder: true }} onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[0].placeholder.enabled).toBe(true)
    if (filePath) expect(onOptions.mock.lastCall?.[0].placeholder.placeholder).toBeUndefined()
  })
  it('subscribes to shortcut changes and includes them in the memoized runtime options', () => {
    const onOptions = vi.fn()
    const { rerender } = render(<Harness settings={{}} onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[0].keybindingConfiguration.customizations).toContainEqual({
      type: 'disable',
      targetRuleId: 'editor.find.open.default',
    })
    rerender(<Harness settings={{}} keymap={{ toggleStrong: 'mod-Alt-b' }} onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[0].keybindingConfiguration.customizations).toContainEqual({
      type: 'replace',
      targetRuleId: 'editor.format.bold.default',
      keys: ['mod+Alt+b'],
    })
    rerender(<Harness settings={{}} keymap={{}} onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[0].keybindingConfiguration.customizations).toContainEqual({
      type: 'disable',
      targetRuleId: 'editor.format.bold.default',
    })
  })
  it('updates size and line height independently and honors values formerly treated as defaults', () => {
    const onOptions = vi.fn()
    const { rerender } = render(<Harness settings={{}} onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[0].style).toMatchObject({
      fontSize: '16px',
      lineHeight: '1.7',
    })

    for (const [fontSize, lineHeight] of [
      [24, '1.8'],
      [15, '1.8'],
      [15, '1.6'],
    ] as const) {
      rerender(
        <Harness
          settings={{ editor_root_font_size: fontSize, editor_root_line_height: lineHeight }}
          onOptions={onOptions}
        />,
      )
      expect(onOptions.mock.lastCall?.[0].style).toEqual({
        '--mf-paragraph-first-line-indent': '0',
        fontSize: `${fontSize}px`,
        lineHeight,
        '--cap-code-font-size': `calc(${fontSize}px * 0.875)`,
        '--cap-editor-content-width': 'var(--mf-reader-content-width)',
      })
    }
  })
  it('uses resolved theme typography, including relative CSS lengths', () => {
    const onOptions = vi.fn()
    const { rerender } = render(
      <Harness
        settings={{}}
        semanticTheme={{ 'font.editor.size': '1.2rem', 'font.editor.lineHeight': '1.9' }}
        onOptions={onOptions}
      />,
    )
    expect(onOptions.mock.lastCall?.[0].style).toMatchObject({
      fontSize: '1.2rem',
      lineHeight: '1.9',
      '--cap-code-font-size': 'calc(1.2rem * 0.875)',
    })
    rerender(
      <Harness
        settings={{}}
        semanticTheme={{ 'font.editor.size': '18px', 'font.editor.lineHeight': '1.6' }}
        onOptions={onOptions}
      />,
    )
    expect(onOptions.mock.lastCall?.[0].style).toMatchObject({
      fontSize: '18px',
      lineHeight: '1.6',
    })
  })
  it('updates source typography without changing document typography across modes', () => {
    const onOptions = vi.fn()
    const { rerender } = render(
      <Harness settings={{}} viewType={EditorViewType.SOURCECODE} onOptions={onOptions} />,
    )
    expect(onOptions.mock.lastCall?.[1].styleToken).toMatchObject({
      rootFontSize: '15px',
      rootLineHeight: '1.6',
    })
    const settings = {
      editor_root_font_size: 18,
      editor_root_line_height: '1.8',
      editor_source_font_size: 14,
      editor_source_line_height: '1.5',
    }
    rerender(
      <Harness settings={settings} viewType={EditorViewType.SOURCECODE} onOptions={onOptions} />,
    )
    expect(onOptions.mock.lastCall?.[1].styleToken).toMatchObject({
      rootFontSize: '14px',
      rootLineHeight: '1.5',
    })
    expect(onOptions.mock.lastCall?.[0].style).toMatchObject({
      fontSize: '18px',
      lineHeight: '1.8',
    })
    expect(onOptions.mock.lastCall?.[2]).toMatchObject({
      rootFontSize: '18px',
      rootLineHeight: '1.8',
    })
    rerender(
      <Harness settings={settings} viewType={EditorViewType.PREVIEW} onOptions={onOptions} />,
    )
    expect(onOptions.mock.lastCall?.[1].styleToken).toMatchObject({
      rootFontSize: '18px',
      rootLineHeight: '1.8',
    })
    rerender(<Harness settings={settings} isHtml onOptions={onOptions} />)
    expect(onOptions.mock.lastCall?.[1].styleToken.rootFontSize).toBe('14px')
  })

  it('uses source theme typography independently of document theme typography', () => {
    const onOptions = vi.fn()
    render(
      <Harness
        settings={{ editor_source_font_size: 14 }}
        viewType={EditorViewType.SOURCECODE}
        semanticTheme={{
          'font.editor.size': '20px',
          'font.editor.lineHeight': '1.8',
          'font.source.size': '1rem',
          'font.source.lineHeight': '1.5',
        }}
        onOptions={onOptions}
      />,
    )
    expect(onOptions.mock.lastCall?.[1].styleToken).toMatchObject({
      rootFontSize: '1rem',
      rootLineHeight: '1.5',
    })
  })
})
