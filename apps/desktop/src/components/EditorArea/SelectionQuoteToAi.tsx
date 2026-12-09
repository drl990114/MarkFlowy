import { Button } from '@/components/ui/button'
import { quoteTextToAi } from '@/extensions/ai/aiQuoteBridge'
import { getActiveEditorContextReference } from '@/extensions/ai/editorContext'
import { useTranslation } from '@/i18n'
import { SparklesIcon } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

interface FloatingQuoteState {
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
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null

  const text = selection.toString().trim()
  if (!text) return null

  const range = selection.getRangeAt(0)
  if (!container.contains(range.commonAncestorContainer)) return null
  if (isEditableFormControl(range.commonAncestorContainer)) return null

  const rect = range.getBoundingClientRect()
  if (rect.width === 0 && rect.height === 0) return null

  const containerRect = container.getBoundingClientRect()
  const rawLeft = rect.left - containerRect.left + rect.width / 2
  const clampedLeft = Math.max(64, Math.min(containerRect.width - 64, rawLeft))
  const belowTop = rect.bottom - containerRect.top + 8
  const aboveTop = rect.top - containerRect.top - 36
  const top =
    belowTop + 34 <= containerRect.height ? belowTop : Math.max(8, aboveTop)

  return { text, top, left: clampedLeft }
}

export function SelectionQuoteContainer({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)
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
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('[data-mf-quote-pill]')) return
      setFloating(null)
    }

    container.addEventListener('mouseup', updateSelection)
    container.addEventListener('keyup', updateSelection)
    container.addEventListener('scroll', clearOnScroll, true)
    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('selectionchange', updateSelection)

    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId)
      container.removeEventListener('mouseup', updateSelection)
      container.removeEventListener('keyup', updateSelection)
      container.removeEventListener('scroll', clearOnScroll, true)
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('selectionchange', updateSelection)
    }
  }, [])

  return (
    <div className='relative h-full w-full' ref={containerRef}>
      {children}
      {floating ? (
        <div
          className='pointer-events-auto absolute z-[var(--mf-layer-popover)] -translate-x-1/2 rounded-md border border-border bg-popover p-0.5 text-popover-foreground shadow-md'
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
        </div>
      ) : null}
    </div>
  )
}
