import { BrainIcon, ChevronDownIcon, ChevronRightIcon } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/cn'

export type ReasoningBlockProps = {
  text: string
  status?: { type: string }
  thinkingLabel?: string
  thoughtProcessLabel?: string
}

export function ReasoningBlockView({
  text,
  status,
  thinkingLabel = 'Thinking…',
  thoughtProcessLabel = 'Thought process',
}: ReasoningBlockProps) {
  const isRunning = status?.type === 'running'
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null)
  const expanded = userExpanded ?? isRunning
  const trimmed = text.trim()

  if (!trimmed) return null

  return (
    <div className='mb-2 rounded-md border border-border/80 bg-muted/40 text-ui-caption text-muted-foreground'>
      <button
        aria-expanded={expanded}
        className='flex w-full items-center gap-1.5 px-2.5 py-1.5 text-start font-medium text-muted-foreground transition-colors hover:text-foreground'
        onClick={() => setUserExpanded((prev) => !(prev ?? isRunning))}
        type='button'
      >
        <BrainIcon aria-hidden='true' className='size-3.5 shrink-0' />
        <span className='min-w-0 flex-1 truncate'>
          {isRunning ? thinkingLabel : thoughtProcessLabel}
        </span>
        {expanded ? (
          <ChevronDownIcon aria-hidden='true' className='size-3.5 shrink-0' />
        ) : (
          <ChevronRightIcon aria-hidden='true' className='size-3.5 shrink-0' />
        )}
      </button>
      {expanded ? (
        <div
          className={cn(
            'max-h-60 overflow-y-auto border-t border-border/60 px-2.5 py-2 whitespace-pre-wrap break-words leading-relaxed text-muted-foreground',
          )}
        >
          {trimmed}
        </div>
      ) : null}
    </div>
  )
}
