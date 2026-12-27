import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HoxRoot } from 'hox'
import { enableMapSet } from 'immer'
import { lazy, StrictMode, Suspense, useLayoutEffect } from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import 'remixicon/fonts/remixicon.css'
import App from './App'
import AppThemeProvider from './AppThemeProvider'
import { AsyncSurface } from './components/AsyncSurface'
import { RenderErrorBoundary } from './components/RenderErrorBoundary'
import { getPdfPrintWindowRequest } from './components/EditorArea/pdf-print/pdfPrintWindow'
import { startAppSetup } from './hooks/useAppSetup'
import { i18n } from './i18n'
import { applyStartupAppearance, readWindowBootstrap } from './startup/appearance'
import { markBootShellReady } from './startup/boot'
import { initStartupPerformance } from './startup/performance'
import { markStartupInteractive } from './startup/interactive'
import './atom.css'
import './normalize.css'
import 'zens/esm/styles.css'
import './ui.css'

initStartupPerformance()
applyStartupAppearance(readWindowBootstrap())

enableMapSet()

const queryClient = new QueryClient()
const PdfPrintWindowApp = lazy(() => import('./components/EditorArea/pdf-print/PdfPrintWindowApp')
  .then((module) => ({ default: module.PdfPrintWindowApp })))

const Main = () => {
  useLayoutEffect(() => {
    const updateLanguage = (language: string) => {
      document.documentElement.lang = language === 'cn' ? 'zh-CN' : language === 'frFR' ? 'fr-FR' : language
    }
    if (i18n.language) updateLanguage(i18n.language)
    i18n.on('languageChanged', updateLanguage)
    return () => {
      i18n.off('languageChanged', updateLanguage)
    }
  }, [])

  return (
    <AppThemeProvider>
      <App />
    </AppThemeProvider>
  )
}

const AppRenderFailure = ({ error, reset }: { error: unknown; reset: () => void }) => {
  useLayoutEffect(() => {
    markBootShellReady()
    markStartupInteractive('error')
  }, [])

  return (
    <div className='flex h-screen w-screen'>
      <AsyncSurface
        state={{
          status: 'error',
          title: 'Unable to render MarkFlowy',
          description: error instanceof Error ? error.message : undefined,
          retry: reset,
        }}
      >
        {() => null}
      </AsyncSurface>
    </div>
  )
}

const rootElement = document.getElementById('root')!
const pdfPrintWindowRequest = getPdfPrintWindowRequest()
rootElement.addEventListener('dragover', (e) => {
  e.preventDefault()
})
rootElement.addEventListener('drop', (event) => {
  event.preventDefault()
})

if (pdfPrintWindowRequest) {
  document.documentElement.classList.add('mf-pdf-print-window')
  document.body.classList.add('mf-pdf-print-window')
  markBootShellReady()
  ReactDOM.createRoot(rootElement).render(
    <Suspense fallback={null}>
      <PdfPrintWindowApp request={pdfPrintWindowRequest} />
    </Suspense>,
  )
} else {
  void startAppSetup()
  ReactDOM.createRoot(rootElement).render(
    <StrictMode>
      <HoxRoot>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            <RenderErrorBoundary
              fallback={({ error, reset }) => <AppRenderFailure error={error} reset={reset} />}
            >
              <Main />
            </RenderErrorBoundary>
          </BrowserRouter>
        </QueryClientProvider>
      </HoxRoot>
    </StrictMode>,
  )
}
