import { SemanticThemeContext } from '@/themes/context'
import { rmeEditorTokens } from '@/themes/editorTokens'
import { codeMirrorSyntaxStyles } from '@markflowy/theme/semantic'
import { useContext, useMemo } from 'react'
import type { RmeRuntime } from './rmeRuntime'
import { alignCodeMirrorTheme } from '@/appThemeTokens'
import { isInitialized } from '@/i18n'
import { EditorThemeContext } from '@/editorThemeContext'
import { FALLBACK_DARK_THEME, FALLBACK_LIGHT_THEME } from '@/stores/useThemeStore'

/** The optional engine supplies its theme implementation only after it is needed. */
export function RmeThemeProvider({
  children,
  runtime,
}: BaseComponentProps & { runtime: RmeRuntime }) {
  const config = useContext(EditorThemeContext)
  const semantic = useContext(SemanticThemeContext)
  const theme = useMemo(() => {
    if (!config) return undefined
    const { darkTheme, lightTheme } = runtime
    const baseTheme =
      config.mode === 'dark' ? darkTheme.codemirrorTheme : lightTheme.codemirrorTheme
    if (semantic)
      return {
        mode: config.mode,
        token: {
          ...config.token,
          ...rmeEditorTokens(semantic),
        },
        codemirrorTheme: {
          ...baseTheme,
          settings: {
            ...baseTheme.settings,
            background: semantic['editor.code.background'],
            foreground: semantic['editor.code.foreground'],
            caret: semantic['editor.caret'],
            selection: semantic['editor.selection.background'],
            gutterBackground: semantic['editor.code.background'],
            gutterForeground: semantic['editor.muted'],
            lineHighlight: semantic['editor.code.activeLine'],
          },
          styles: codeMirrorSyntaxStyles(semantic),
        },
      }
    const builtIn = config.name === FALLBACK_LIGHT_THEME || config.name === FALLBACK_DARK_THEME
    return {
      mode: config.mode,
      token: config.token,
      codemirrorTheme:
        config.codemirrorTheme ??
        (builtIn
          ? alignCodeMirrorTheme({ baseTheme, mode: config.mode, theme: config.token })
          : undefined),
    }
  }, [config, runtime, semantic])
  // RME and Desktop share one i18next instance. A late editor or export must
  // never switch it back to the language captured with an earlier theme.
  const language = config?.language && !isInitialized() ? config.language : undefined
  const i18n = useMemo(() => (language ? { language } : undefined), [language])
  if (!config) return children
  const ThemeProvider = runtime.ThemeProvider
  return (
    <ThemeProvider theme={theme} i18n={i18n}>
      {children}
    </ThemeProvider>
  )
}
