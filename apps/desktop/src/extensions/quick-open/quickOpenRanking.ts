import { defaultFilter } from 'cmdk'
import { normalizeCommandText } from '@/components/ui/command-filter'

export interface QuickOpenFile {
  id: string
  name: string
  path?: string
  relativePath: string
  ext?: string
  fileId?: string
}

export type QuickOpenCandidate = Pick<QuickOpenFile, 'id' | 'name' | 'relativePath' | 'fileId'> & {
  searchPath: string
  scoringName?: string
  scoringPath?: string
  nameMask?: number
  pathMask?: number
}

export function createQuickOpenCandidates(files: readonly QuickOpenFile[]): QuickOpenCandidate[] {
  return files.map(({ id, name, relativePath, fileId }) => ({
    id,
    name,
    relativePath,
    searchPath: relativePath.replace(/\\/g, '/'),
    fileId,
  }))
}

// cmdk allows transpositions and repeated letters, but every distinct ASCII
// letter/digit must occur. Collisions only cause an extra call to defaultFilter.
function characterMask(lower: string): number {
  let mask = 0
  for (let i = 0; i < lower.length; i++) {
    const c = lower.charCodeAt(i)
    if ((c >= 97 && c <= 122) || (c >= 48 && c <= 57)) mask |= 1 << (c & 31)
  }
  return mask
}

function scoreCandidate(file: QuickOpenCandidate, search: string, required: number) {
  // Build the hints in the scoring slices, off the main thread for large sets.
  const scoringName = file.scoringName ??= normalizeCommandText(file.name)
  const nameMask = required ? (file.nameMask ??= characterMask(scoringName.toLowerCase())) : 0
  const name = (nameMask & required) === required
    ? defaultFilter(scoringName, search)
    : 0
  // A path match scores at most 0.9, even when it matches exactly.
  if (name >= 0.9 || file.name === file.searchPath) return name
  const scoringPath = file.scoringPath ??= normalizeCommandText(file.searchPath)
  if (required) {
    file.pathMask ??= characterMask(scoringPath.toLowerCase())
    if ((file.pathMask & required) !== required) return name
  }
  return Math.max(name, defaultFilter(scoringPath, search) * 0.9)
}

/** Cooperative scoring and stable merge sort, shared by the Worker and fallback. */
export function* rankQuickOpenSteps(
  files: readonly QuickOpenCandidate[],
  query: string,
  recentIds: readonly string[],
): Generator<void, number[]> {
  const search = normalizeCommandText(query.trim().replace(/\\/g, '/'))
  const required = characterMask(search.toLowerCase())
  const recency = new Map(recentIds.map((id, index) => [id, index]))
  const scores = new Float64Array(files.length)
  let ranked: number[] = []
  for (let index = 0; index < files.length; index++) {
    const file = files[index]
    const score = search ? scoreCandidate(file, search, required) : 1
    scores[index] = score
    if (score > 0) ranked.push(index)
    if (index % 128 === 127) yield
  }
  const compare = (a: number, b: number) =>
    scores[b] - scores[a] ||
    (recency.get(files[a].id) ?? recentIds.length) -
      (recency.get(files[b].id) ?? recentIds.length) ||
    Number(Boolean(files[b].fileId)) - Number(Boolean(files[a].fileId)) ||
    files[a].relativePath.localeCompare(files[b].relativePath)
  let scratch = new Array<number>(ranked.length)
  for (let width = 1; width < ranked.length; width *= 2) {
    let operations = 0
    for (let start = 0; start < ranked.length; start += width * 2) {
      const middle = Math.min(start + width, ranked.length)
      const end = Math.min(start + width * 2, ranked.length)
      let left = start
      let right = middle
      for (let index = start; index < end; index++) {
        scratch[index] =
          left < middle && (right >= end || compare(ranked[left], ranked[right]) <= 0)
            ? ranked[left++]
            : ranked[right++]
        if (++operations % 512 === 0) yield
      }
    }
    ;[ranked, scratch] = [scratch, ranked]
  }
  return ranked
}

export function rankQuickOpenFiles(
  files: QuickOpenFile[],
  query: string,
  recentIds: readonly string[] = [],
): QuickOpenFile[] {
  const steps = rankQuickOpenSteps(createQuickOpenCandidates(files), query, recentIds)
  for (;;) {
    const result = steps.next()
    if (result.done) return result.value.map((index) => files[index])
  }
}

export async function runQuickOpenRanking(
  files: readonly QuickOpenCandidate[],
  query: string,
  recentIds: readonly string[],
  isCanceled: () => boolean,
): Promise<number[]> {
  const steps = rankQuickOpenSteps(files, query, recentIds)
  for (;;) {
    // Yield before the first slice, too: popup input and pending state can paint.
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    const deadline = performance.now() + 5
    do {
      if (isCanceled()) throw new DOMException('Search canceled.', 'AbortError')
      const result = steps.next()
      if (result.done) return result.value
    } while (performance.now() < deadline)
  }
}

export type QuickOpenWorkerRequest =
  | { type: 'files'; files: QuickOpenCandidate[] }
  | { type: 'rank'; requestId: number; query: string; recentIds: readonly string[] }
  | { type: 'cancel' }
export interface QuickOpenWorkerResult {
  requestId: number
  indices?: Uint32Array
  error?: string
}
