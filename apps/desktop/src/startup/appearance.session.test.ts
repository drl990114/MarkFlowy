import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { LazyStore } from '@tauri-apps/plugin-store'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LAST_WINDOW_SESSION_KEY,
  readWindowSession,
  windowSessionKey,
  type WindowSession,
} from '@/services/window-session'
import {
  normalizeStartupAppearance,
  persistStartupAppearance,
  readWindowBootstrap,
} from './appearance'

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }))

vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock, isTauri: () => false }))
vi.mock('@/helper/logger', () => ({ logger: { error: vi.fn() } }))
vi.mock('@/i18n', () => ({ i18n: { t: () => 'Untitled' }, t: (key: string) => key }))

const desktopRoot = process.cwd().endsWith('apps/desktop')
  ? process.cwd()
  : resolve(process.cwd(), 'apps/desktop')
const indexHtml = readFileSync(resolve(desktopRoot, 'index.html'), 'utf8')
const bootstrapScript = indexHtml.match(/<script>\s*([\s\S]*?)<\/script>/)?.[1]

const session = (label: string): WindowSession => ({
  version: 1,
  windowLabel: label,
  rootPath: `/${label}`,
  files: [{ id: label, name: 'note.md', path: `/${label}/note.md`, ext: 'md' }],
  editorLayout: { type: 'leaf', id: `${label}-group`, opened: [label], activeId: label },
  activeGroupId: `${label}-group`,
  drafts: { version: 2, documents: [] },
})

const mainSession = session('main')
const childSession = session('main_workspace_a')
const lastActiveSession = session('main_unrelated')

beforeEach(() => {
  invokeMock.mockReset().mockResolvedValue(undefined)
  window.localStorage.clear()
  window.sessionStorage.clear()
  Object.defineProperty(window, '__TAURI_INTERNALS__', { configurable: true, value: {} })
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList)
})

afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
  window.sessionStorage.clear()
  delete window.__MARKFLOWY_BOOTSTRAP__
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__')
  window.openedUrls = null
  document.documentElement.removeAttribute('data-mf-theme')
  document.documentElement.removeAttribute('style')
})

it('uses a light first paint when no appearance is saved and the system is dark', () => {
  vi.mocked(window.matchMedia).mockReturnValue({ matches: true } as MediaQueryList)

  expect(bootstrapScript).toBeTruthy()
  window.eval(bootstrapScript!)

  const root = document.documentElement
  expect(root.dataset.mfTheme).toBe('light')
  expect(root.style.colorScheme).toBe('light')
  expect(readWindowBootstrap(window)).toMatchObject({
    preference: 'light',
    resolvedMode: 'light',
    themeId: 'MarkFlowy Light',
  })
})

describe.each([
  { name: 'exact main session', fields: { restoreSessionLabel: 'main' }, expected: mainSession },
  {
    name: 'remapped child session',
    fields: { restoreSessionLabel: 'main_workspace_a' },
    expected: childSession,
  },
  {
    name: 'fresh window after an empty manifest',
    fields: { restoreSessionLabel: null },
    expected: undefined,
  },
  { name: 'legacy launch without a session field', fields: {}, expected: lastActiveSession },
])('window session bootstrap: $name', ({ fields, expected }) => {
  it('preserves the restore instruction through HTML, initialization and persistence', async () => {
    const bootstrap = {
      appearance: normalizeStartupAppearance({ preference: 'light' }, 'light'),
      openedUrls: ['file:///tmp/notes,2026.md'],
      sessionId: 'native-session',
      ...fields,
    }
    window.__MARKFLOWY_BOOTSTRAP__ = bootstrap

    // Check every handoff in one startup instead of rerunning the same stages
    // independently and again in a complete-startup case.
    expect(bootstrapScript).toBeTruthy()
    window.eval(bootstrapScript!)
    expect(window.__MARKFLOWY_BOOTSTRAP__).toStrictEqual(bootstrap)

    readWindowBootstrap(window)
    expect(window.__MARKFLOWY_BOOTSTRAP__).toStrictEqual(bootstrap)

    await persistStartupAppearance(bootstrap.appearance, window)
    expect(invokeMock).toHaveBeenCalledWith('save_startup_appearance', {
      appearance: bootstrap.appearance,
    })
    // Strict equality distinguishes a missing legacy field from an explicit null.
    expect(window.__MARKFLOWY_BOOTSTRAP__).toStrictEqual(bootstrap)

    const data = new Map<string, unknown>([
      [LAST_WINDOW_SESSION_KEY, windowSessionKey(lastActiveSession.windowLabel)],
      ...[mainSession, childSession, lastActiveSession].map(
        (snapshot): [string, unknown] => [windowSessionKey(snapshot.windowLabel), snapshot],
      ),
    ])
    const get = vi.fn(async (key: string) => data.get(key))
    const store: Pick<LazyStore, 'get' | 'set' | 'save'> = {
      get: async <T,>(key: string) => (await get(key)) as T | undefined,
      set: vi.fn(),
      save: vi.fn(),
    }

    expect(
      await readWindowSession(store, 'main', window.__MARKFLOWY_BOOTSTRAP__?.restoreSessionLabel),
    ).toEqual(expected)
    if (!expected) expect(get).not.toHaveBeenCalled()
  })
})
