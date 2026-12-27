const arabicScript = /\p{Script=Arabic}/u

/**
 * WebKit can include a zero-width rect from the preceding space or punctuation
 * when measuring a word in pre-wrapped text. html2canvas 1.4 treats multiple
 * rects as a line break and paints each letter separately, losing Arabic shaping.
 * Start those words at offset zero in the JPG clone, without adding inline boxes.
 */
export function preserveClonedArabicWords(root: HTMLElement): void {
  const preview = root.querySelector('.mf-preview-content')
  if (!preview || !Intl.Segmenter) return

  const doc = root.ownerDocument
  const walker = doc.createTreeWalker(preview, NodeFilter.SHOW_TEXT)
  let words: Intl.Segmenter | undefined
  let next = walker.nextNode()
  while (next) {
    const text = next as Text
    next = walker.nextNode()
    if (!arabicScript.test(text.data) || text.parentElement?.closest('style,script,svg,math')) continue

    // Match html2canvas's word boundaries, keeping marks and joiners with the word.
    words ??= new Intl.Segmenter(undefined, { granularity: 'word' })
    const fragment = doc.createDocumentFragment()
    let start = 0
    for (const { index, segment } of words.segment(text.data)) {
      if (!index || !arabicScript.test(segment)) continue
      fragment.append(text.data.slice(start, index))
      start = index
    }
    if (start) {
      fragment.append(text.data.slice(start))
      text.replaceWith(fragment)
    }
  }
}
