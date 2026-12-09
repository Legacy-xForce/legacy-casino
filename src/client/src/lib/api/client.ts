const TIMEOUT_MS = 8000

export class ApiError extends Error {
  /** `status` 0: the server was never reached. */
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export interface ApiClientOptions {
  base: string
  token: () => Promise<string | null>
  /** Called once when the server refuses a token that looked current. */
  renew: () => Promise<void>
  fetch?: typeof fetch
}

export type ApiRequest = <T>(path: string, method?: 'GET' | 'POST') => Promise<T>

export function createApiClient({ base, token, renew, fetch: send = (...args) => fetch(...args) }: ApiClientOptions): ApiRequest {
  async function once(path: string, method: string): Promise<Response> {
    const bearer = await token()
    if (!bearer) throw new ApiError(401, 'Your session ended. Sign in again to continue.')
    try {
      return await send(`${base}${path}`, {
        method,
        headers: { authorization: `Bearer ${bearer}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      throw new ApiError(0, 'The casino server isn’t answering.')
    }
  }

  return async <T>(path: string, method: 'GET' | 'POST' = 'GET') => {
    let response = await once(path, method)
    if (response.status === 401) {
      await renew().catch(() => {})
      response = await once(path, method)
    }
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok || body === null) {
      const message = (body as { message?: unknown } | null)?.message
      throw new ApiError(response.status, typeof message === 'string' ? message : 'The casino server isn’t answering.')
    }
    return body as T
  }
}
