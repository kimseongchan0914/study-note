import { delay, http, HttpResponse, type DefaultBodyType, type HttpResponseResolver, type PathParams } from 'msw'
import type { ApiErrorBody, ApiErrorCode, ApiErrorMeta, NoteInput } from '../api/types'
import * as db from './db'
import { getScenario } from './scenario'

/**
 * API.md v1.1을 흉내 내는 MSW 핸들러. 응답 모양은 API.md 예시와 같다.
 * 로그인 계정: owner / password (목 전용)
 */
export const MOCK_USERNAME = 'owner'
export const MOCK_PASSWORD = 'password'
const AUTH_STORAGE_KEY = 'study-note:mock-auth'
const LOGIN_MAX_FAILS = 5
const LOGIN_LOCK_MS = 15 * 60_000

let loggedIn = readAuth()
let loginFails = 0
let lockedUntil = 0

function readAuth(): boolean {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem(AUTH_STORAGE_KEY) !== 'out'
  } catch {
    return true
  }
}

function writeAuth(value: boolean): void {
  loggedIn = value
  try {
    if (typeof localStorage === 'undefined') return
    if (value) localStorage.removeItem(AUTH_STORAGE_KEY)
    else localStorage.setItem(AUTH_STORAGE_KEY, 'out')
  } catch {
    // 무시
  }
}

/** 테스트용: 메모리 상태를 처음으로 되돌린다. */
export function resetMockState(opts: { loggedIn?: boolean } = {}): void {
  db.resetDb()
  loginFails = 0
  lockedUntil = 0
  writeAuth(opts.loggedIn ?? true)
}

export function errorResponse(
  status: number,
  code: ApiErrorCode,
  message: string,
  extra: { fields?: Record<string, string>; meta?: ApiErrorMeta } = {},
) {
  const body: ApiErrorBody = {
    // 백엔드 ErrorResponse와 같게 meta는 없으면 빈 객체, fields는 없으면 null.
    error: { code, message, fields: extra.fields ?? null, meta: extra.meta ?? {} },
  }
  return HttpResponse.json(body, { status })
}

function newCsrfToken(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function csrfCookie(token: string): string {
  const cookie = `XSRF-TOKEN=${token}; Path=/; SameSite=Lax`
  // 서비스 워커가 만든 응답의 Set-Cookie는 브라우저가 저장하지 않는다. 핸들러는 페이지에서 돌므로
  // 실제 서버처럼 쿠키가 생기도록 document.cookie에도 직접 넣는다(client.ts가 여기서 토큰을 읽음).
  if (typeof document !== 'undefined') document.cookie = cookie
  return cookie
}

type Guard = { auth?: boolean }

/** 공통: 지연(slow 시나리오), 로그인 확인, GET 외 CSRF 확인. */
function route<P extends PathParams>(
  resolver: HttpResponseResolver<P, DefaultBodyType, DefaultBodyType>,
  guard: Guard = { auth: true },
): HttpResponseResolver<P, DefaultBodyType, DefaultBodyType> {
  return async (info) => {
    await delay(getScenario() === 'slow' ? 3_500 : undefined)
    const { request, cookies } = info
    if (request.method !== 'GET') {
      const cookie = cookies['XSRF-TOKEN']
      const header = request.headers.get('X-XSRF-TOKEN')
      if (!cookie || !header || cookie !== header) {
        return errorResponse(403, 'CSRF_INVALID', 'CSRF 토큰이 없거나 맞지 않습니다.')
      }
    }
    if (guard.auth !== false && !loggedIn) {
      return errorResponse(401, 'UNAUTHENTICATED', '로그인이 필요합니다.')
    }
    return resolver(info)
  }
}

function aiLimit(reject: db.AiReject) {
  return errorResponse(429, 'AI_LIMIT_REACHED', 'AI 사용 한도에 도달했습니다.', {
    meta: { reason: reject.reason, resetAt: reject.resetAt },
  })
}

function notFound() {
  return errorResponse(404, 'NOT_FOUND', '찾을 수 없습니다.')
}

/**
 * POST·PUT 노트 검증(API.md §3). 백엔드 NoteInput.from과 같은 순서·문구:
 * 제목 trim 후 1~200자, 본문 공백만이면 필수, 태그는 각각 trim 후 1~30자 → 대소문자 무시 중복 제거 → 10개 이하.
 * 필드 오류가 없을 때만 길이(UTF-16) 초과를 NOTE_TOO_LONG으로 본다.
 */
function validateNote(input: Partial<NoteInput>) {
  const fields: Record<string, string> = {}
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  const body = typeof input.body === 'string' ? input.body : ''
  const rawTags: unknown[] = Array.isArray(input.tags) ? input.tags : []
  if (!title) fields.title = '필수 항목'
  else if (title.length > 200) fields.title = '200자 이하'
  if (!body.trim()) fields.body = '필수 항목'
  const trimmed = rawTags.map((t) => (typeof t === 'string' ? t.trim() : ''))
  let tags: string[] = []
  if (trimmed.some((t) => !t || t.length > 30)) fields.tags = '각 태그는 1~30자'
  else {
    const seen = new Set<string>()
    tags = trimmed.filter((t) => !seen.has(t.toLowerCase()) && !!seen.add(t.toLowerCase()))
    if (tags.length > 10) fields.tags = '10개 이하'
  }
  if (Object.keys(fields).length) return errorResponse(400, 'VALIDATION', '입력 값을 확인하세요.', { fields })
  if (body.length > db.NOTE_BODY_MAX) {
    return errorResponse(400, 'NOTE_TOO_LONG', '본문이 너무 깁니다.', {
      meta: { length: body.length, max: db.NOTE_BODY_MAX },
    })
  }
  return { title, body, tags }
}

async function readJson<T>(request: Request): Promise<Partial<T>> {
  try {
    return ((await request.json()) ?? {}) as Partial<T>
  } catch {
    return {}
  }
}

type IdParams = { id: string }

export const handlers = [
  // §2 로그인
  http.get(
    '/api/auth/me',
    route(({ cookies }) => {
      const headers = cookies['XSRF-TOKEN'] ? undefined : { 'Set-Cookie': csrfCookie(newCsrfToken()) }
      if (!loggedIn) {
        const res = errorResponse(401, 'UNAUTHENTICATED', '로그인이 필요합니다.')
        if (headers) res.headers.set('Set-Cookie', headers['Set-Cookie'])
        return res
      }
      return HttpResponse.json({ username: MOCK_USERNAME }, { headers })
    }, { auth: false }),
  ),

  http.post(
    '/api/auth/login',
    route(async ({ request }) => {
      const body = await readJson<{ username: string; password: string }>(request)
      if (!body.username || !body.password) {
        return errorResponse(400, 'VALIDATION', '입력 값을 확인하세요.', {
          fields: { ...(body.username ? {} : { username: '필수 항목' }), ...(body.password ? {} : { password: '필수 항목' }) },
        })
      }
      // 시나리오: 연속 실패 5회 → 15분 차단(ARCHITECTURE 5장 IP별 규칙). 차단 중엔 맞는 비밀번호도 429.
      const now = Date.now()
      if (lockedUntil > now) {
        return errorResponse(429, 'TOO_MANY_ATTEMPTS', '잠시 후 다시 시도하세요.', {
          meta: { retryAfterSeconds: Math.ceil((lockedUntil - now) / 1000) },
        })
      }
      if (lockedUntil) {
        lockedUntil = 0
        loginFails = 0
      }
      if (body.username !== MOCK_USERNAME || body.password !== MOCK_PASSWORD) {
        loginFails++
        if (loginFails >= LOGIN_MAX_FAILS) lockedUntil = now + LOGIN_LOCK_MS
        return errorResponse(401, 'INVALID_CREDENTIALS', '아이디 또는 비밀번호가 맞지 않습니다.', {
          meta: { remainingAttempts: LOGIN_MAX_FAILS - loginFails },
        })
      }
      loginFails = 0
      writeAuth(true)
      // 로그인 후 CSRF 토큰이 바뀐다(API.md §0) — 프론트가 값을 캐시하면 다음 요청이 403이 된다.
      return HttpResponse.json({ username: MOCK_USERNAME }, { headers: { 'Set-Cookie': csrfCookie(newCsrfToken()) } })
    }, { auth: false }),
  ),

  http.post(
    '/api/auth/logout',
    route(() => {
      writeAuth(false)
      return new HttpResponse(null, { status: 204 })
    }),
  ),

  // §3 노트
  http.get(
    '/api/notes',
    route(({ request }) => {
      const url = new URL(request.url)
      const page = Number(url.searchParams.get('page') ?? '0')
      const size = Number(url.searchParams.get('size') ?? '20')
      if (!Number.isInteger(page) || page < 0 || !Number.isInteger(size) || size < 1 || size > 50) {
        return errorResponse(400, 'VALIDATION', '입력 값을 확인하세요.', {
          fields: { ...(size < 1 || size > 50 ? { size: '1~50' } : { page: '0 이상' }) },
        })
      }
      const all = db.listNotes(url.searchParams.get('tag'))
      const items = all.slice(page * size, page * size + size)
      return HttpResponse.json({ items, page, size, totalItems: all.length, hasNext: (page + 1) * size < all.length })
    }),
  ),

  http.post(
    '/api/notes',
    route(async ({ request }) => {
      const input = validateNote(await readJson<NoteInput>(request))
      if (input instanceof Response) return input
      const note = db.createNote(input)
      // 백엔드와 같게 새 노트는 false(요약을 "다시" 만드는 것이 아님). PUT에서 본문이 바뀌었을 때만 true.
      return HttpResponse.json(db.toDetail(note, false), { status: 201 })
    }),
  ),

  http.get(
    '/api/notes/:id',
    route<IdParams>(({ params }) => {
      const note = db.findNote(Number(params.id))
      return note ? HttpResponse.json(db.toDetail(note)) : notFound()
    }),
  ),

  http.put(
    '/api/notes/:id',
    route<IdParams>(async ({ params, request }) => {
      const note = db.findNote(Number(params.id))
      if (!note) return notFound()
      const input = validateNote(await readJson<NoteInput>(request))
      if (input instanceof Response) return input
      const regenerated = db.updateNote(note, input)
      return HttpResponse.json(db.toDetail(note, regenerated))
    }),
  ),

  http.delete(
    '/api/notes/:id',
    route<IdParams>(({ params }) =>
      db.deleteNote(Number(params.id)) ? new HttpResponse(null, { status: 204 }) : notFound(),
    ),
  ),

  // §4 태그
  http.get(
    '/api/tags',
    route(() => HttpResponse.json({ items: db.listTags() })),
  ),

  // §5 요약
  http.post(
    '/api/notes/:id/summary/regenerate',
    route<IdParams>(({ params }) => {
      const note = db.findNote(Number(params.id))
      if (!note) return notFound()
      const reject = db.regenerateSummary(note)
      if (reject) return aiLimit(reject)
      return HttpResponse.json({ status: 'PENDING' }, { status: 202 })
    }),
  ),

  // §6 퀴즈
  http.post(
    '/api/notes/:id/quiz',
    route<IdParams>(async ({ params, request }) => {
      const note = db.findNote(Number(params.id))
      if (!note) return notFound()
      const { regenerate } = await readJson<{ regenerate: boolean }>(request)
      const { started, reject } = db.requestQuiz(note, regenerate === true)
      if (reject) return aiLimit(reject)
      return HttpResponse.json(db.quizView(note), { status: started ? 202 : 200 })
    }),
  ),

  http.get(
    '/api/notes/:id/quiz',
    route<IdParams>(({ params }) => {
      const note = db.findNote(Number(params.id))
      return note ? HttpResponse.json(db.quizView(note)) : notFound()
    }),
  ),

  http.post(
    '/api/quizzes/:quizId/attempts',
    route<{ quizId: string }>(async ({ params, request }) => {
      const quiz = db.findQuiz(Number(params.quizId))
      if (!quiz) return notFound()
      const { answers } = await readJson<{ answers: number[] }>(request)
      if (
        !Array.isArray(answers) ||
        answers.length !== quiz.questions.length ||
        answers.some((a) => !Number.isInteger(a) || a < 0 || a > 3)
      ) {
        return errorResponse(400, 'VALIDATION', '입력 값을 확인하세요.', { fields: { answers: '문항 수만큼 0~3' } })
      }
      return HttpResponse.json(db.submitAttempt(quiz, answers), { status: 201 })
    }),
  ),

  http.get(
    '/api/attempts/:attemptId',
    route<{ attemptId: string }>(({ params }) => {
      const attempt = db.findAttempt(Number(params.attemptId))
      return attempt ? HttpResponse.json(attempt) : notFound()
    }),
  ),

  // §7 AI 사용량
  http.get(
    '/api/ai/usage',
    route(() => HttpResponse.json(db.usage())),
  ),
]
