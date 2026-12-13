import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiUsage, NoteDetail, NoteListResponse, QuizView, TagListResponse } from '../api/types'
import { GENERATION_MS } from './db'
import { handlers, resetMockState } from './handlers'
import { initScenario, parseScenario, QUIZ_SCENARIOS, SCENARIO_STORAGE_KEY, setScenario, type QuizScenario } from './scenario'

const server = setupServer(...handlers)
const TOKEN = 'test-token'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  resetMockState()
  setScenario('default')
})
afterEach(() => {
  server.resetHandlers()
  vi.useRealTimers()
})

const url = (p: string) => new URL(`/api${p}`, window.location.origin).toString()

function call(method: string, path: string, body?: unknown, opts: { csrf?: string | null; cookie?: string } = {}) {
  const headers: Record<string, string> = { Accept: 'application/json' }
  const csrf = opts.csrf === undefined ? TOKEN : opts.csrf
  headers.Cookie = opts.cookie ?? `XSRF-TOKEN=${TOKEN}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (method !== 'GET' && csrf) headers['X-XSRF-TOKEN'] = csrf
  return fetch(url(path), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
}

describe('인증·CSRF', () => {
  it('/auth/me: 로그인 상태면 200 username', async () => {
    const res = await call('GET', '/auth/me')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ username: 'owner' })
  })

  it('/auth/me: 쿠키가 없으면 401이어도 XSRF-TOKEN 쿠키를 준다', async () => {
    resetMockState({ loggedIn: false })
    const res = await call('GET', '/auth/me', undefined, { cookie: '' })
    expect(res.status).toBe(401)
    expect((await res.json()).error.code).toBe('UNAUTHENTICATED')
    expect(res.headers.get('Set-Cookie') ?? document.cookie).toMatch(/XSRF-TOKEN=/)
  })

  it('GET 외 요청에 X-XSRF-TOKEN이 없거나 다르면 403 CSRF_INVALID', async () => {
    const noHeader = await call('POST', '/notes', { title: 'a', body: 'b', tags: [] }, { csrf: null })
    expect(noHeader.status).toBe(403)
    expect((await noHeader.json()).error.code).toBe('CSRF_INVALID')
    const mismatch = await call('POST', '/notes', { title: 'a', body: 'b', tags: [] }, { csrf: 'other' })
    expect(mismatch.status).toBe(403)
  })

  it('로그아웃 뒤에는 401 UNAUTHENTICATED', async () => {
    expect((await call('POST', '/auth/logout')).status).toBe(204)
    const res = await call('GET', '/notes')
    expect(res.status).toBe(401)
    expect((await res.json()).error).toEqual({ code: 'UNAUTHENTICATED', message: expect.any(String), fields: null, meta: {} })
  })

  it('로그인 실패는 남은 횟수, 5번 넘으면 429 TOO_MANY_ATTEMPTS', async () => {
    resetMockState({ loggedIn: false })
    const first = await call('POST', '/auth/login', { username: 'owner', password: 'x' })
    expect(first.status).toBe(401)
    expect((await first.json()).error).toMatchObject({ code: 'INVALID_CREDENTIALS', meta: { remainingAttempts: 4 } })
    for (let i = 0; i < 4; i++) await call('POST', '/auth/login', { username: 'owner', password: 'x' })
    const blocked = await call('POST', '/auth/login', { username: 'owner', password: 'password' })
    expect(blocked.status).toBe(429)
    expect((await blocked.json()).error).toMatchObject({ code: 'TOO_MANY_ATTEMPTS', meta: { retryAfterSeconds: 900 } })
  })

  it('로그인 성공은 새 CSRF 토큰 쿠키를 준다', async () => {
    resetMockState({ loggedIn: false })
    const res = await call('POST', '/auth/login', { username: 'owner', password: 'password' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ username: 'owner' })
    expect((await call('GET', '/notes')).status).toBe(200)
  })
})

describe('노트·태그', () => {
  it('목록은 API.md 모양, 최신 수정순', async () => {
    const body: NoteListResponse = await (await call('GET', '/notes')).json()
    expect(body).toMatchObject({ page: 0, size: 20, totalItems: 4, hasNext: false })
    expect(Object.keys(body.items[0]).sort()).toEqual(
      ['id', 'lastScore', 'preview', 'summaryStatus', 'tags', 'title', 'updatedAt'].sort(),
    )
    const times = body.items.map((n) => n.updatedAt)
    expect([...times].sort().reverse()).toEqual(times)
    expect(body.items.every((n) => n.preview.length <= 120 && !n.preview.includes('#'))).toBe(true)
  })

  it('tag 필터는 대소문자 무시, 없는 태그는 빈 목록', async () => {
    const jpa: NoteListResponse = await (await call('GET', '/notes?tag=jpa')).json()
    expect(jpa.items.length).toBe(4)
    const none: NoteListResponse = await (await call('GET', '/notes?tag=Kotlin')).json()
    expect(none.items).toEqual([])
  })

  it('size 범위 밖이면 400 VALIDATION', async () => {
    expect((await call('GET', '/notes?size=51')).status).toBe(400)
    expect((await call('GET', '/notes?size=0')).status).toBe(400)
    expect((await call('GET', '/notes?size=50')).status).toBe(200)
  })

  it('페이지 나누기', async () => {
    const p0: NoteListResponse = await (await call('GET', '/notes?page=0&size=3')).json()
    const p1: NoteListResponse = await (await call('GET', '/notes?page=1&size=3')).json()
    expect(p0).toMatchObject({ hasNext: true, totalItems: 4 })
    expect(p1.items.length).toBe(1)
    expect(p1.hasNext).toBe(false)
  })

  it('태그 목록은 대소문자 무시로 합쳐 이름순', async () => {
    const body: TagListResponse = await (await call('GET', '/tags')).json()
    expect(body.items.map((t) => t.name)).toEqual(['JPA', 'PostgreSQL', 'Spring'])
    expect(body.items[0].noteCount).toBe(4)
  })

  it('작성: 201 NoteDetail, 요약 PENDING, 태그는 기존 표시 이름으로', async () => {
    const res = await call('POST', '/notes', { title: '  새 노트 ', body: '본문', tags: ['jpa', 'New', 'new'] })
    expect(res.status).toBe(201)
    const note: NoteDetail = await res.json()
    expect(note).toMatchObject({ title: '새 노트', tags: ['JPA', 'New'], quiz: null, lastAttempt: null })
    expect(note.summary.status).toBe('PENDING')
    expect(note.quizGeneration).toEqual({ status: 'IDLE', failReason: null, expectedQuestionCount: 3 })
  })

  it('검증 실패는 VALIDATION fields, 본문 20,000자 초과는 NOTE_TOO_LONG meta', async () => {
    const v = await call('POST', '/notes', { title: ' ', body: '', tags: [] })
    expect(v.status).toBe(400)
    expect((await v.json()).error).toMatchObject({ code: 'VALIDATION', fields: { title: '필수 항목', body: '필수 항목' } })

    const ok = await call('POST', '/notes', { title: 't', body: 'a'.repeat(20_000), tags: [] })
    expect(ok.status).toBe(201)
    const long = await call('POST', '/notes', { title: 't', body: 'a'.repeat(20_001), tags: [] })
    expect((await long.json()).error).toMatchObject({ code: 'NOTE_TOO_LONG', meta: { length: 20_001, max: 20_000 } })
  })

  it('백엔드 NoteInput과 같은 검증: 공백 본문·태그 길이·중복 제거 뒤 10개', async () => {
    const blank = await call('POST', '/notes', { title: 't', body: '  \n ', tags: [] })
    expect((await blank.json()).error).toMatchObject({ code: 'VALIDATION', message: '입력 값을 확인하세요.', fields: { body: '필수 항목' } })

    const longTag = await call('POST', '/notes', { title: 't', body: 'b', tags: ['a'.repeat(31)] })
    expect((await longTag.json()).error.fields).toEqual({ tags: '각 태그는 1~30자' })
    expect((await call('POST', '/notes', { title: 't', body: 'b', tags: ['a'.repeat(30)] })).status).toBe(201)

    const eleven = Array.from({ length: 11 }, (_, i) => `t${i}`)
    expect((await (await call('POST', '/notes', { title: 't', body: 'b', tags: eleven })).json()).error.fields).toEqual({
      tags: '10개 이하',
    })
    // 대소문자 무시 중복을 지운 뒤 10개면 통과
    expect((await call('POST', '/notes', { title: 't', body: 'b', tags: [...eleven.slice(0, 10), 'T0'] })).status).toBe(201)

    // 필드 오류가 있으면 길이 초과보다 VALIDATION이 먼저
    const both = await call('POST', '/notes', { title: '', body: 'a'.repeat(20_001), tags: [] })
    expect((await both.json()).error).toMatchObject({ code: 'VALIDATION', fields: { title: '필수 항목' } })
  })

  it('수정: 본문이 바뀌면 summaryRegenerated + PENDING + 퀴즈 stale, 제목만이면 그대로', async () => {
    const before: NoteDetail = await (await call('GET', '/notes/4')).json()
    expect(before.quiz?.stale).toBe(false)
    const titleOnly: NoteDetail = await (
      await call('PUT', '/notes/4', { title: '제목만', body: before.body, tags: before.tags })
    ).json()
    expect(titleOnly.summaryRegenerated).toBe(false)
    expect(titleOnly.summary.status).toBe('DONE')
    const changed: NoteDetail = await (
      await call('PUT', '/notes/4', { title: '제목만', body: before.body + '\n추가', tags: before.tags })
    ).json()
    expect(changed.summaryRegenerated).toBe(true)
    expect(changed.summary.status).toBe('PENDING')
    expect(changed.quiz?.stale).toBe(true)
  })

  it('삭제 204, 다시 조회하면 404 NOT_FOUND', async () => {
    expect((await call('DELETE', '/notes/1')).status).toBe(204)
    const res = await call('GET', '/notes/1')
    expect(res.status).toBe(404)
    expect((await res.json()).error.code).toBe('NOT_FOUND')
  })
})

describe('AI 생성 흉내', () => {
  it('요약 PENDING은 시간이 지나면 DONE', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const created: NoteDetail = await (await call('POST', '/notes', { title: 't', body: '첫 문장입니다. 둘째 문장입니다.', tags: [] })).json()
    vi.setSystemTime(Date.now() + GENERATION_MS)
    const after: NoteDetail = await (await call('GET', `/notes/${created.id}`)).json()
    expect(after.summary.status).toBe('DONE')
    expect(after.summary.lines?.length).toBeGreaterThanOrEqual(3)
  })

  it('퀴즈: 처음 요청은 202 GENERATING, 다시 눌러도 200(하나만), 끝나면 quiz와 문항(정답 없음)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const first = await call('POST', '/notes/2/quiz', { regenerate: false })
    expect(first.status).toBe(202)
    expect(((await first.json()) as QuizView).quizGeneration.status).toBe('GENERATING')
    expect((await call('POST', '/notes/2/quiz', { regenerate: false })).status).toBe(200)
    vi.setSystemTime(Date.now() + GENERATION_MS)
    const view: QuizView = await (await call('GET', '/notes/2/quiz')).json()
    expect(view.quizGeneration.status).toBe('IDLE')
    expect(view.quiz?.questions.length).toBe(3)
    expect(view.quiz?.questions[0]).not.toHaveProperty('correctAnswer')
    expect(view.quiz?.questions[0].options).toHaveLength(4)
  })

  it('퀴즈가 있으면 regenerate:false는 새로 만들지 않는다', async () => {
    const res = await call('POST', '/notes/4/quiz', { regenerate: false })
    expect(res.status).toBe(200)
    expect(((await res.json()) as QuizView).quizGeneration.status).toBe('IDLE')
  })

  it('제출: 201 결과(정답·해설·근거 포함), 길이가 다르면 400', async () => {
    const detail: NoteDetail = await (await call('GET', '/notes/4')).json()
    const quizId = detail.quiz!.id
    const bad = await call('POST', `/quizzes/${quizId}/attempts`, { answers: [0] })
    expect(bad.status).toBe(400)
    const res = await call('POST', `/quizzes/${quizId}/attempts`, { answers: [0, 1, 2, 3, 0] })
    expect(res.status).toBe(201)
    const attempt = await res.json()
    expect(attempt).toMatchObject({ quizId, noteId: 4, score: 5, total: 5 })
    expect(attempt.results[0]).toHaveProperty('evidence')
    const again = await (await call('GET', `/attempts/${attempt.id}`)).json()
    expect(again).toEqual(attempt)
  })

  it('사용량은 API.md §7 모양', async () => {
    const u: AiUsage = await (await call('GET', '/ai/usage')).json()
    expect(Object.keys(u).sort()).toEqual(
      ['blocked', 'blockedReason', 'limit', 'quizBlocked', 'regenLimit', 'regenUsed', 'resetAt', 'summaryBlocked', 'used'].sort(),
    )
    expect(u).toMatchObject({ used: 12, limit: 20, blocked: false, blockedReason: null })
    expect(u.resetAt).toMatch(/^\d{4}-\d{2}-\d{2}T08:00:00Z$/)
  })
})

describe('시나리오 스위치', () => {
  it('limited: 사용량 막힘 + 생성 요청 429 AI_LIMIT_REACHED(reason, resetAt)', async () => {
    setScenario('limited')
    const u: AiUsage = await (await call('GET', '/ai/usage')).json()
    expect(u).toMatchObject({ used: 20, blocked: true, summaryBlocked: true, quizBlocked: true, blockedReason: 'DAILY' })
    const res = await call('POST', '/notes/2/quiz', { regenerate: false })
    expect(res.status).toBe(429)
    expect((await res.json()).error).toMatchObject({ code: 'AI_LIMIT_REACHED', meta: { reason: 'DAILY', resetAt: u.resetAt } })
    expect((await call('POST', '/notes/4/summary/regenerate')).status).toBe(429)
  })

  it('limited: 진행 중이던 요약은 LIMITED + AI_LIMIT_REACHED로 끝난다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const created: NoteDetail = await (await call('POST', '/notes', { title: 't', body: 'b', tags: [] })).json()
    setScenario('limited')
    vi.setSystemTime(Date.now() + GENERATION_MS)
    const after: NoteDetail = await (await call('GET', `/notes/${created.id}`)).json()
    expect(after.summary).toMatchObject({ status: 'LIMITED', failReason: 'AI_LIMIT_REACHED', lines: null })
  })

  it('failed: 요약 FAILED(AI_TEMPORARY), 퀴즈 FAILED(AI_INVALID_OUTPUT)이고 이전 퀴즈는 남는다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    setScenario('failed')
    await call('POST', '/notes/4/summary/regenerate')
    await call('POST', '/notes/4/quiz', { regenerate: true })
    vi.setSystemTime(Date.now() + GENERATION_MS)
    const d: NoteDetail = await (await call('GET', '/notes/4')).json()
    expect(d.summary).toMatchObject({ status: 'FAILED', failReason: 'AI_TEMPORARY' })
    expect(d.quizGeneration).toMatchObject({ status: 'FAILED', failReason: 'AI_INVALID_OUTPUT' })
    expect(d.quiz).not.toBeNull()
  })

  it('재생성 5회를 넘으면 429 reason REGEN', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    for (let i = 0; i < 3; i++) {
      expect((await call('POST', '/notes/4/summary/regenerate')).status).toBe(202)
      vi.setSystemTime(Date.now() + GENERATION_MS)
      await call('GET', '/notes/4')
    }
    const res = await call('POST', '/notes/4/summary/regenerate')
    expect(res.status).toBe(429)
    expect((await res.json()).error.meta.reason).toBe('REGEN')
  })

  it('quiz-blocked: 퀴즈만 막힘(PROVIDER), 요약 재생성은 되고 퀴즈 생성은 429', async () => {
    setScenario('quiz-blocked')
    const u: AiUsage = await (await call('GET', '/ai/usage')).json()
    expect(u).toMatchObject({ blocked: false, summaryBlocked: false, quizBlocked: true, blockedReason: 'PROVIDER' })
    const quiz = await call('POST', '/notes/2/quiz', { regenerate: false })
    expect(quiz.status).toBe(429)
    expect((await quiz.json()).error.meta.reason).toBe('PROVIDER')
    expect((await call('POST', '/notes/4/summary/regenerate')).status).toBe(202)
  })

  it('summary-blocked: 요약만 막힘(PROVIDER), 퀴즈 생성은 된다', async () => {
    setScenario('summary-blocked')
    const u: AiUsage = await (await call('GET', '/ai/usage')).json()
    expect(u).toMatchObject({ blocked: false, summaryBlocked: true, quizBlocked: false, blockedReason: 'PROVIDER' })
    expect((await call('POST', '/notes/4/summary/regenerate')).status).toBe(429)
    expect((await call('POST', '/notes/2/quiz', { regenerate: false })).status).toBe(202)
  })

  it('stale: 현재 퀴즈가 모두 오래됨', async () => {
    setScenario('stale')
    const d: NoteDetail = await (await call('GET', '/notes/4')).json()
    expect(d.quiz?.stale).toBe(true)
  })

  it('parseScenario: 알 수 없는 값은 null, off/none/빈 값은 default', () => {
    expect(parseScenario('LIMITED')).toBe('limited')
    expect(parseScenario('off')).toBe('default')
    expect(parseScenario('')).toBe('default')
    expect(parseScenario('weird')).toBeNull()
    expect(parseScenario(null)).toBeNull()
  })

  it('initScenario: URL이 우선이고 localStorage에 남겨 다음 로드에서도 유지, default로 지운다', () => {
    localStorage.clear()
    expect(initScenario('?mock=slow')).toBe('slow')
    expect(localStorage.getItem(SCENARIO_STORAGE_KEY)).toBe('slow')
    expect(initScenario('')).toBe('slow')
    expect(initScenario('?mock=weird')).toBe('slow')
    expect(initScenario('?mock=default')).toBe('default')
    expect(localStorage.getItem(SCENARIO_STORAGE_KEY)).toBeNull()
  })
})

describe('퀴즈 카드 시나리오(quiz-*, DESIGN 3.4 9가지 조합)', () => {
  const cases: [QuizScenario, 'none' | 'fresh' | 'stale', string, boolean][] = [
    ['quiz-new', 'none', 'IDLE', false],
    ['quiz-generating', 'none', 'GENERATING', false],
    ['quiz-failed', 'none', 'FAILED', false],
    ['quiz-limited', 'none', 'LIMITED', true],
    ['quiz-limited-open', 'none', 'LIMITED', false],
    ['quiz-ready', 'fresh', 'IDLE', false],
    ['quiz-stale', 'stale', 'IDLE', false],
    ['quiz-regenerating', 'stale', 'GENERATING', false],
    ['quiz-regen-failed', 'stale', 'FAILED', false],
    ['quiz-regen-limited', 'fresh', 'LIMITED', true],
    ['quiz-regen-limited-open', 'fresh', 'LIMITED', false],
  ]

  it('시나리오 목록이 표와 같고 ?mock=으로 켤 수 있다', () => {
    expect(Object.keys(QUIZ_SCENARIOS).sort()).toEqual(cases.map((c) => c[0]).sort())
    expect(parseScenario('quiz-regen-failed')).toBe('quiz-regen-failed')
  })

  it.each(cases)('%s: 모든 노트의 quiz=%s, quizGeneration=%s, quizBlocked=%s', async (scenario, quiz, gen, blocked) => {
    setScenario(scenario)
    for (const id of [1, 2, 3, 4]) {
      const note: NoteDetail = await (await call('GET', `/notes/${id}`)).json()
      expect(note.quizGeneration.status).toBe(gen)
      expect(note.quizGeneration.failReason).toBe(gen === 'FAILED' ? 'AI_INVALID_OUTPUT' : gen === 'LIMITED' ? 'AI_LIMIT_REACHED' : null)
      if (quiz === 'none') {
        expect(note.quiz).toBeNull()
        expect(note.lastAttempt).toBeNull()
      } else {
        expect(note.quiz?.stale).toBe(quiz === 'stale')
      }
      const view: QuizView = await (await call('GET', `/notes/${id}/quiz`)).json()
      expect(view.quizGeneration.status).toBe(gen)
      expect(view.quiz === null).toBe(quiz === 'none')
    }
    const usage: AiUsage = await (await call('GET', '/ai/usage')).json()
    expect(usage.quizBlocked).toBe(blocked)
    expect(usage.summaryBlocked).toBe(false)
  })

  it('GENERATING 시나리오는 시간이 지나도 끝나지 않는다(화면 고정)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    setScenario('quiz-generating')
    await call('GET', '/notes/4')
    vi.setSystemTime(Date.now() + GENERATION_MS * 10)
    const note: NoteDetail = await (await call('GET', '/notes/4')).json()
    expect(note.quizGeneration.status).toBe('GENERATING')
  })

  it('버튼을 누른 뒤 흐름은 평소처럼: quiz-stale에서 다시 만들면 끝난 뒤 새 퀴즈(stale=false)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    setScenario('quiz-stale')
    const before: NoteDetail = await (await call('GET', '/notes/4')).json()
    expect((await call('POST', '/notes/4/quiz', { regenerate: true })).status).toBe(202)
    vi.setSystemTime(Date.now() + GENERATION_MS)
    const after: NoteDetail = await (await call('GET', '/notes/4')).json()
    expect(after.quizGeneration.status).toBe('IDLE')
    expect(after.quiz?.id).not.toBe(before.quiz?.id)
    expect(after.quiz?.stale).toBe(false)
  })
})

describe('로그인 시나리오(차단 시간)', () => {
  it('차단 중 retryAfterSeconds는 줄어들고, 15분 뒤 풀리면 다시 로그인된다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    resetMockState({ loggedIn: false })
    for (let i = 0; i < 5; i++) await call('POST', '/auth/login', { username: 'owner', password: 'x' })
    vi.setSystemTime(Date.now() + 5 * 60_000)
    const blocked = await call('POST', '/auth/login', { username: 'owner', password: 'password' })
    expect(blocked.status).toBe(429)
    expect((await blocked.json()).error.meta.retryAfterSeconds).toBe(600)
    vi.setSystemTime(Date.now() + 10 * 60_000 + 1)
    const ok = await call('POST', '/auth/login', { username: 'owner', password: 'password' })
    expect(ok.status).toBe(200)
  })
})
