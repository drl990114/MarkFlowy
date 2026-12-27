const WINDOWS_ABSOLUTE_PATH = /^[A-Za-z]:[\\/]/
const WINDOWS_UNC_PATH = /^\\\\/
const NETWORK_PREFIX = /^(?:\\\\|\/\/)/

/** Only offer a workspace for an absolute local path below the filesystem root. */
export function getContainingWorkspaceFolder(path?: string): string | undefined {
  if (!path) return
  const network = NETWORK_PREFIX.test(path)
  const windows = WINDOWS_ABSOLUTE_PATH.test(path) || network
  if (!windows && !path.startsWith('/')) return
  const separator = windows
    ? Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'))
    : path.lastIndexOf('/')
  if (separator <= (windows ? 2 : 0) || separator === path.length - 1) return
  const folder = path.slice(0, separator)
  // A server and share are the volume root, just like a drive letter.
  if (network && folder.split(/[\\/]+/).filter(Boolean).length <= 2) return
  return folder
}

const normalizePath = (path: string) => {
  const windows = WINDOWS_ABSOLUTE_PATH.test(path) || WINDOWS_UNC_PATH.test(path)
  const normalized = (windows ? path.replace(/\\/g, '/') : path).replace(/\/{2,}/g, '/')
  return normalized.length > 1 ? normalized.replace(/\/+$/, '') : normalized
}

/** Preserve the display case of a descendant, even when Windows roots differ in case. */
export function getRelativeFilePath(path: string, rootPath: string): string | undefined {
  // Compare slash aliases only when an explicit UNC path disambiguates them.
  // Leave stored identity keys and POSIX case sensitivity unchanged.
  if (WINDOWS_UNC_PATH.test(path) || WINDOWS_UNC_PATH.test(rootPath)) {
    if (!NETWORK_PREFIX.test(path) || !NETWORK_PREFIX.test(rootPath)) return undefined
    path = path.replace(NETWORK_PREFIX, '\\\\')
    rootPath = rootPath.replace(NETWORK_PREFIX, '\\\\')
  }
  const key = getPathIdentityKey(path)
  const rootKey = getPathIdentityKey(rootPath)
  if (key === rootKey) return ''
  const prefix = rootKey.endsWith('/') ? rootKey : `${rootKey}/`
  if (!key.startsWith(prefix)) return undefined
  return normalizePath(path).split('/').slice(prefix.split('/').length - 1).join('/')
}

/** Rebase a file or descendant without confusing siblings or Windows path aliases. */
export function rebaseFilePath(
  path: string,
  oldRootPath: string,
  newRootPath: string,
): string | undefined {
  const suffix = getRelativeFilePath(path, oldRootPath)
  if (suffix === undefined) return undefined
  if (suffix === '') return newRootPath
  const windows = WINDOWS_ABSOLUTE_PATH.test(newRootPath) || WINDOWS_UNC_PATH.test(newRootPath)
  const separator = windows && newRootPath.includes('\\') ? '\\' : '/'
  const root = newRootPath.replace(windows ? /[\\/]+$/ : /\/+$/, '')
  return `${root}${separator}${separator === '\\' ? suffix.replace(/\//g, '\\') : suffix}`
}

/**
 * Produces a stable in-process key without assuming every POSIX volume is
 * case-insensitive. Physical aliases still require a backend file identity.
 */
export function getPathIdentityKey(path: string): string {
  const isWindowsPath = WINDOWS_ABSOLUTE_PATH.test(path) || WINDOWS_UNC_PATH.test(path)
  const normalized = normalizePath(path)
  return isWindowsPath ? normalized.toLowerCase() : normalized
}
