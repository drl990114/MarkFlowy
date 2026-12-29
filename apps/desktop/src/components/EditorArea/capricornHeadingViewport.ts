import { getCapricornNavigation } from './capricornNavigation'
import type { CapricornHeading, CapricornRuntimeSession } from './capricornRuntimeAdapter'

export function getCapricornSelectionHeadingId(
  session: CapricornRuntimeSession,
  headings: readonly CapricornHeading[],
): string | null {
  return headings.length ? getCapricornNavigation(session).getSelectionHeadingId(headings) : null
}

export function getCapricornViewportBlock(container: HTMLElement, top: number): Element | null {
  const children = container.querySelector(
    '[data-cap-content] [data-cap-editable][data-cap-key]',
  )?.children
  if (!children) return null
  // Mounted top-level blocks are in document order, between virtual spacers.
  let low = 0
  let high = children.length - 1
  while (low <= high && !children[low].hasAttribute('data-cap-key')) low++
  while (low <= high && !children[high].hasAttribute('data-cap-key')) high--
  if (low > high) return null
  const first = low
  const last = high
  while (low < high) {
    const middle = (low + high) >>> 1
    const block = children[middle]
    const rect = block.getBoundingClientRect()
    if (!block.hasAttribute('data-cap-key') || !rect.height) break
    if (rect.bottom < top) low = middle + 1
    else high = middle
  }
  // Except for the original right boundary, high is a measured visible block.
  if (low === high && high !== last) return children[low]

  // When a spacer or a collapsed block interrupts the search, only the remaining
  // range is uncertain. Each advance of low put a visible block just before it.
  let anchor = low > first ? children[low - 1] : null
  for (let index = low; index <= high; index++) {
    const child = children[index]
    const key = child.getAttribute('data-cap-key')
    if (!key) continue
    const rect = child.getBoundingClientRect()
    if (!rect.height) continue
    anchor = child
    if (rect.bottom >= top) break
  }
  return anchor
}

export function getCapricornActiveHeadingId(
  session: CapricornRuntimeSession,
  container: HTMLElement,
  headings: readonly CapricornHeading[],
  scrollEl: HTMLElement,
): string | null {
  if (!headings.length || !container.isConnected) return null
  const viewportTop = scrollEl.getBoundingClientRect().top + 16
  const anchorKey = getCapricornViewportBlock(container, viewportTop)?.getAttribute('data-cap-key')
  return anchorKey
    ? getCapricornNavigation(session).getViewportHeadingId(anchorKey, headings)
    : null
}
