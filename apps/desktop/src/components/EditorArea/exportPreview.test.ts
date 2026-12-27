import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import { expect, it, vi } from 'vitest'
import { applyExportTextDirection } from './exportTextDirection'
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
it.each(['auto', 'ltr', 'rtl'] as const)('preserves %s prose direction in HTML and PDF', async (direction) => {
  const root = document.createElement('div')
  root.innerHTML = `<div class="mf-preview-content" style="direction:ltr">
    <h2>English · العربية</h2><p><code>foo()</code> مرحبا بالعالم</p>
    <ul><li><p>قائمة</p></li></ul><blockquote><p>İlk satır</p></blockquote>
    <div dir="rtl"><p>Explicit</p></div><p dir="ltr">Fixed</p>
    <p style="direction:rtl">Other</p><pre><code>const foo = 1</code></pre>
    <table><tbody><tr><td><p>خانة</p></td></tr></tbody></table>
  </div>`
  root.dataset.mfImageExport = 'true'
  document.body.append(root)
  try {
    applyExportTextDirection(root, direction)
    const verify = (scope: ParentNode) => {
      expect(scope.querySelector('h2')?.getAttribute('dir')).toBe(direction)
      expect(scope.querySelector('p code')?.getAttribute('dir')).toBe('ltr')
      expect(Array.from(scope.querySelectorAll('p'), (p) => p.getAttribute('dir')))
        .toEqual([direction, direction, direction, null, 'ltr', null, null])
      expect(scope.querySelector('table[dir],pre[dir],pre code[dir]')).toBeNull()
    }
    verify(root)
    const html = await exportHtmlDocument(root.innerHTML, root, 'Mixed')
    delete root.dataset.mfImageExport
    root.className = 'mf-pdf-print-root'
    const pdf = await buildPdfExportDocument({
      root,
      html: root.querySelector('.mf-preview-content')!.innerHTML,
      title: 'Mixed',
      paperSize: 'a4',
      landscape: false,
    })
    for (const markup of [html, pdf.html]) {
      verify(new DOMParser().parseFromString(markup, 'text/html'))
    }
  } finally {
    root.remove()
  }
})

it('bounds direction queries for a long mixed-language export and respects nested direction overrides', () => {
  const root = document.createElement('div')
  root.innerHTML = `<div class="mf-preview-content">
    ${'<p><strong>عنوان</strong> İstanbul</p>'.repeat(512)}
    <h3><a href="#test"><code>cli()</code></a> مرحبا</h3>
    <p><span dir="rtl"><code>user</code></span><code dir="auto">name</code></p>
    <blockquote style="direction: rtl"><p><code>quote</code></p></blockquote>
    <pre><code>const foo = 1</code></pre>
    <table><tbody><tr><td><p><code>cell</code></p></td></tr></tbody></table>
    <div><code>other</code></div>
  </div>`
  const queries = vi.spyOn(Element.prototype, 'querySelectorAll')
  try {
    applyExportTextDirection(root)
    expect(queries.mock.calls.length).toBeLessThanOrEqual(2)
  } finally {
    queries.mockRestore()
  }
  expect(root.querySelectorAll('p[dir="auto"]')).toHaveLength(513)
  expect(root.querySelector('h3')?.dir).toBe('auto')
  expect(Array.from(root.querySelectorAll('code'), (code) => code.getAttribute('dir')))
    .toEqual(['ltr', null, 'auto', null, null, null, null])
})
