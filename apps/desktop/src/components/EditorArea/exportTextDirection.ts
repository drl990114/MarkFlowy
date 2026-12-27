import type { EditorTextDirection } from '@/stores/useFileTextDirectionStore'

const proseSelector = 'p,h1,h2,h3,h4,h5,h6'

/** Static previews do not inherit the editor's per-paragraph writing direction. */
export function applyExportTextDirection(root: HTMLElement, direction: EditorTextDirection = 'auto') {
  const preview = root.querySelector<HTMLElement>('.mf-preview-content')
  if (!preview) return
  const hasDirection = (element: HTMLElement) => {
    for (let current: HTMLElement | null = element; current && current !== preview; current = current.parentElement) {
      if (current.dir || current.style.direction || current.matches('table,pre,svg,math')) return true
    }
    return false
  }
  // Find inline code once for the whole preview, before adding direction to its
  // ancestors. Leading Latin identifiers must not determine Arabic prose direction.
  for (const code of preview.querySelectorAll<HTMLElement>(`:scope :is(${proseSelector}) code`)) {
    if (!hasDirection(code)) code.dir = 'ltr'
  }
  for (const block of preview.querySelectorAll<HTMLElement>(proseSelector)) {
    if (!hasDirection(block)) block.dir = direction
  }
}
