import type { ApiErrorBody, ApiErrorCode, ApiErrorMeta } from './types'
import { loginPathFor } from '../lib/safeNext'

/** 서버 오류 응답(API.md §1)을 담는 예외. 네트워크 실패는 status 0, code 'NETWORK'. */
export class ApiError extends Error {
  readonly status: number
  readonly code: ApiErrorCode | 'NETWORK'
  readonly fields: Record<string, string> | null
  readonly meta: ApiErrorMeta | null

  constructor(init: {
    status: number
    code: ApiErrorCode | 'NETWORK'
    message: string
    fields?: Record<string, string> | null
    meta?: ApiErrorMeta | null
  }) {
    super(init.message)
    this.name = 'ApiError'
    this.status = init.status
    this.code = init.code
    this.fields = init.fields ?? null
    this.meta = init.meta ?? null
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError
}

export const CSRF_COOKIE = 'XSRF-TOKEN'
export const CSRF_HEADER = 'X-XSRF-TOKEN'

/**
 * 쿠키에서 CSRF 토큰을 읽는다. 로그인 후 토큰이 바뀌므로 값을 저장해 두지 않고
 * 요청할 때마다 새로 읽는다(API.md §0).
 */
export function readCsrfToken(cookie: string = document.cookie): string | null {
  for (const part of cookie.split(';')) {
    const eq = part.indexOf('=')
    if (eq < 0) continue
    const name = part.slice(0, eq).trim()
    if (name !== CSRF_COOKIE) continue
    const raw = part.slice(eq + 1).trim()
    try {
      return decodeURIComponent(raw)
    } catch {
      return raw
    }
  }
  return null
}

type UnauthenticatedHandler = (loginPath: string) => void

/** 기본 동작은 전체 페이지 이동. main.tsx에서 React Router navigate로 바꿔 끼운다. */
let onUnauthenticated: UnauthenticatedHandler = (loginPath) => {
  window.location.assign(loginPath)
}

export function setUnauthenticatedHandler(handler: UnauthenticatedHandler): void {
  onUnauthenticated = handler
}

/**
 * 401 기본 처리(캐시 비우기 + 로그인 이동) 앞에서 먼저 묻는 가로채기.
 * 하나라도 true를 돌려주면 기본 처리를 하지 않는다(오류는 그대로 throw된다).
 * - 작성/수정 중 입력 보호: 바뀐 내용이 있는 동안 이동을 미루고 화면 안에 안내(useSessionExpiryGuard)
 * 로그아웃 진행 중이거나 이미 /login이면 가로채기도 기본 처리도 하지 않는다(handleUnauthenticated, #21 P8).
 */
export type UnauthenticatedInterceptor = (loginPath: string) => boolean

const unauthenticatedInterceptors = new Set<UnauthenticatedInterceptor>()

/** 가로채기를 등록하고, 해제 함수를 돌려준다(useEffect cleanup에 그대로 쓴다). */
export function addUnauthenticatedInterceptor(interceptor: UnauthenticatedInterceptor): () => void {
  unauthenticatedInterceptors.add(interceptor)
  return () => {
    unauthenticatedInterceptors.delete(interceptor)
  }
}

/** 기본 401 처리(main.tsx: 캐시 비우기 + 로그인 이동)를 직접 부른다. 가로챘던 화면이 사용자 확인 뒤에 쓴다. */
export function redirectToLogin(loginPath: string): void {
  onUnauthenticated(loginPath)
}

let loggingOut = false

/**
 * 로그아웃을 시작했다고 알린다. 다음 로그인 성공(endLogout)까지 늦게 도착한 401
 * (로그아웃 전에 보낸 요청의 응답)로 "세션 만료" 안내나 로그인 이동을 하지 않는다.
 */
export function beginLogout(): void {
  loggingOut = true
}

/** 로그인에 성공하면 부른다. 이후 401은 다시 세션 만료로 처리한다. */
export function endLogout(): void {
  loggingOut = false
}

/**
 * 401 처리 한 번(가로채기 → 없으면 기본 처리). 로그아웃 진행 중이거나 이미 /login이면 아무것도 하지 않는다. apiRequest가 부르고, 자동 이동을 끈 요청(로그인 확인 me)의
 * 401을 화면이 직접 넘길 때도 쓴다(RequireAuth: 이미 로그인 확인이 된 뒤의 401).
 */
export function handleUnauthenticated(loginPath: string): void {
  // 로그아웃 뒤 늦은 401·로그인 화면에서 부른 /api/auth/me 401은 정상 흐름이므로 안내도 이동도 하지 않는다.
  if (loggingOut || window.location.pathname === '/login') return
  for (const interceptor of [...unauthenticatedInterceptors]) {
    if (interceptor(loginPath)) return
  }
  onUnauthenticated(loginPath)
}

function currentPath(): string {
  const { pathname, search } = window.location
  return pathname + search
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

const FALLBACK_CODE_BY_STATUS: Record<number, ApiErrorCode> = {
  400: 'VALIDATION',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  415: 'UNSUPPORTED_MEDIA_TYPE',
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  body?: unknown
  signal?: AbortSignal
  /**
   * 401 UNAUTHENTICATED일 때 로그인 화면으로 보낼지(기본 true).
   * 로그인 확인용 GET /api/auth/me는 false — 처음 들어온 미로그인 사용자는 RequireAuth가
   * "세션 만료" 표시 없이 로그인으로 보낸다.
   */
  redirectOnUnauthenticated?: boolean
}

async function parseError(res: Response): Promise<ApiError> {
  let body: Partial<ApiErrorBody> | null = null
  try {
    body = (await res.json()) as Partial<ApiErrorBody>
  } catch (e) {
    // 본문을 읽다가 요청이 취소되면(cancelQueries 등) 상태 코드로 지어낸 오류(401 → UNAUTHENTICATED)가 아니라 취소로 끝낸다.
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    body = null
  }
  const err = body?.error
  if (err && typeof err.code === 'string') {
    return new ApiError({
      status: res.status,
      code: err.code,
      message: typeof err.message === 'string' ? err.message : '',
      fields: err.fields ?? null,
      meta: err.meta ?? null,
    })
  }
  // 프록시 오류 페이지 등 형식에 맞지 않는 본문
  return new ApiError({
    status: res.status,
    code: FALLBACK_CODE_BY_STATUS[res.status] ?? 'INTERNAL',
    message: res.statusText || 'Unexpected error',
  })
}

/**
 * `/api` 아래 경로를 부르는 fetch 래퍼.
 * - GET 외 요청마다 쿠키 XSRF-TOKEN을 새로 읽어 X-XSRF-TOKEN 헤더로 보낸다.
 * - credentials: 'same-origin' (세션 쿠키)
 * - 오류 응답은 ApiError로 throw. 401 UNAUTHENTICATED면 /login?next=<현재 경로>로 보낸다.
 * - 204 등 본문 없는 응답은 undefined를 돌려준다.
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET'
  const headers: Record<string, string> = { Accept: 'application/json' }
  const init: RequestInit = { method, headers, credentials: 'same-origin', signal: options.signal }

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(options.body)
  }
  if (!SAFE_METHODS.has(method)) {
    const token = readCsrfToken()
    if (token) headers[CSRF_HEADER] = token
  }

  let res: Response
  try {
    res = await fetch(`/api${path}`, init)
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new ApiError({ status: 0, code: 'NETWORK', message: 'Network error' })
  }

  if (!res.ok) {
    const error = await parseError(res)
    if (error.status === 401 && error.code === 'UNAUTHENTICATED' && options.redirectOnUnauthenticated !== false) {
      handleUnauthenticated(loginPathFor(currentPath()))
    }
    throw error
  }

  if (res.status === 204) return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => apiRequest<T>(path, { signal }),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'POST', body }),
  put: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PUT', body }),
  delete: <T = void>(path: string) => apiRequest<T>(path, { method: 'DELETE' }),
}
