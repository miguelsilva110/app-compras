export class OfflineError extends Error {
  constructor(message = 'Sem ligação.') {
    super(message)
    this.name = 'OfflineError'
  }
}

export class UnauthorizedError extends Error {
  constructor(message = 'Sessão terminada. Inicie sessão novamente.') {
    super(message)
    this.name = 'UnauthorizedError'
  }
}

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export const REQUEST_TIMEOUT_MS = 10_000

const FALLBACK_MESSAGE = 'Ocorreu um erro. Tente novamente.'

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json()
    if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string' && body.error) {
      return body.error
    }
  } catch {
    // corpo que não é JSON: usa a mensagem por omissão
  }
  return FALLBACK_MESSAGE
}

async function request<T>(method: string, path: string, body?: unknown, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
  const isWrite = method !== 'GET'
  const init: RequestInit = { method, credentials: 'same-origin' }
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(body)
  }

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  init.signal = controller.signal

  let response: Response
  try {
    response = await fetch(path, init)
  } catch {
    if (timedOut) {
      throw new OfflineError(isWrite ? 'Sem ligação. A gravação pode não ter sido feita.' : 'Sem ligação.')
    }
    throw new OfflineError(isWrite ? 'Sem ligação. Não foi possível gravar.' : 'Sem ligação.')
  } finally {
    clearTimeout(timer)
  }

  if (response.status === 401) throw new UnauthorizedError()
  if (!response.ok) throw new ApiError(response.status, await readErrorMessage(response))

  try {
    return (await response.json()) as T
  } catch {
    throw new ApiError(response.status, FALLBACK_MESSAGE)
  }
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  send: <T>(method: string, path: string, body?: unknown, timeoutMs?: number) => request<T>(method, path, body, timeoutMs),
}
