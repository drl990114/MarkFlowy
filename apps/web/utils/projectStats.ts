export type ProjectStats = {
  stars: number
  forks: number
  downloads: number
  checkedAt: string
  /** Optional GitHub VSIX download. Marketplace installation is independent of GitHub releases. */
  vscodeVersion?: string | null
}

const repository = 'https://api.github.com/repos/drl990114/MarkFlowy'
const packageFile = /\.(dmg|exe|msi|deb|rpm|appimage|zip|tar\.gz)$/i
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

// Verified against the repository and all 65 stable GitHub releases on 2026-09-21.
// Count installation/update packages only; exclude install.json and signatures.
export const projectStatsSnapshot: ProjectStats = {
  stars: 2393,
  forks: 93,
  downloads: 28848,
  checkedAt: '2026-09-21',
}

type ReleaseSummary = { downloads: number; vscodeVersion: string | null }

// Match the stable tag and asset written by vscode-release.yml on the same release.
const vscodeTag = /^mf-vscode-v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/

function collectReleases(releases: unknown[], summary: ReleaseSummary) {
  for (const value of releases) {
    if (!value || typeof value !== 'object') throw new Error('Invalid release')
    const release = value as Record<string, unknown>
    if (release.draft === true || release.prerelease === true) continue
    if (release.draft !== false || release.prerelease !== false || !Array.isArray(release.assets)) {
      throw new Error('Invalid release metadata')
    }
    const version = typeof release.tag_name === 'string' && vscodeTag.exec(release.tag_name)?.[1]
    for (const assetValue of release.assets as unknown[]) {
      if (!assetValue || typeof assetValue !== 'object') throw new Error('Invalid release asset')
      const asset = assetValue as Record<string, unknown>
      if (typeof asset.name !== 'string') throw new Error('Invalid asset name')
      if (
        version &&
        asset.name === `markflowy-vscode-${version}.vsix` &&
        asset.state === 'uploaded' &&
        isCount(asset.size) &&
        asset.size > 0 &&
        (!summary.vscodeVersion ||
          version.localeCompare(summary.vscodeVersion, 'en', { numeric: true }) > 0)
      ) {
        summary.vscodeVersion = version
      }
      if (!packageFile.test(asset.name)) continue
      if (!isCount(asset.download_count)) throw new Error('Invalid download count')
      summary.downloads += asset.download_count
    }
  }
}

/** Fetch only on the server through homepage ISR; never expose a GitHub token. */
export async function loadProjectStats(fetcher: typeof fetch = fetch): Promise<ProjectStats> {
  try {
    const options = {
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(5000),
    }
    const read = async (url: string): Promise<unknown> => {
      const response = await fetcher(url, options)
      if (!response.ok) throw new Error(`GitHub returned ${response.status}`)
      return response.json()
    }
    const loadReleases = async () => {
      const summary: ReleaseSummary = { downloads: 0, vscodeVersion: null }
      // A bounded request budget avoids hanging ISR. Never publish a partial sum.
      for (let page = 1; page <= 20; page++) {
        const releases = await read(`${repository}/releases?per_page=100&page=${page}`)
        if (!Array.isArray(releases)) throw new Error('Invalid release list')
        collectReleases(releases, summary)
        if (releases.length < 100) return summary
      }
      throw new Error('Release pagination exceeded the request budget')
    }
    const [repo, releases] = await Promise.all([read(repository), loadReleases()])
    if (!repo || typeof repo !== 'object') throw new Error('Invalid repository')
    const { stargazers_count: stars, forks_count: forks } = repo as Record<string, unknown>
    if (!isCount(stars) || !isCount(forks) || !isCount(releases.downloads)) {
      throw new Error('Invalid project statistics')
    }
    return { stars, forks, ...releases, checkedAt: new Date().toISOString() }
  } catch {
    // Keep the verified snapshot's original date instead of presenting stale data as live.
    return { ...projectStatsSnapshot }
  }
}
