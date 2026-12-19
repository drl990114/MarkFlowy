import type { CapricornEditorSession } from '@drl990114/capricorn-runtime'
import type { HostMessage, Snapshot, ViewMessage } from './document.ts'
import { DocumentSync } from './sync.ts'

declare function acquireVsCodeApi(): { postMessage: (message: ViewMessage) => void }

const host = acquireVsCodeApi()
const chinese = document.documentElement.lang === 'zh-CN'
const container = document.getElementById('editor')!
const status = document.getElementById('status')!
const recover = document.querySelector<HTMLButtonElement>('#recover')!
const isDark = () =>
  document.body.classList.contains('vscode-dark') ||
  document.body.classList.contains('vscode-high-contrast')

async function start() {
  const { createCapricornRuntime } = await import('@drl990114/capricorn-runtime')
  let editor: CapricornEditorSession | undefined
  let sync: DocumentSync | undefined
  let applying = false
  let stopped = false
  let conflict = false
  let partial = false
  let recovering = false
  const drafts: string[] = []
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
    recover.hidden = !drafts.length
    if (stopped) return
    status.hidden = !partial && !drafts.length
    if (drafts.length) {
      status.textContent = chinese
        ? '这次修改可能覆盖原文，已撤回并保留草稿。其他位置仍可编辑。'
        : 'This edit could overwrite source text. It was reverted and kept as a draft. You can still edit elsewhere.'
    } else if (partial) {
      status.textContent = chinese
        ? '部分内容仅在源码中完整显示，已按原文保留。其他位置可正常编辑。'
        : 'Some content is only fully visible in the source. It is preserved while you edit elsewhere.'
    }
  }

  function stop(reason: string, draft?: string) {
    stopped = true
    if (draft !== undefined) drafts.push(draft)
    status.textContent = reason
    status.hidden = false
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
      stop(
        chinese
          ? '文件已在其他地方修改。请在 VS Code 中恢复未同步的草稿。'
          : 'The document changed elsewhere. Recover your unsynced draft in VS Code.',
        editor.getMarkdown(),
      )
      return
    }
    const markdown = editor.getMarkdown()
    const change = sync.edit(markdown)
    if (change === 'ambiguous') {
      revertEdit(editor, sync, markdown)
      return
    }
    if (change) host.postMessage(change)
    confirmFlush()
  }

  function load(snapshot: Snapshot) {
    applying = true
    try {
      if (!editor) {
        sync = new DocumentSync(snapshot)
        editor = createCapricornRuntime(container, {
          markdown: snapshot.text,
          mode: 'edit',
          autoFocus: true,
          getScrollableContainer: () => window,
          virtualize: {
            enable: true,
            bufferRange: 3600,
            firstPaintBlockSize: 96,
            enableScrollAnchoring: true,
          },
          colorScheme: isDark() ? 'dark' : 'light',
          style: {
            '--cap-surface': 'var(--vscode-editor-background)',
            '--cap-text': 'var(--vscode-editor-foreground)',
            '--cap-accent': 'var(--vscode-textLink-foreground)',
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
          handleLinkClick: () => {},
        })
        editor.subscribeDocumentChange(publish)
      } else {
        editor.setMarkdown(snapshot.text)
      }
      partial = !sync?.bind(editor.getMarkdown())
      updateNotice()
    } catch {
      stop(
        chinese
          ? '加载文档失败，请切换到源码编辑。'
          : 'Unable to load this document. Reopen with Text Editor.',
      )
    } finally {
      applying = false
    }
  }

  window.addEventListener('message', ({ data }: MessageEvent<HostMessage>) => {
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
    const action = sync.receive(data, editor.isComposing())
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
      host.postMessage({ type: event.inputType === 'historyUndo' ? 'undo' : 'redo' })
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
      host.postMessage({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' })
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
      editor?.destroy()
    },
    { once: true },
  )
  host.postMessage({ type: 'ready' })
}

void start().catch(() => {
  status.textContent = chinese
    ? 'MarkFlowy 未能启动，请切换到源码编辑。'
    : 'MarkFlowy could not start. Reopen with Text Editor.'
})
