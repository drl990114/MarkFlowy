import { Button } from '@/components/ui/button'
import { quoteTextToAi } from '@/extensions/ai/aiQuoteBridge'
import { getActiveEditorContextReference } from '@/extensions/ai/editorContext'
import { useTranslation } from '@/i18n'
import { SparklesIcon } from 'lucide-react'
import { captureAiEditorTarget, type AiEditorTarget } from './aiEditorTarget'
import { getActiveEditor } from './focusActiveEditor'
import { dialog } from '@/services/dialog'
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'

const AiRewriteDialog = lazy(() => import('@/extensions/ai/AiRewriteDialog'))

interface FloatingQuoteState {
  canRewrite: boolean
  text: string
  top: number
  left: number
}

function isEditableFormControl(node: Node | null): boolean {
  const element = node instanceof Element ? node : node?.parentElement
  if (!element) return false
  return Boolean(element.closest('input, textarea, [data-mf-quote-ignore]'))
}

function getSelectionPayload(container: HTMLElement): FloatingQuoteState | null {
  const { element, rich, source } = getActiveEditor()
  if (!element || !container.contains(element)) return null
  let text: string
  let rect: { left: number; width: number; bottom: number; top: number }
  if (rich?.selection) {
    const logical = rich.resume?.capture()
    if (
      !element.contains(document.activeElement) ||
      logical?.kind !== 'capricorn' ||
      JSON.stringify(logical.anchor) === JSON.stringify(logical.focus)
    )
      return null
    const mark = rich.selection.capture()
    if (!mark) return null
    const box = rich.selection.getRect(mark.id)
    rich.selection.release(mark.id)
    if (!box || (!box.width && !box.height) || mark.isCollapsed || !mark.text.trim()) return null
    text = mark.text.trim()
    rect = { left: box.x, top: box.y, width: box.width, bottom: box.y + box.height }
  } else if (source) {
    const { from, to } = source.state.selection.main
    const box = from !== to && source.coordsAtPos(to)
    if (!box) return null
    text = source.state.doc.sliceString(from, to).trim()
    rect = { ...box, width: box.right - box.left }
  } else {
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null
    text = selection.toString().trim()
    const range = selection.getRangeAt(0)
    if (!element.contains(range.commonAncestorContainer)) return null
    if (isEditableFormControl(range.commonAncestorContainer)) return null
    rect = range.getBoundingClientRect()
  }
  if (!text) return null

  const containerRect = container.getBoundingClientRect()
  const rawLeft = rect.left - containerRect.left + rect.width / 2
  const inset = Math.min(112, containerRect.width / 2)
  const clampedLeft = Math.max(inset, Math.min(containerRect.width - inset, rawLeft))
  const belowTop = rect.bottom - containerRect.top + 8
  const aboveTop = rect.top - containerRect.top - 36
  const top =
    belowTop + 34 <= containerRect.height ? belowTop : Math.max(8, aboveTop)

  return {
    text,
    top,
    left: clampedLeft,
    canRewrite: !!(
      (source && !source.state.readOnly && source.state.selection.ranges.length === 1) ||
      (rich?.captureMarkdownEdit && rich.markdownSelection && !rich.getUiState().readOnly)
    ),
  }
}

export function SelectionQuoteContainer({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)
  const [target, setTarget] = useState<AiEditorTarget>()
  const [floating, setFloating] = useState<FloatingQuoteState | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let frameId: number | null = null

    const updateSelection = () => {
      if (frameId !== null) cancelAnimationFrame(frameId)
      frameId = requestAnimationFrame(() => {
        frameId = null
        const current = containerRef.current
        if (!current) return
        setFloating(getSelectionPayload(current))
      })
    }

    const clearOnScroll = () => setFloating(null)
    const handleMouseDown = (event: MouseEvent) => {
      const clicked = event.target instanceof Element ? event.target : null
      if (clicked?.closest('[data-mf-quote-pill]')) return
      setFloating(null)
    }

    container.addEventListener('mouseup', updateSelection)
    container.addEventListener('keyup', updateSelection)
    container.addEventListener('scroll', clearOnScroll, true)
    document.addEventListener('mousedown', handleMouseDown)
    const onSelectionChange = () => {
      if (container.contains(document.activeElement)) updateSelection()
      else setFloating(null)
    }
    document.addEventListener('selectionchange', onSelectionChange)

    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId)
      container.removeEventListener('mouseup', updateSelection)
      container.removeEventListener('keyup', updateSelection)
      container.removeEventListener('scroll', clearOnScroll, true)
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('selectionchange', onSelectionChange)
    }
  }, [])

  return (
    <div className='relative h-full w-full' ref={containerRef}>
      {children}
      {target && (
        <Suspense fallback={null}>
          <AiRewriteDialog target={target} close={() => setTarget(undefined)} />
        </Suspense>
      )}
      {floating && !target ? (
        <div
          className='pointer-events-auto absolute flex whitespace-nowrap z-[var(--mf-layer-popover)] -translate-x-1/2 rounded-md border border-border bg-popover p-0.5 text-popover-foreground shadow-md'
          data-mf-quote-pill='true'
          style={{ top: `${floating.top}px`, left: `${floating.left}px` }}
        >
          <Button
            className='h-7 gap-1.5 px-2 text-ui-caption font-medium text-foreground hover:bg-control-hover'
            onClick={() => {
              const activeDoc = getActiveEditorContextReference()
              quoteTextToAi({ text: floating.text, fileName: activeDoc?.name })
              setFloating(null)
              window.getSelection()?.removeAllRanges()
            }}
            onMouseDown={(event) => event.preventDefault()}
            size='sm'
            type='button'
            variant='ghost'
          >
            <SparklesIcon aria-hidden='true' className='size-3.5 text-primary' />
            <span>{t('ai.quote_to_ai')}</span>
          </Button>
          {floating.canRewrite && (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              className='h-7 px-2 text-ui-caption'
              onMouseDown={(event) => event.preventDefault()}
              onClick={async () => {
                setFloating(null)
                const captured = await captureAiEditorTarget().catch(() => undefined)
                if (captured?.markdown.trim()) setTarget(captured)
                else void dialog.info({ title: t('ai.edit_conflict') })
              }}
            >
              {t('ai.rewrite')}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  )
}
