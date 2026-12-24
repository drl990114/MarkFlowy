import { fileURLToPath, pathToFileURL } from 'node:url'

type EditorLink =
  | { kind: 'external'; href: string }
  | { kind: 'file'; path: string; fragment: string }

// Resolve Markdown paths against the source file, never the Webview's origin.
// Keep fragments encoded for Capricorn and decode the filesystem path just once.
export function resolveEditorLink(value: string, source: string): EditorLink | undefined {
  const href = value.trim()
  if (!href || /\p{Cc}/u.test(href) || /^(?:[\\/]{2}|\?)/.test(href)) return
  try {
    const drivePath = /^[a-z]:[\\/]/i.test(href)
    const url = new URL(drivePath ? 'file:///' + href : href, pathToFileURL(source))
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      if (!/^https?:\/\/[^/\\]/i.test(href)) return
      return { kind: 'external', href: url.href }
    }
    if (url.protocol === 'mailto:' && url.pathname && !url.host) {
      return { kind: 'external', href: url.href }
    }
    if (url.protocol !== 'file:' || url.host) return
    const path = fileURLToPath(url)
    if (/^[\\/]{2}/.test(path) || /\p{Cc}/u.test(path)) return
    return { kind: 'file', path, fragment: url.hash }
  } catch {
    return undefined
  }
}
