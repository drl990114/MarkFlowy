import type { CapricornEditorSession } from '@drl990114/capricorn-runtime'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { HistoryDirection, HostMessage, Snapshot, ViewMessage } from './document.ts'
import { EditorControls } from './editor-controls.tsx'
import { createEditorLocalization } from './editor-localization.ts'
import { editorNotices } from './editor-notices.ts'
import { editorLanguage, type EditorSettings } from './editor-settings.ts'
import { DocumentSync } from './sync.ts'

declare function acquireVsCodeApi(): { postMessage: (message: ViewMessage) => void }

const host = acquireVsCodeApi()
const initialLanguage = editorLanguage(undefined, document.documentElement.lang)
const container = document.getElementById('editor')!
const scroll = document.getElementById('mf-scroll')!
const status = document.getElementById('status')!
const recover = document.querySelector<HTMLButtonElement>('#recover')!
const isDark = () =>
  document.body.classList.contains('vscode-dark') ||
  document.body.classList.contains('vscode-high-contrast')

async function start() {
  const { createCapricornRuntime } = await import('@drl990114/capricorn-runtime')
  const controls = createRoot(document.getElementById('mf-controls')!)
  const { localization, setLanguage } = createEditorLocalization(initialLanguage)
  let settings: EditorSettings | undefined
  let notices = editorNotices[initialLanguage]
  let editor: CapricornEditorSession | undefined
  let sync: DocumentSync | undefined
  let applying = false
  let stopped: 'conflict' | 'loadFailed' | undefined
  let conflict = false
  let partial = false
  let recovering = false
  const drafts: string[] = []
  const historyRequests: HistoryDirection[] = []
  recover.addEventListener('click', () => {
    if (recovering || !drafts.length) return
    recovering = true
    recover.disabled = true
    host.postMessage({ type: 'recoverDraft', text: drafts[0] })
  })
  const requests = new Set<number>()

  function confirmFlush() {
    if (!stopped && (editor?.isComposing() || sync?.waitingForHost || applying)) return
    for (const id of requests) host.postMessage({ type: 'flushed', id, ok: drafts.length === 0 })
    requests.clear()
  }

  function updateNotice() {
    recover.textContent = notices.recover
    recover.hidden = !drafts.length
    const notice =
      stopped ?? (!editor ? 'loading' : drafts.length ? 'draft' : partial ? 'partial' : undefined)
    status.hidden = !notice
    status.textContent = notice ? notices[notice] : ''
  }

  function renderControls() {
    if (!editor || !settings) return
    controls.render(
      createElement(EditorControls, {
        editor,
        settings,
        postMessage: (message) => {
          if (message.type === 'undo' || message.type === 'redo') requestHistory(message.type)
          else host.postMessage(message)
        },
      }),
    )
  }

  function stop(reason: 'conflict' | 'loadFailed', draft?: string) {
    stopped = reason
    if (draft !== undefined) drafts.push(draft)
    updateNotice()
    editor?.setReadOnly(true)
    confirmFlush()
  }

  function revertEdit(session: CapricornEditorSession, binding: DocumentSync, markdown: string) {
    if (drafts.at(-1) !== markdown) drafts.push(markdown)
    applying = true
    // Finish the editor's input transaction first. Local undo can also undo
    // earlier typing, so verify it against the last acknowledged document.
    queueMicrotask(() => {
      try {
        session.commands.undo()
        if (!binding.matches(session.getMarkdown())) load(binding.snapshot)
      } catch {
        load(binding.snapshot)
      } finally {
        applying = false
        updateNotice()
        confirmFlush()
      }
    })
  }

  function publish() {
    if (!editor || !sync || stopped || applying || editor.isComposing()) return
    if (conflict) {
      stop('conflict', editor.getMarkdown())
      return
    }
    const markdown = editor.getMarkdown()
    const change = sync.edit(markdown)
    if (change === 'ambiguous') {
      historyRequests.length = 0
      revertEdit(editor, sync, markdown)
      return
    }
    if (change) {
      // Each WorkspaceEdit is an undo step, even during continuous typing.
      editor.commands.pushUndoStop()
      host.postMessage(change)
    }
    if (!sync.waitingForHost) {
      for (const type of historyRequests.splice(0)) host.postMessage({ type })
    }
    confirmFlush()
  }

  function requestHistory(direction: HistoryDirection) {
    if (!editor || stopped || applying || editor.isComposing()) return
    // Finish input (including any edits coalesced while waiting for VS Code)
    // before asking the shared TextDocument to move through its history.
    historyRequests.push(direction)
    publish()
  }

  function replay(direction: HistoryDirection) {
    if (!editor) return
    applying = true
    try {
      // Reuse Capricorn's selection and virtual layout for a matching edit.
      // The host may also be undoing a source edit absent from this session.
      editor.commands[direction]()
      return editor.getMarkdown()
    } catch {
      return undefined
    } finally {
      applying = false
    }
  }

  async function revealAnchor(fragment: string) {
    if (!editor) return
    // The heading may be outside the virtualized DOM or inside a folded section.
    if (fragment !== '#' && (await editor.headings.jumpToAnchor(fragment).catch(() => false))) {
      return
    }
    if (fragment === '#' || fragment.toLowerCase() === '#top') scroll.scrollTop = 0
    else host.postMessage({ type: 'anchorNotFound' })
  }

  function openLink(href: string) {
    if (href.startsWith('#')) return revealAnchor(href)
    host.postMessage({ type: 'openLink', href })
  }

  // VS Code's window click listener follows links even after preventDefault().
  // Let Capricorn act first, then handle unclaimed links and middle clicks here.
  function handleLinkEvent(event: MouseEvent) {
    if (event.button !== (event.type === 'auxclick' ? 1 : 0)) return
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null
    if (!link || !container.contains(link)) return
    event.stopPropagation()
    if (event.defaultPrevented) return
    event.preventDefault()
    const href = link.getAttribute('href')?.trim()
    if (href) void openLink(href)
  }
  scroll.addEventListener('click', handleLinkEvent)
  scroll.addEventListener('auxclick', handleLinkEvent)

  function load(snapshot: Snapshot) {
    applying = true
    try {
      if (!editor) {
        sync = new DocumentSync(snapshot)
        editor = createCapricornRuntime(container, {
          markdown: snapshot.text,
          mode: 'edit',
          autoFocus: true,
          localization,
          getScrollableContainer: () => scroll,
          virtualize: {
            enable: true,
            bufferRange: 3600,
            firstPaintBlockSize: 96,
            enableScrollAnchoring: true,
          },
          colorScheme: isDark() ? 'dark' : 'light',
          style: {
            '--cap-surface': 'var(--vscode-editor-background)',
            '--cap-surface-subtle': 'var(--mf-surface-muted)',
            '--cap-surface-raised': 'var(--vscode-editorWidget-background, var(--cap-surface))',
            '--cap-text': 'var(--vscode-editor-foreground)',
            '--cap-text-muted': 'var(--vscode-descriptionForeground)',
            '--cap-border':
              'var(--vscode-contrastBorder, color-mix(in srgb, var(--cap-text) 15%, transparent))',
            '--cap-border-strong':
              'var(--vscode-contrastBorder, color-mix(in srgb, var(--cap-text) 40%, transparent))',
            '--cap-code-border': 'var(--vscode-contrastBorder, transparent)',
            '--cap-frontmatter-border': 'var(--cap-border-subtle)',
            '--cap-accent': 'var(--vscode-textLink-foreground)',
            '--cap-focus': 'var(--vscode-focusBorder)',
            '--cap-control-ghost-hover': 'var(--vscode-toolbar-hoverBackground)',
            '--cap-font-ui': 'var(--vscode-font-family)',
            '--cap-font-mono': 'var(--vscode-editor-font-family)',
          },
          // Keep history in the TextDocument, including after a source edit.
          keybindingConfiguration: {
            inheritDefaults: true,
            customizations: [
              { type: 'disable', targetRuleId: 'editor.history.undo.default' },
              { type: 'disable', targetRuleId: 'editor.history.redo.default' },
            ],
          },
          linkOpenMode: 'click',
          handleLinkClick: openLink,
        })
        editor.subscribeDocumentChange(publish)
        renderControls()
      } else {
        editor.setMarkdown(snapshot.text)
      }
      partial = !sync?.bind(editor.getMarkdown())
      updateNotice()
    } catch {
      stop('loadFailed')
    } finally {
      applying = false
    }
  }

  window.addEventListener('message', ({ data }: MessageEvent<HostMessage>) => {
    if (data?.type === 'revealAnchor') {
      void revealAnchor(data.fragment)
      return
    }
    if (data?.type === 'settings') {
      settings = data.settings
      document.documentElement.lang = settings.language
      notices = editorNotices[settings.language]
      setLanguage(settings.language)
      updateNotice()
      renderControls()
      return
    }
    if (data?.type === 'draftOpened' && recovering) {
      recovering = false
      recover.disabled = false
      if (data.ok) drafts.shift()
      updateNotice()
      return
    }
    if (data?.type === 'flush') {
      requests.add(data.id)
      if (stopped) confirmFlush()
      else publish()
      return
    }
    if (stopped || conflict || !data) return
    if (data.type === 'rejected') {
      conflict = true
      publish()
      return
    }
    if (data.type !== 'snapshot') return
    if (!sync || !editor) return load(data)
    const action = sync.receive(data, editor.isComposing(), replay)
    if (action === 'replace') load(data)
    if (action === 'conflict') conflict = true
    if (action === 'conflict' || action === 'acknowledged') publish()
  })

  // Keep native menu/touchpad history out of the hidden textarea's local stack.
  window.addEventListener(
    'beforeinput',
    (event) => {
      if (stopped || event.isComposing || editor?.isComposing()) return
      if (event.inputType !== 'historyUndo' && event.inputType !== 'historyRedo') return
      event.preventDefault()
      event.stopPropagation()
      requestHistory(event.inputType === 'historyUndo' ? 'undo' : 'redo')
    },
    true,
  )
  window.addEventListener(
    'keydown',
    (event) => {
      if (stopped || event.isComposing || editor?.isComposing() || event.altKey) return
      if (!event.metaKey && !event.ctrlKey) return
      const key = event.key.toLowerCase()
      if (key !== 'z' && !(event.ctrlKey && key === 'y')) return
      event.preventDefault()
      event.stopPropagation()
      requestHistory(key === 'y' || event.shiftKey ? 'redo' : 'undo')
    },
    true,
  )

  const theme = new MutationObserver(() =>
    editor?.setTheme({ colorScheme: isDark() ? 'dark' : 'light' }),
  )
  theme.observe(document.body, { attributeFilter: ['class'] })
  window.addEventListener(
    'pagehide',
    () => {
      theme.disconnect()
      scroll.removeEventListener('click', handleLinkEvent)
      scroll.removeEventListener('auxclick', handleLinkEvent)
      controls.unmount()
      editor?.destroy()
    },
    { once: true },
  )
  host.postMessage({ type: 'ready' })
}

void start().catch(() => {
  status.textContent = editorNotices[initialLanguage].startFailed
})
