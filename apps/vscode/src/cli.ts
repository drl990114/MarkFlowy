import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { access, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, isAbsolute, join, normalize, relative, sep, toNamespacedPath } from 'node:path'

export function desktopExtensions(values: unknown): string[] {
  if (!Array.isArray(values)) return []
  const result = new Set<string>()
  for (const value of values) {
    if (typeof value !== 'string') continue
    const extension = value.trim().replace(/^\./, '').toLowerCase()
    if (/^[a-z\d][a-z\d_+-]*$/.test(extension)) result.add('.' + extension)
  }
  return [...result]
}

export function supportsDesktop(path: string, extensions: string[]) {
  return extensions.includes(extname(path).toLowerCase())
}

export function appExecutable(path: string) {
  return process.platform === 'darwin' && /\.app\/?$/i.test(path)
    ? join(path, 'Contents', 'MacOS', 'markflowy')
    : path
}

function candidates() {
  if (process.platform === 'win32') {
    return [
      process.env.LOCALAPPDATA,
      process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs'),
      process.env.ProgramFiles,
      process.env['ProgramFiles(x86)'],
    ]
      .filter((dir): dir is string => !!dir)
      .map((dir) => join(dir, 'MarkFlowy', 'markflowy.exe'))
  }
  const paths = [
    join(homedir(), '.local/bin/markflowy'),
    '/usr/local/bin/markflowy',
    '/usr/bin/markflowy',
  ]
  if (process.platform === 'darwin') {
    paths.unshift(
      '/Applications/MarkFlowy.app',
      join(homedir(), 'Applications/MarkFlowy.app'),
      '/opt/homebrew/bin/markflowy',
    )
  }
  return paths
}

// Automatic discovery is confined to installation locations. Never execute
// a relative path, a repository-local binary, or a Windows command shim.
export async function findExecutable(configured: string, roots: string[]) {
  const folders = await Promise.all(roots.map((root) => realpath(root).catch(() => root)))
  for (const candidate of configured ? [configured] : candidates()) {
    if (!isAbsolute(candidate)) continue
    try {
      const path = await realpath(appExecutable(candidate))
      if (process.platform === 'win32' && !/\.exe$/i.test(path)) continue
      if (
        folders.some((folder) => {
          const part = relative(folder, path)
          return !isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep)
        })
      )
        continue
      if (!(await stat(path)).isFile()) continue
      await access(path, constants.X_OK)
      return path
    } catch {
      // Absent or inaccessible installation.
    }
  }
  return undefined
}

export interface CliResponse {
  exit: string | number
  output: unknown
}

export function runCli(executable: string, args: string[]): Promise<CliResponse> {
  return new Promise((resolve) => {
    execFile(
      executable,
      args,
      {
        cwd: homedir(),
        shell: false,
        windowsHide: true,
        encoding: 'utf8',
        timeout: args[0] === 'status' ? 5000 : 35000,
      },
      (error, stdout) => {
        const exit = error?.killed ? 'timeout' : error ? (error.code ?? 1) : 0
        let output: unknown
        try {
          output = JSON.parse(stdout)
        } catch {
          // Non-protocol output cannot confirm that the target file opened.
        }
        resolve({ exit, output })
      },
    )
  })
}

export function compatible({ exit, output }: CliResponse) {
  return (
    exit === 0 &&
    !!output &&
    typeof output === 'object' &&
    'cliProtocolVersion' in output &&
    output.cliProtocolVersion === 1
  )
}

export function openArgs(path: string, saved: boolean) {
  return ['file', 'open', '--wait', saved ? 'applied' : 'visible', '--json', '--', path]
}

export function openResult({ exit, output }: CliResponse, path: string, saved: boolean) {
  if (exit === 'timeout') return 'timeout'
  if (!output || typeof output !== 'object') return 'failed'
  const { protocolVersion, ok, code, result } = output as Record<string, unknown>
  if (protocolVersion !== 1) return 'failed'
  if (code === 'timeout') return 'timeout'
  if (code === 'content_conflict') return 'conflict'
  if (exit !== 0 || ok !== true || !result || typeof result !== 'object') return 'failed'
  const state = result as Record<string, unknown>
  if (
    typeof state.path !== 'string' ||
    toNamespacedPath(normalize(state.path)) !== toNamespacedPath(normalize(path)) ||
    state.visible !== true ||
    state.ready !== true ||
    state.open !== true
  )
    return 'failed'
  if (code === 'content_applied' && state.applied === true) return 'applied'
  if (!saved && code === 'file_visible' && state.applied === false) return 'visible'
  return 'failed'
}

export class SingleFlight {
  private readonly pending = new Map<string, Promise<void>>()

  run(key: string, work: () => Promise<void>) {
    const current = this.pending.get(key)
    if (current) return current
    const task = Promise.resolve()
      .then(work)
      .finally(() => this.pending.delete(key))
    this.pending.set(key, task)
    return task
  }
}
