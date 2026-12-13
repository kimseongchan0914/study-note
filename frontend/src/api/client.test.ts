import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  addUnauthenticatedInterceptor,
  apiRequest,
  api,
  handleUnauthenticated,
  beginLogout,
  beginSessionCheck,
  endLogout,
  logoutRequestSettled,
  readCsrfToken,
  redirectToLogin,
  setUnauthenticatedHandler,
} from './client'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function clearCookies() {
  for (const c of document.cookie.split(';')) {
    const name = c.split('=')[0].trim()
    if (name) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`
  }
}

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>
let redirect: ReturnType<typeof vi.fn<(loginPath: string) => void>>

/** 거절된 오류를 돌려준다. 성공하면 테스트 실패. */
async function rejection(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p
  } catch (e) {
    return e as ApiError
  }
  throw new Error('expected rejection')
}

beforeEach(() => {
  clearCookies()
  fetchMock = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fetchMock)
  redirect = vi.fn<(loginPath: string) => void>()
  setUnauthenticatedHandler(redirect)
  window.history.replaceState(null, '', '/')
})

afterEach(() => {
  endLogout()
  vi.unstubAllGlobals()
  clearCookies()
})

function lastInit(): RequestInit & { headers: Record<string, string> } {
  return fetchMock.mock.calls.at(-1)![1] as RequestInit & { headers: Record<string, string> }
}

describe('readCsrfToken', () => {
  it('쿠키 문자열에서 XSRF-TOKEN 값을 찾는다', () => {
    expect(readCsrfToken('a=1; XSRF-TOKEN=abc-123; b=2')).toBe('abc-123')
  })
  it('URL 인코딩된 값은 풀어서 돌려준다', () => {
    expect(readCsrfToken('XSRF-TOKEN=a%2Bb%3D')).toBe('a+b=')
  })
  it('이름이 비슷한 다른 쿠키와 헷갈리지 않는다', () => {
    expect(readCsrfToken('MY-XSRF-TOKEN=nope; XSRF-TOKEN-OLD=nope')).toBeNull()
  })
  it('없으면 null', () => {
    expect(readCsrfToken('')).toBeNull()
  })
  it('잘못된 인코딩이면 원래 값을 돌려준다', () => {
    expect(readCsrfToken('XSRF-TOKEN=%E0%A4%A')).toBe('%E0%A4%A')
  })
})

describe('CSRF 헤더', () => {
  it('POST에 쿠키의 XSRF-TOKEN을 X-XSRF-TOKEN 헤더로 붙이고 same-origin 쿠키를 보낸다', async () => {
    document.cookie = 'XSRF-TOKEN=tok-1; path=/'
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }))
    await api.post('/notes', { title: 't' })
    const [url, rawInit] = fetchMock.mock.calls[0]
    const init = rawInit as RequestInit & { headers: Record<string, string> }
    expect(url).toBe('/api/notes')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('same-origin')
    expect(init.headers['X-XSRF-TOKEN']).toBe('tok-1')
    expect(init.headers['Content-Type']).toBe('application/json')
    expect(init.body).toBe('{"title":"t"}')
  })

  it.each(['PUT', 'DELETE'] as const)('%s에도 붙인다', async (method) => {
    document.cookie = 'XSRF-TOKEN=tok-2; path=/'
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    await apiRequest('/notes/1', { method })
    expect(lastInit().headers['X-XSRF-TOKEN']).toBe('tok-2')
  })

  it('GET에는 붙이지 않는다', async () => {
    document.cookie = 'XSRF-TOKEN=tok-3; path=/'
    fetchMock.mockResolvedValue(jsonResponse({}))
    await api.get('/notes')
    expect(lastInit().headers['X-XSRF-TOKEN']).toBeUndefined()
    expect(lastInit().credentials).toBe('same-origin')
  })

  it('요청할 때마다 쿠키를 새로 읽는다(로그인 후 토큰이 바뀜)', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({})))
    document.cookie = 'XSRF-TOKEN=before-login; path=/'
    await api.post('/auth/login', {})
    document.cookie = 'XSRF-TOKEN=after-login; path=/'
    await api.post('/notes', {})
    expect((fetchMock.mock.calls[0][1]!.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('before-login')
    expect((fetchMock.mock.calls[1][1]!.headers as Record<string, string>)['X-XSRF-TOKEN']).toBe('after-login')
  })

  it('쿠키가 없으면 헤더를 빼고 보낸다(서버가 403 CSRF_INVALID)', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}))
    await api.post('/notes', {})
    expect(lastInit().headers['X-XSRF-TOKEN']).toBeUndefined()
  })
})

describe('응답 처리', () => {
  it('204는 undefined', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    await expect(api.delete('/notes/1')).resolves.toBeUndefined()
  })

  it('JSON 본문을 돌려준다', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ username: 'owner' }))
    await expect(api.get('/auth/me')).resolves.toEqual({ username: 'owner' })
  })

  it('오류 본문을 ApiError{status,code,message,fields,meta}로 throw한다', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        { error: { code: 'NOTE_TOO_LONG', message: '본문이 너무 깁니다.', fields: null, meta: { length: 20512, max: 20000 } } },
        400,
      ),
    )
    const err = await rejection(api.post('/notes', {}))
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 400, code: 'NOTE_TOO_LONG', message: '본문이 너무 깁니다.', fields: null })
    expect(err.meta).toEqual({ length: 20512, max: 20000 })
  })

  it('VALIDATION fields를 보존한다', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: { code: 'VALIDATION', message: 'x', fields: { title: '필수 항목' }, meta: null } }, 400),
    )
    const err = await rejection(api.post('/notes', {}))
    expect(err.fields).toEqual({ title: '필수 항목' })
  })

  it('형식에 맞지 않는 오류 본문은 상태 코드로 code를 정한다', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Bad Gateway</html>', { status: 502, statusText: 'Bad Gateway' }))
    const err = await rejection(api.get('/notes'))
    expect(err).toMatchObject({ status: 502, code: 'INTERNAL' })
    fetchMock.mockResolvedValue(new Response('', { status: 404 }))
    expect(await rejection(api.get('/notes/9'))).toMatchObject({ status: 404, code: 'NOT_FOUND' })
  })

  it('네트워크 실패는 status 0, code NETWORK', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const err = await rejection(api.get('/notes'))
    expect(err).toMatchObject({ status: 0, code: 'NETWORK' })
  })

  it('요청 취소(AbortError)는 그대로 다시 던진다', async () => {
    fetchMock.mockRejectedValue(new DOMException('aborted', 'AbortError'))
    const err = await rejection(api.get('/notes'))
    expect(err).not.toBeInstanceOf(ApiError)
    expect(err.name).toBe('AbortError')
  })
})

describe('401 리다이렉트', () => {
  const unauth = () =>
    jsonResponse({ error: { code: 'UNAUTHENTICATED', message: '로그인이 필요합니다.', fields: null, meta: null } }, 401)

  it('UNAUTHENTICATED면 /login?next=<현재 경로+쿼리>로 보내고 오류도 던진다', async () => {
    window.history.replaceState(null, '', '/notes/3?tab=quiz')
    fetchMock.mockResolvedValue(unauth())
    const err = await rejection(api.get('/notes/3'))
    expect(err).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' })
    expect(redirect).toHaveBeenCalledWith('/login?next=%2Fnotes%2F3%3Ftab%3Dquiz')
  })

  it('가로채기가 true면 기본 처리(이동)를 하지 않고 오류만 던진다, 해제하면 다시 이동', async () => {
    window.history.replaceState(null, '', '/notes/new')
    fetchMock.mockImplementation(async () => unauth())
    const seen: string[] = []
    const remove = addUnauthenticatedInterceptor((loginPath) => {
      seen.push(loginPath)
      return true
    })
    const pass = addUnauthenticatedInterceptor(() => false)
    expect(await rejection(api.get('/tags'))).toMatchObject({ code: 'UNAUTHENTICATED' })
    expect(seen).toEqual(['/login?next=%2Fnotes%2Fnew'])
    expect(redirect).not.toHaveBeenCalled()

    remove()
    await rejection(api.get('/tags'))
    expect(redirect).toHaveBeenCalledWith('/login?next=%2Fnotes%2Fnew')
    pass()
  })

  it('redirectToLogin은 설정한 기본 처리기를 부른다', () => {
    redirectToLogin('/login?next=%2Fnotes%2F1%2Fedit')
    expect(redirect).toHaveBeenCalledWith('/login?next=%2Fnotes%2F1%2Fedit')
  })

  it('현재 경로가 "/"면 next 없이 /login', async () => {
    fetchMock.mockResolvedValue(unauth())
    await rejection(api.get('/notes'))
    expect(redirect).toHaveBeenCalledWith('/login')
  })

  it('이미 /login이면 다시 보내지 않는다(앱 시작 시 /api/auth/me 401)', async () => {
    window.history.replaceState(null, '', '/login?next=%2Fnotes%2F1')
    fetchMock.mockResolvedValue(unauth())
    await rejection(api.get('/auth/me'))
    expect(redirect).not.toHaveBeenCalled()
  })

  it('401이어도 INVALID_CREDENTIALS(로그인 실패)는 이동하지 않는다', async () => {
    window.history.replaceState(null, '', '/notes/1')
    fetchMock.mockResolvedValue(
      jsonResponse({ error: { code: 'INVALID_CREDENTIALS', message: 'x', fields: null, meta: { remainingAttempts: 3 } } }, 401),
    )
    const err = await rejection(api.post('/auth/login', {}))
    expect(err.code).toBe('INVALID_CREDENTIALS')
    expect(redirect).not.toHaveBeenCalled()
  })

  it('본문 없는 401도 UNAUTHENTICATED로 보고 이동한다', async () => {
    window.history.replaceState(null, '', '/notes/1')
    fetchMock.mockResolvedValue(new Response('', { status: 401 }))
    await rejection(api.get('/notes/1'))
    expect(redirect).toHaveBeenCalledWith('/login?next=%2Fnotes%2F1')
  })

  it('로그아웃 뒤 늦게 도착한 401은 가로채기도 이동도 하지 않는다, 로그인하면(endLogout) 다시 이동', async () => {
    window.history.replaceState(null, '', '/notes/1')
    fetchMock.mockImplementation(async () => unauth())
    const interceptor = vi.fn(() => true)
    const remove = addUnauthenticatedInterceptor(interceptor)
    beginLogout()
    expect(await rejection(api.get('/notes/1'))).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' })
    expect(interceptor).not.toHaveBeenCalled()
    expect(redirect).not.toHaveBeenCalled()
    remove()

    endLogout()
    await rejection(api.get('/notes/1'))
    expect(redirect).toHaveBeenCalledWith('/login?next=%2Fnotes%2F1')
  })

  it('로그인 확인 200(beginSessionCheck)은 서버 로그아웃 요청이 끝난 뒤 시작된 것만 플래그를 푼다', async () => {
    window.history.replaceState(null, '', '/notes/1')
    fetchMock.mockImplementation(async () => unauth())
    beginLogout()
    const startedDuringLogout = beginSessionCheck() // 로그아웃 전 세션의 응답일 수 있다
    logoutRequestSettled()
    startedDuringLogout()
    await rejection(api.get('/notes/1'))
    expect(redirect).not.toHaveBeenCalled()

    const startedAfter = beginSessionCheck()
    beginLogout() // 그 사이 새 로그아웃이 시작되면 이전 확인은 무효
    logoutRequestSettled()
    startedAfter()
    await rejection(api.get('/notes/1'))
    expect(redirect).not.toHaveBeenCalled()

    beginSessionCheck()() // 로그아웃 요청이 끝난 뒤 시작된 확인이 200
    await rejection(api.get('/notes/1'))
    expect(redirect).toHaveBeenCalledWith('/login?next=%2Fnotes%2F1')
  })

  it('이미 /login이면 handleUnauthenticated를 직접 불러도(RequireAuth) 이동하지 않는다', () => {
    window.history.replaceState(null, '', '/login')
    handleUnauthenticated('/login?next=%2Fnotes%2F1')
    expect(redirect).not.toHaveBeenCalled()
  })

  it('401 본문을 읽다가 취소되면 UNAUTHENTICATED로 지어내지 않고 AbortError로 끝낸다', async () => {
    window.history.replaceState(null, '', '/notes/1')
    const res = new Response('{}', { status: 401 })
    vi.spyOn(res, 'json').mockRejectedValue(new DOMException('aborted', 'AbortError'))
    fetchMock.mockResolvedValue(res)
    const err = await rejection(api.get('/notes/1'))
    expect(err).toBeInstanceOf(DOMException)
    expect((err as unknown as DOMException).name).toBe('AbortError')
    expect(redirect).not.toHaveBeenCalled()
  })

  it('403 CSRF_INVALID는 이동하지 않는다', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: { code: 'CSRF_INVALID', message: 'x', fields: null, meta: null } }, 403))
    const err = await rejection(api.post('/notes', {}))
    expect(err.code).toBe('CSRF_INVALID')
    expect(redirect).not.toHaveBeenCalled()
  })
})

describe('v1.1 추가', () => {
  it('본문 형식이 없는 405·415는 METHOD_NOT_ALLOWED·UNSUPPORTED_MEDIA_TYPE', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 405 }))
    expect(await rejection(api.post('/notes', {}))).toMatchObject({ status: 405, code: 'METHOD_NOT_ALLOWED' })
    fetchMock.mockResolvedValue(new Response('', { status: 415 }))
    expect(await rejection(api.post('/notes', {}))).toMatchObject({ status: 415, code: 'UNSUPPORTED_MEDIA_TYPE' })
  })

  it('redirectOnUnauthenticated: false면 401이어도 이동하지 않는다(가드용 /auth/me)', async () => {
    window.history.replaceState(null, '', '/notes/1')
    fetchMock.mockResolvedValue(
      jsonResponse({ error: { code: 'UNAUTHENTICATED', message: 'x', fields: null, meta: null } }, 401),
    )
    const err = await rejection(apiRequest('/auth/me', { redirectOnUnauthenticated: false }))
    expect(err.code).toBe('UNAUTHENTICATED')
    expect(redirect).not.toHaveBeenCalled()
  })
})
