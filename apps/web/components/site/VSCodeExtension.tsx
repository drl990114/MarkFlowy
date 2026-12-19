import { useTranslation } from 'next-i18next'
import { DOWNLOAD_URL } from '../../utils/website'
import SiteArrow from './Arrow'
import Reveal from './Reveal'

export default function VSCodeExtension({ version }: { version?: string | null }) {
  const { t } = useTranslation()

  return (
    <section className='mf-vscode' id='vscode' aria-labelledby='vscode-title'>
      <div className='mf-container mf-vscode-layout'>
        <Reveal>
          <p className='mf-eyebrow'>
            <i className='ri-code-box-line' aria-hidden='true' />
            MarkFlowy for VS Code
          </p>
          <h2 className='mf-section-title' id='vscode-title'>
            {t('site.vscode.title')}
          </h2>
          <p className='mf-section-copy'>{t('site.vscode.body')}</p>
          <p className='mf-vscode-toggle'>{t('site.vscode.toggle')}</p>
          <dl className='mf-vscode-shortcuts'>
            <div>
              <dt>macOS</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>Cmd</kbd> + <kbd>E</kbd>
              </dd>
            </div>
            <div>
              <dt>Windows / Linux</dt>
              <dd>
                <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>E</kbd>
              </dd>
            </div>
          </dl>
        </Reveal>
        <Reveal className='mf-vscode-install'>
          <div className='mf-vscode-heading'>
            <h3>{t('site.vscode.install')}</h3>
            <span>VS Code 1.150+</span>
          </div>
          {version ? (
            <a
              className='mf-button'
              href={`${DOWNLOAD_URL}/download/mf-vscode-v${version}/markflowy-vscode-${version}.vsix`}
            >
              <i className='ri-download-line' aria-hidden='true' />
              {t('site.vscode.download')} · v{version}
            </a>
          ) : version === null ? (
            <p>{t('site.vscode.pending')}</p>
          ) : (
            <a className='mf-text-link' href={`${DOWNLOAD_URL}?q=mf-vscode-v`}>
              {t('site.vscode.releases')}
              <SiteArrow />
            </a>
          )}
          <ol>
            <li>{t('site.vscode.select')}</li>
            <li>{t('site.vscode.open')}</li>
          </ol>
        </Reveal>
      </div>
    </section>
  )
}
