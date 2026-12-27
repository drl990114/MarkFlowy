import { fetch as tauriFetch } from '@tauri-apps/plugin-http'

export type DiscoveryFailure =
  | 'address'
  | 'auth'
  | 'rateLimit'
  | 'unsupported'
  | 'tooLarge'
  | 'timeout'
  | 'unavailable'

export class DiscoveryError extends Error {
  constructor(
    readonly code: DiscoveryFailure,
    message: string = code,
  ) {
    super(message)
  }
}

export const discoveryFetch: typeof fetch = (input, init) =>
  tauriFetch(input, { ...init, maxRedirections: 0, redirect: 'error' })

export function validateDiscoveryBase(base: string, allowLocalNetwork = false) {
  let url: URL
  try {
    url = new URL(base)
  } catch {
    throw new DiscoveryError('address')
  }
  const loopback = /^(localhost|127(?:\.\d+){3}|\[::1\])$/.test(url.hostname)
  if (
    !(url.protocol === 'https:' || (url.protocol === 'http:' && (loopback || allowLocalNetwork))) ||
    url.username ||
    url.password ||
    /[?#]/.test(base)
  ) {
    throw new DiscoveryError('address')
  }
  return url
}

export function discoveryAbort(signal: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController()
  const forwardAbort = () => controller.abort(signal?.reason)
  if (signal?.aborted) forwardAbort()
  else signal?.addEventListener('abort', forwardAbort, { once: true })
  const timeout = setTimeout(() => controller.abort(new DiscoveryError('timeout')), timeoutMs)
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', forwardAbort)
    },
  }
}

// Enforce the limit on streamed bytes too. Gateways need not send Content-Length.
export async function readDiscoveryJson<T>(
  response: Response,
  budget: { bytes: number },
  endpoint?: string,
): Promise<T> {
  try {
    if (!response.ok && response.status !== 400) {
      const code =
        response.status === 401 || response.status === 403
          ? 'auth'
          : response.status === 429
            ? 'rateLimit'
            : [404, 405].includes(response.status)
              ? 'unsupported'
              : 'unavailable'
      throw new DiscoveryError(
        code,
        endpoint && `Ollama ${endpoint} failed with HTTP ${response.status}`,
      )
    }
    if (!response.body) throw new DiscoveryError('unsupported')
    if (Number(response.headers.get('content-length')) > budget.bytes)
      throw new DiscoveryError('tooLarge')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let json = ''
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        budget.bytes -= value.byteLength
        if (budget.bytes < 0) throw new DiscoveryError('tooLarge')
        json += decoder.decode(value, { stream: true })
      }
    } finally {
      reader.releaseLock()
    }
    const payload: unknown = JSON.parse(json + decoder.decode())
    // Gemini can report invalid credentials as a structured 400 response.
    if (response.status === 400) {
      const details = (payload as { error?: { details?: unknown } } | null)?.error?.details
      const invalidKey =
        Array.isArray(details) && details.some((item) => item?.reason === 'API_KEY_INVALID')
      throw new DiscoveryError(invalidKey ? 'auth' : 'unsupported')
    }
    return payload as T
  } catch (error) {
    if (error instanceof DiscoveryError) throw error
    throw new DiscoveryError('unsupported')
  } finally {
    await response.body?.cancel().catch(() => undefined)
  }
}

export function sensitiveHeaderValues(headers: Record<string, string>) {
  return Object.values(headers).flatMap((value) => {
    const token = value.match(/^(?:Bearer|Basic)\s+(.+)$/i)?.[1]
    if (token) return [token]
    return value.length >= 8 ? [value] : []
  })
}

export function validModelId(id: string, secrets: string[]) {
  return (
    id.length > 0 &&
    id.length <= 256 &&
    !/[,\p{Cc}]/u.test(id) &&
    !secrets.some((secret) => secret && id.includes(secret))
  )
}
