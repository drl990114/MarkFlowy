import type { CapricornEditorSession, CapricornMarkType } from '@drl990114/capricorn-runtime'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  ListTodo,
  type LucideIcon,
  Quote,
  Redo2,
  SquareCode,
  Strikethrough,
  Table2,
  Undo2,
  X,
} from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from 'zens/src/components/button'
import { Toolbar, ToolbarButton } from 'zens/src/components/toolbar'
import type { ViewMessage } from './document.ts'
import { editorLabels } from './editor-localization.ts'
import type { EditorSettings, ToolbarItem } from './editor-settings.ts'

interface ControlsProps {
  editor: CapricornEditorSession
  settings: EditorSettings
  postMessage: (message: ViewMessage) => void
}

interface Action {
  group: 'history' | 'heading' | 'mark' | 'block' | 'insert'
  icon: LucideIcon
  pressed?: boolean | 'mixed'
  run: () => void
}

function FormattingToolbar({ editor, settings, postMessage }: ControlsProps) {
  const [ui, setUi] = useState(() => editor.getUiState())
  useLayoutEffect(() => editor.subscribeUiState(setUi), [editor])
  const { capricorn, toolbar } = editorLabels[settings.language]
  const labels = {
    ...toolbar,
    highlight: capricorn.selectionToolbar.highlight,
    table: capricorn.blockHandle.kind.table,
  }
  const { commands } = editor
  function heading(type: 'heading-1' | 'heading-2' | 'heading-3', icon: LucideIcon): Action {
    const pressed = ui.currentBlockType === type
    return {
      group: 'heading',
      icon,
      pressed,
      run: () => commands.setBlockType(pressed ? 'paragraph' : type),
    }
  }
  function mark(type: CapricornMarkType, icon: LucideIcon): Action {
    const state = ui.markStates[type]
    return {
      group: 'mark',
      icon,
      pressed: state === 'mixed' ? 'mixed' : state === 'active',
      run: () => commands.toggleMark(type),
    }
  }
  function list(type: 'bullet' | 'ordered' | 'task', icon: LucideIcon): Action {
    return {
      group: 'block',
      icon,
      pressed: ui.listType === type,
      run: () => commands.toggleList(type),
    }
  }
  const actions: Record<ToolbarItem, Action> = {
    // The shared TextDocument owns history. Capricorn's local canUndo/canRedo
    // cannot describe edits made from the source view.
    undo: { group: 'history', icon: Undo2, run: () => postMessage({ type: 'undo' }) },
    redo: { group: 'history', icon: Redo2, run: () => postMessage({ type: 'redo' }) },
    h1: heading('heading-1', Heading1),
    h2: heading('heading-2', Heading2),
    h3: heading('heading-3', Heading3),
    bold: mark('bold', Bold),
    italic: mark('italic', Italic),
    strike: mark('strike', Strikethrough),
    highlight: mark('highlight', Highlighter),
    code: mark('code', Code),
    quote: {
      group: 'block',
      icon: Quote,
      pressed: ui.currentBlockType === 'blockquote',
      run: () => commands.toggleBlockquote(),
    },
    bulletList: list('bullet', List),
    orderedList: list('ordered', ListOrdered),
    taskList: list('task', ListTodo),
    codeBlock: { group: 'insert', icon: SquareCode, run: () => commands.insertCodeBlock() },
    table: { group: 'insert', icon: Table2, run: () => commands.insertTable() },
  }

  return (
    <div className='mf-toolbar'>
      <Toolbar
        dir={settings.language === 'ar-EG' ? 'rtl' : 'ltr'}
        aria-label={capricorn.selectionToolbar.label}
        className='mfc:mx-auto mfc:w-fit mfc:gap-0.5 mfc:rounded-lg mfc:bg-surface-muted mfc:p-1'
      >
        {settings.toolbarItems.map((id, index, items) => {
          const { icon: Icon, group, pressed, run } = actions[id]
          const startsGroup = index > 0 && group !== actions[items[index - 1]].group
          return (
            <ToolbarButton
              key={id}
              asChild
              className={startsGroup ? 'mfc:ms-2' : undefined}
              disabled={ui.readOnly || ui.mode !== 'edit'}
              aria-label={labels[id]}
              aria-pressed={pressed}
              title={labels[id]}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                if (editor.isComposing() || editor.getUiState().readOnly) return
                run()
                editor.focus()
              }}
            >
              <Button variant='chrome' size='icon-sm'>
                <Icon size={16} aria-hidden />
              </Button>
            </ToolbarButton>
          )
        })}
      </Toolbar>
    </div>
  )
}

function Outline({ editor, settings, postMessage }: ControlsProps) {
  const { sidebar, close } = editorLabels[settings.language]
  const [headings, setHeadings] = useState(() => editor.headings.getAll())
  useLayoutEffect(() => editor.headings.subscribe(setHeadings), [editor])
  const visible = useMemo(
    () => headings.filter((heading) => heading.level <= settings.outlineDepth),
    [headings, settings.outlineDepth],
  )
  const list = useRef<HTMLDivElement>(null)
  const rows = useVirtualizer({
    count: visible.length,
    getScrollElement: () => list.current,
    estimateSize: () => 28,
    overscan: 8,
  })

  return (
    <nav
      className='mf-outline mfc:rounded-lg mfc:bg-surface-muted mfc:p-1'
      aria-label={sidebar.table_of_contents}
      dir={settings.language === 'ar-EG' ? 'rtl' : 'ltr'}
    >
      <div className='mfc:flex mfc:items-center mfc:justify-between mfc:gap-2 mfc:ps-3 mfc:pe-1 mfc:py-1'>
        <strong className='mfc:text-ui-caption mfc:font-semibold mfc:text-content-muted'>
          {sidebar.table_of_contents}
        </strong>
        <Button
          variant='chrome'
          size='icon-sm'
          title={close}
          aria-label={close}
          onClick={() => postMessage({ type: 'closeOutline' })}
        >
          <X size={15} aria-hidden />
        </Button>
      </div>
      <div ref={list} className='mfc:min-h-0 mfc:overflow-auto mfc:px-1 mfc:pb-1'>
        {!visible.length && (
          <div className='mfc:p-2 mfc:text-content-muted'>{sidebar.no_heading_lines}</div>
        )}
        <div className='mfc:relative' style={{ height: rows.getTotalSize() }}>
          {rows.getVirtualItems().map(({ index, start, size }) => {
            const { id, level, text } = visible[index]
            const label = text.trim() || 'H' + level
            return (
              <Button
                key={id}
                variant='ghost'
                size='sm'
                className='mfc:absolute mfc:inset-x-0 mfc:w-full mfc:justify-start mfc:font-normal'
                style={{ top: start, height: size, paddingInlineStart: 8 + (level - 1) * 12 }}
                title={label}
                onClick={() => void editor.headings.jumpTo(id, { offset: 12 })}
              >
                <span className='mfc:truncate' dir='auto'>
                  {label}
                </span>
              </Button>
            )
          })}
        </div>
      </div>
    </nav>
  )
}

export function EditorControls(props: ControlsProps) {
  const { showToolbar, toolbarItems, showOutline } = props.settings
  return (
    <>
      {showToolbar && toolbarItems.length > 0 && <FormattingToolbar {...props} />}
      {showOutline && <Outline {...props} />}
    </>
  )
}
