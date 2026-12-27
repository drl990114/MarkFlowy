// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { desktopLightTheme } from '@markflowy/theme'
import * as rmeRuntime from 'rme'
import { createImageExportSurface, type ImageExportSurface } from './imageExportSurface'
import { exportHtmlDocument } from './exportHtmlDocument'
import { buildPdfExportDocument } from './pdf-export/pdfExportDocument'
import { changeLng, i18n, i18nInit } from '@/i18n'
import { Preview, ThemeProvider, type PreviewImageHydration } from 'rme'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const mermaid = vi.hoisted(() => ({
  render: vi.fn(),
}))

// Happy DOM has no SVG layout engine. Keep the workspace RME Markdown parser,
// static preview renderer and MathJax real; control only Mermaid's SVG output.
vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    registerIconPacks: vi.fn(),
    mermaidAPI: { getDiagramFromText: vi.fn(async () => ({ db: {} })) },
    render: mermaid.render,
  },
}))

vi.mock('@/stores/useThemeStore', () => ({
  FALLBACK_LIGHT_THEME: 'MarkFlowy Light',
  FALLBACK_DARK_THEME: 'MarkFlowy Dark',
}))

beforeAll(async () => {
  await i18nInit({ lng: 'en' })
})

beforeEach(() => {
  mermaid.render.mockReset()
})

afterEach(() => {
  cleanup()
})

describe('workspace RME static preview for JPG export', () => {
  it('settles only after rendered math, Mermaid and the complete document are committed', async () => {
    let finishMermaid!: (value: { svg: string }) => void
    mermaid.render.mockReturnValue(
      new Promise<{ svg: string }>((resolve) => {
        finishMermaid = resolve
      }),
    )
    const markdown = [
      '# Export document',
      'Inline formula $x^2+y^2$ ends here.',
      '$$\n\\frac{a}{b}\n$$',
      '```math\nc^2 = a^2 + b^2\n```',
      '```mermaid\nflowchart LR\n  A[Start] --> B[End]\n```',
      ...Array.from({ length: 260 }, (_, index) => `Complete paragraph ${index}.`),
      '```javascript\nconst ordinaryCode = "kept"\n```',
      'Final paragraph after all blocks.',
    ].join('\n\n')
    let hydration: PreviewImageHydration | null = null
    let settled = false
    const onError = vi.fn()
    const { container } = render(
      <ThemeProvider>
        <Preview
          doc={markdown}
          onError={onError}
          onImageHydrationChange={(current) => {
            hydration = current
            settled = false
            void current?.settled.then(() => {
              if (hydration === current) settled = true
            })
          }}
        />
      </ThemeProvider>,
    )

    await waitFor(() => expect(mermaid.render).toHaveBeenCalledOnce())
    expect(hydration).not.toBeNull()
    expect(settled).toBe(false)
    expect(container.querySelector('.mf-preview-loading')).not.toBeNull()
    expect(container.querySelector('.mf-preview-content')).toBeNull()
    expect(mermaid.render.mock.calls[0]?.[1]).toContain('flowchart LR')

    await act(async () => {
      finishMermaid({
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path d="M0 0L20 20"/></svg>',
      })
    })
    await waitFor(() => expect(settled).toBe(true))
    await hydration!.settled

    expect(onError).not.toHaveBeenCalled()
    expect(container.querySelectorAll('.mf-preview-math-inline svg')).toHaveLength(1)
    expect(container.querySelectorAll('.mf-preview-math svg')).toHaveLength(2)
    expect(container.querySelectorAll('.mf-preview-mermaid svg')).toHaveLength(1)
    expect(container.querySelector('.mf-preview-content')?.textContent).toContain(
      'Complete paragraph 259.',
    )
    expect(container.querySelector('.mf-preview-content')?.textContent).toContain(
      'Final paragraph after all blocks.',
    )
    expect(container.querySelector('pre[data-type="code-block"] code')?.textContent).toBe(
      'const ordinaryCode = "kept"',
    )
    expect(container.querySelector('.mf-preview-content')?.textContent).not.toContain(
      'flowchart LR',
    )
    expect(container.querySelector('.mf-preview-content')?.textContent).not.toContain(
      '\\frac{a}{b}',
    )
    expect(container.querySelector('.mf-preview-content')?.textContent).not.toContain('x^2+y^2')
    expect(
      container.querySelector(
        '.mf-preview-loading, .mf-preview-block-error, .mf-preview-error, .mf-math-error, .cm-editor, [contenteditable="true"]',
      ),
    ).toBeNull()
  })

  it('exposes a failed rich block after settling so the export readiness gate can reject it', async () => {
    mermaid.render.mockRejectedValue(new Error('Mermaid rendering failed'))
    let settled = false
    let currentHydration: PreviewImageHydration | null = null
    const onError = vi.fn()
    const { container } = render(
      <ThemeProvider>
        <Preview
          doc={'```mermaid\nflowchart LR\n  A --> B\n```'}
          onError={onError}
          onImageHydrationChange={(hydration) => {
            currentHydration = hydration
            settled = false
            void hydration?.settled.then(() => {
              if (currentHydration === hydration) settled = true
            })
          }}
        />
      </ThemeProvider>,
    )

    await waitFor(() => expect(settled).toBe(true))
    expect(container.querySelector('.mf-preview-block-error .mf-preview-error')?.textContent).toBe(
      'Mermaid rendering failed',
    )
    expect(container.querySelector('.mf-preview-content')?.textContent).not.toContain(
      'flowchart LR',
    )
    // RME intentionally embeds per-block errors in its static HTML; they do not
    // reach Preview's fatal onError callback, so exports also inspect the DOM.
    expect(onError).not.toHaveBeenCalled()
  })

  it('keeps the current language when a delayed export mounts with an obsolete theme snapshot', async () => {
    const source = document.createElement('div')
    document.body.append(source)
    let surface: ImageExportSurface | undefined
    await changeLng('tr')
    const changed = vi.fn()
    try {
      let load!: (runtime: typeof rmeRuntime) => void
      const runtime = new Promise<typeof rmeRuntime>((resolve) => { load = resolve })
      const result = createImageExportSurface({
        source,
        markdown: '`cli()` مرحبا بالعالم',
        delegateOptions: {},
        styleToken: { rootFontSize: '16px', rootLineHeight: '1.7' },
        theme: desktopLightTheme,
        editorThemeConfig: {
          name: 'MarkFlowy Light', mode: 'light', token: desktopLightTheme,
          codemirrorTheme: undefined, language: 'tr',
        },
        loadRuntime: () => runtime,
      })
      await changeLng('ar-EG')
      i18n.on('languageChanged', changed)
      await act(async () => { load(rmeRuntime) })
      surface = await result
      expect(i18n.language).toBe('ar-EG')
      expect(changed).not.toHaveBeenCalled()
      expect(surface.element.querySelector('p')?.dir).toBe('auto')
      expect(surface.element.querySelector('p code')?.getAttribute('dir')).toBe('ltr')
    } finally {
      i18n.off('languageChanged', changed)
      await act(async () => surface?.dispose())
      source.remove()
      await changeLng('en')
    }
  })

  it('returns a ready static export surface using the workspace renderer', async () => {
    // Match Mermaid's bounded, landscape flowchart. An unbounded square SVG
    // expands to a whole Letter page and invalidates the PDF text fixture.
    mermaid.render.mockResolvedValue({
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="100%" style="max-width: 204px" viewBox="0 0 204 64"><path stroke="currentColor" d="M8 32H196"/></svg>',
    })
    const source = document.createElement('div')
    document.body.append(source)
    let surface: ImageExportSurface | undefined
    try {
      let result!: Promise<ImageExportSurface>
      await act(async () => {
        result = createImageExportSurface({
          source,
          markdown: [
            '## 表格 Table\n\n[Anchor](#表格-table)\n\nInline $x^2$\n\n$$\n\\frac{a}{b}\n$$\n\n```mermaid\nflowchart LR\n A-->B\n```\n\n<script>alert(1)</script>\n\n<div onclick="alert(1)" style="background:url(https://bad.invalid)">Safe text</div>\n\nFinal paragraph',
            '### 重复标题',
            '| 名称 | 结果 |\n| --- | --- |\n| 表格内容 | 可选文本 |',
            '### 重复标题',
            '```typescript\nconst exportCode = "kept";\n```',
            '###### 深层标题',
            '跳级标题后的可选文字。',
          ].join('\n\n'),
          delegateOptions: {},
          styleToken: { rootFontSize: '16px', rootLineHeight: '1.7' },
          theme: desktopLightTheme,
          loadRuntime: async () => rmeRuntime,
        })
      })
      const settled = result.then((value) => {
        surface = value
      })
      await waitFor(() => expect(surface).toBeDefined())
      await settled
      expect(surface).toBeDefined()
      expect(surface!.element.querySelectorAll('svg')).toHaveLength(3)
      expect(surface!.element.textContent).toContain('Final paragraph')
      expect(surface!.element.textContent).not.toContain('flowchart LR')
      expect(surface!.element.textContent).not.toContain('x^2')
      expect(surface!.element.querySelector('.mf-preview-loading')).toBeNull()
      const html = await exportHtmlDocument(
        surface!.element.innerHTML,
        surface!.element,
        'Portable',
      )
      const exported = new DOMParser().parseFromString(html, 'text/html')
      expect(exported.querySelectorAll('svg')).toHaveLength(3)
      expect(exported.querySelector('.mf-preview-math-inline svg path')).not.toBeNull()
      expect(exported.querySelector('.mf-preview-mermaid svg path')).not.toBeNull()
      expect(exported.getElementById('表格-table')?.textContent).toBe('表格 Table')
      expect(exported.querySelector('a')?.getAttribute('href')).toBe('#表格-table')
      expect(exported.body.textContent).toContain('Safe text')
      expect(exported.body.textContent).toContain('Final paragraph')
      expect(
        exported.querySelector(
          'script,[onclick],[inert],[aria-hidden="true"],[data-mf-image-export]',
        ),
      ).toBeNull()
      expect(html).not.toContain('bad.invalid')
      expect(exported.head.querySelector('style')?.textContent?.length).toBeGreaterThan(500)
      const preview = surface!.element.querySelector<HTMLElement>('.mf-preview-content')!
      const pdf = await buildPdfExportDocument({
        root: surface!.element,
        html: preview.innerHTML,
        title: 'Portable PDF',
        paperSize: process.env.MARKFLOWY_PDF_TEST_PAPER === 'letter' ? 'letter' : 'a4',
        landscape: process.env.MARKFLOWY_PDF_TEST_LANDSCAPE === 'true',
      })
      if (process.env.MARKFLOWY_PDF_TEST_HTML_OUTPUT) {
        const { writeFile } = await import('node:fs/promises')
        await writeFile(process.env.MARKFLOWY_PDF_TEST_HTML_OUTPUT, pdf.html, 'utf8')
      }
      const pdfDocument = new DOMParser().parseFromString(pdf.html, 'text/html')
      const wrapperClasses = Array.from(preview.parentElement!.classList)
      expect(wrapperClasses.length).toBeGreaterThan(0)
      for (const name of wrapperClasses)
        expect(pdfDocument.querySelector(`.${name}`)).not.toBeNull()
      const pdfStyles = pdfDocument.head.querySelector('style')!.textContent!
      expect(wrapperClasses.some((name) => pdfStyles.includes(`.${name}`))).toBe(true)
      expect(pdfDocument.querySelectorAll('svg')).toHaveLength(3)
      expect(pdfDocument.getElementById('表格-table')?.textContent).toBe('表格 Table')
      expect(pdf.headingCount).toBe(4)
      expect([...pdfDocument.querySelectorAll('h2,h3,h6')].map((heading) => heading.id)).toEqual([
        '表格-table',
        '重复标题',
        '重复标题-1',
        '深层标题',
      ])
      expect(pdfDocument.querySelector('table')?.textContent).toContain('可选文本')
      expect(pdfDocument.querySelector('pre code')?.textContent).toBe('const exportCode = "kept";')
      expect(
        pdfDocument.querySelector('script,[inert],[aria-hidden="true"],[data-mf-image-export]'),
      ).toBeNull()
    } finally {
      await act(async () => surface?.dispose())
      expect(document.querySelector('[data-mf-image-export]')).toBeNull()
      source.remove()
    }
  })
})
