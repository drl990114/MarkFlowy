import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import { expect, it, vi } from 'vitest'
import { exportHtmlDocument } from './exportHtmlDocument'
import { buildPdfExportDocument } from './pdf-export/pdfExportDocument'

vi.mock('@/helper/image', () => ({ getExportableImageSrc: vi.fn() }))

it('hides only nested list guides in exported previews, including standalone HTML and PDF', async () => {
  const style = document.createElement('style')
  style.textContent = readFileSync(resolve('src/components/EditorArea/exportPreview.css'), 'utf8')
  const root = document.createElement('div')
  root.innerHTML = `<div class="mf-preview-content">
    <ul><li>Outer<ol><li>Inner</li></ol></li></ul>
    <ol><li>Ordered<ul><li data-checked="true">Task</li></ul></li></ol>
    <blockquote>Quote</blockquote>
  </div>`
  document.head.append(style)
  document.body.append(root)
  try {
    const rule = style.sheet!.cssRules[0] as CSSStyleRule
    expect(rule.style.content).toBe('none')
    expect(rule.selectorText).toMatch(/::before$/)
    const selector = rule.selectorText.replace(/::before$/, '')
    const matches = (scope: ParentNode, target = selector) =>
      Array.from(scope.querySelectorAll(target), (node) => node.textContent)
    expect(matches(root)).toEqual([])
    root.dataset.mfImageExport = 'true'
    expect(matches(root)).toEqual(['Inner', 'Task'])
    const html = await exportHtmlDocument(root.innerHTML, root, 'Lists')
    delete root.dataset.mfImageExport
    root.className = 'mf-pdf-print-root'
    const pdf = await buildPdfExportDocument({
      root,
      html: root.querySelector('.mf-preview-content')!.innerHTML,
      title: 'Lists',
      paperSize: 'a4',
      landscape: false,
    })
    for (const result of [html, pdf.html]) {
      const doc = new DOMParser().parseFromString(result, 'text/html')
      const css = postcss.parse(doc.querySelector('style')!.textContent!)
      const guides: string[] = []
      css.walkDecls('content', (declaration) => {
        const parent = declaration.parent
        if (declaration.value === 'none' && parent?.type === 'rule') {
          guides.push(parent.selector.replace(/::before$/, ''))
        }
      })
      expect(guides).toHaveLength(1)
      expect(matches(doc, guides[0])).toEqual(['Inner', 'Task'])
      expect(doc.querySelector('blockquote')?.textContent).toBe('Quote')
      expect(doc.querySelector('[data-checked]')?.textContent).toBe('Task')
    }
  } finally {
    root.remove()
    style.remove()
  }
})
