import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '../../api/queries'
import type { AiUsage } from '../../api/types'
import * as db from '../../mocks/db'
import { errorResponse, resetMockState } from '../../mocks/handlers'
import { setScenario, type QuizScenario } from '../../mocks/scenario'
import { setupMockServer } from '../../test/mockServer'
import { currentPath, renderApp } from '../../test/renderApp'

const server = setupMockServer()
/** 시드 노트 4: 본문 800자 이상(5문항), 최근 시도 4/5 · 어제 */
const NOTE = 4
/** 퀴즈 카드 LIMITED·요청 시점 429(DAILY·PROVIDER) 문구(DESIGN v0.9) */
const FALLBACK = '문제가 생겼어요. 다시 시도해 주세요.'
const QUIZ_LIMIT = '오늘 퀴즈 만들기에 쓸 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요.'

beforeEach(() => {
  resetMockState({ loggedIn: true })
  setScenario('default')
})
afterEach(() => {
  server.events.removeAllListeners('request:start')
})

function useUsage(over: Partial<AiUsage>) {
  server.use(http.get('/api/ai/usage', () => HttpResponse.json({ ...db.usage(), ...over })))
}

function renderWith(scenario: QuizScenario) {
  setScenario(scenario)
  return renderApp(`/notes/${NOTE}`)
}

async function quizCard() {
  return screen.findByRole('region', { name: '퀴즈' })
}

/** POST /api/notes/{id}/quiz 요청 본문을 모은다 */
function capturePosts() {
  const bodies: unknown[] = []
  server.events.on('request:start', async ({ request }) => {
    if (request.method === 'POST' && new URL(request.url).pathname === `/api/notes/${NOTE}/quiz`) {
      bodies.push(await request.clone().json())
    }
  })
  return bodies
}

describe('퀴즈 카드 9가지 조합(DESIGN 3.4, MSW quiz-* 시나리오)', () => {
  it('① quiz 없음 + IDLE: "5문항 퀴즈" + 주 버튼 "퀴즈 풀기", 상태 줄 없음', async () => {
    renderWith('quiz-new')
    const card = await quizCard()
    expect(await within(card).findByText('5문항 퀴즈')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '퀴즈 풀기' })).toBeEnabled()
    expect(within(card).getAllByRole('button')).toHaveLength(1)
    expect(within(card).queryByText(/남음/)).toBeNull()
    expect(within(card).queryByText(/최근/)).toBeNull()
  })

  it('② quiz 없음 + GENERATING: 버튼 없음, "5문항을 만들고 있어요 (최대 30초)"', async () => {
    renderWith('quiz-generating')
    const card = await quizCard()
    expect(await within(card).findByText('5문항을 만들고 있어요 (최대 30초)')).toBeInTheDocument()
    expect(within(card).queryByRole('button')).toBeNull()
  })

  it('③ quiz 없음 + FAILED: failReason 문구 + "다시 시도"(횟수 줄 없음)', async () => {
    renderWith('quiz-failed')
    const card = await quizCard()
    expect(await within(card).findByText('AI가 노트에 맞는 결과를 만들지 못했어요.')).toBeInTheDocument()
    expect(within(card).queryByText('새 퀴즈를 만들지 못했어요')).toBeNull()
    expect(within(card).getByRole('button', { name: '다시 시도' })).toBeEnabled()
    await waitFor(() => expect(within(card).queryByText(/남음/)).toBeNull())
  })

  it('④ quiz 없음 + LIMITED(막힘): "오늘 퀴즈 만들기에 쓸 AI 사용량을 다 썼어요. 오후 5시에…", 버튼 없음', async () => {
    renderWith('quiz-limited')
    const card = await quizCard()
    expect(await within(card).findByText(QUIZ_LIMIT)).toBeInTheDocument()
    expect(within(card).queryByRole('button')).toBeNull()
  })

  it('④\' quiz 없음 + LIMITED(풀림): "이제 퀴즈를 만들 수 있어요" + "퀴즈 만들기"(횟수 줄 없음)', async () => {
    renderWith('quiz-limited-open')
    const card = await quizCard()
    expect(await within(card).findByText('이제 퀴즈를 만들 수 있어요')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '퀴즈 만들기' })).toBeEnabled()
    expect(within(card).queryByText(/남음/)).toBeNull()
  })

  it('⑤ quiz 있음(최신) + IDLE: 주 버튼 "퀴즈 풀기" + "최근 4/5 · 어제"(결과 링크), 상태 줄 없음', async () => {
    renderWith('quiz-ready')
    const card = await quizCard()
    expect(within(card).getByRole('heading', { name: '복습 퀴즈 · 5문항' })).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '퀴즈 풀기' })).toBeInTheDocument()
    expect(within(card).queryByText('오래됨')).toBeNull()
    const link = within(card).getByRole('link', { name: /최근 4\/5 · 어제/ })
    expect(link).toHaveAttribute('href', `/notes/${NOTE}/quiz/result/${db.toDetail(db.findNote(NOTE)!).lastAttempt!.id}`)
  })

  it('⑥ quiz 있음(오래됨) + IDLE: 배지 + 안내 + "퀴즈 다시 만들기"(남은 횟수) + "그대로 풀기"', async () => {
    renderWith('quiz-stale')
    const card = await quizCard()
    expect(within(card).getByText('오래됨')).toBeInTheDocument()
    expect(within(card).getByText('노트가 바뀌어 퀴즈가 예전 내용 기준이에요')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '퀴즈 다시 만들기' })).toBeEnabled()
    expect(await within(card).findByText('오늘 다시 만들기 3번 남음')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '그대로 풀기' })).toBeEnabled()
  })

  it('⑦ quiz 있음 + GENERATING: 보조 "지금 퀴즈 풀기"(오래됨 배지 유지) + "새 5문항 퀴즈를 만들고 있어요…"', async () => {
    renderWith('quiz-regenerating')
    const card = await quizCard()
    expect(await within(card).findByText('새 5문항 퀴즈를 만들고 있어요. 지금 퀴즈는 계속 풀 수 있어요.')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '지금 퀴즈 풀기' })).toBeEnabled()
    expect(within(card).getByText('오래됨')).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: '퀴즈 다시 만들기' })).toBeNull()
    expect(within(card).getAllByRole('button')).toHaveLength(1)
  })

  it('⑧ quiz 있음(오래됨) + FAILED: 풀기 영역은 IDLE과 같고 "새 퀴즈를 만들지 못했어요" + "다시 시도"(남은 횟수)', async () => {
    renderWith('quiz-regen-failed')
    const card = await quizCard()
    expect(await within(card).findByText('새 퀴즈를 만들지 못했어요')).toBeInTheDocument()
    expect(within(card).getByText('AI가 노트에 맞는 결과를 만들지 못했어요.')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '퀴즈 다시 만들기' })).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '다시 시도' })).toBeEnabled()
    expect(await within(card).findAllByText('오늘 다시 만들기 3번 남음')).toHaveLength(2)
  })

  it('⑨ quiz 있음 + LIMITED(막힘): "퀴즈 풀기" + "오늘 퀴즈 만들기에 쓸 AI 사용량을…", 상태 줄 버튼 없음', async () => {
    renderWith('quiz-regen-limited')
    const card = await quizCard()
    expect(await within(card).findByText(QUIZ_LIMIT)).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '퀴즈 풀기' })).toBeInTheDocument()
    expect(within(card).getAllByRole('button')).toHaveLength(1)
  })

  it('⑨\' quiz 있음 + LIMITED(풀림): "이제 새 퀴즈를 만들 수 있어요" + "다시 시도"(남은 횟수)', async () => {
    renderWith('quiz-regen-limited-open')
    const card = await quizCard()
    expect(await within(card).findByText('이제 새 퀴즈를 만들 수 있어요')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '다시 시도' })).toBeEnabled()
    expect(within(card).getByText('오늘 다시 만들기 3번 남음')).toBeInTheDocument()
  })

  it('quiz가 없어도 lastAttempt가 있으면 "최근 n/m" 결과 링크를 보인다(#49 LastAttemptLink)', async () => {
    const detail = db.toDetail(db.findNote(NOTE)!)
    server.use(
      http.get(`/api/notes/${NOTE}`, () =>
        HttpResponse.json({ ...detail, quiz: null, quizGeneration: { ...detail.quizGeneration, status: 'IDLE' } }),
      ),
    )
    renderApp(`/notes/${NOTE}`)
    const card = await quizCard()
    const link = await within(card).findByRole('link', { name: /최근 4\/5 · 어제/ })
    expect(link).toHaveAttribute('href', `/notes/${NOTE}/quiz/result/${detail.lastAttempt!.id}`)
    expect(within(card).getByRole('button', { name: '퀴즈 풀기' })).toBeInTheDocument()
  })

  it('LIMITED(resetAt이 지남): usage가 아직 막힘이라도 풀린 것으로 본다', async () => {
    useUsage({ quizBlocked: true, resetAt: '2020-01-01T08:00:00Z' })
    renderWith('quiz-limited')
    const card = await quizCard()
    expect(await within(card).findByText('이제 퀴즈를 만들 수 있어요')).toBeInTheDocument()
  })

  it('FAILED(AI_CONFIG_ERROR): "AI 설정에 문제가 있어요.", 다시 시도 없음', async () => {
    setScenario('quiz-failed')
    db.findNote(NOTE)!.quizGen.failReason = 'AI_CONFIG_ERROR'
    renderApp(`/notes/${NOTE}`)
    const card = await quizCard()
    expect(await within(card).findByText('AI 설정에 문제가 있어요.')).toBeInTheDocument()
    expect(within(card).queryByRole('button')).toBeNull()
  })
})

describe('퀴즈 카드 버튼', () => {
  it('처음 "퀴즈 풀기": {regenerate:false}로 생성 시작 → 생성 중 상태 줄, 버튼 사라짐', async () => {
    const user = userEvent.setup()
    const bodies = capturePosts()
    renderWith('quiz-new')
    const card = await quizCard()
    await user.click(await within(card).findByRole('button', { name: '퀴즈 풀기' }))
    expect(await within(card).findByText('5문항을 만들고 있어요 (최대 30초)')).toBeInTheDocument()
    expect(within(card).queryByRole('button')).toBeNull()
    expect(bodies).toEqual([{ regenerate: false }])
    expect(db.usage().regenUsed).toBe(2) // 횟수에 안 셈
  })

  it('quiz 없음 FAILED "다시 시도"와 LIMITED 풀림 "퀴즈 만들기"는 {regenerate:false}', async () => {
    const user = userEvent.setup()
    const bodies = capturePosts()
    const first = renderWith('quiz-failed')
    let card = await quizCard()
    await user.click(await within(card).findByRole('button', { name: '다시 시도' }))
    // 요청이 끝나 카드가 바뀔 때까지 기다린다(목 핸들러가 다음 단계의 DB를 건드리지 않게)
    expect(await within(card).findByText('5문항을 만들고 있어요 (최대 30초)')).toBeInTheDocument()
    expect(bodies).toEqual([{ regenerate: false }])
    first.unmount()

    resetMockState({ loggedIn: true })
    renderWith('quiz-limited-open')
    card = await quizCard()
    await user.click(await within(card).findByRole('button', { name: '퀴즈 만들기' }))
    expect(await within(card).findByText('5문항을 만들고 있어요 (최대 30초)')).toBeInTheDocument()
    expect(bodies).toEqual([{ regenerate: false }, { regenerate: false }])
    expect(db.usage().regenUsed).toBe(2)
  })

  it('"퀴즈 다시 만들기": {regenerate:true} → "지금 퀴즈 풀기" + 생성 중, 남은 횟수가 줄어든다', async () => {
    const user = userEvent.setup()
    const bodies = capturePosts()
    const { queryClient } = renderWith('quiz-stale')
    const card = await quizCard()
    await within(card).findByText('오늘 다시 만들기 3번 남음')
    await user.click(within(card).getByRole('button', { name: '퀴즈 다시 만들기' }))
    expect(await within(card).findByText('새 5문항 퀴즈를 만들고 있어요. 지금 퀴즈는 계속 풀 수 있어요.')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '지금 퀴즈 풀기' })).toBeInTheDocument()
    expect(bodies).toEqual([{ regenerate: true }])
    expect(db.usage().regenUsed).toBe(3)
    // 퀴즈 화면이 쓸 캐시도 응답으로 채워 둔다
    expect(queryClient.getQueryData(queryKeys.quiz(NOTE))).toMatchObject({ quizGeneration: { status: 'GENERATING' } })
  })

  it('quiz 있음 FAILED "다시 시도"는 {regenerate:true}', async () => {
    const user = userEvent.setup()
    const bodies = capturePosts()
    renderWith('quiz-regen-failed')
    const card = await quizCard()
    await user.click(await within(card).findByRole('button', { name: '다시 시도' }))
    expect(await within(card).findByText('새 5문항 퀴즈를 만들고 있어요. 지금 퀴즈는 계속 풀 수 있어요.')).toBeInTheDocument()
    expect(bodies).toEqual([{ regenerate: true }])
    expect(db.usage().regenUsed).toBe(3)
  })

  it('"퀴즈 풀기"·"그대로 풀기"·"지금 퀴즈 풀기"는 퀴즈 화면으로, 요청 없음', async () => {
    const user = userEvent.setup()
    const bodies = capturePosts()
    for (const [scenario, label] of [
      ['quiz-ready', '퀴즈 풀기'],
      ['quiz-stale', '그대로 풀기'],
      ['quiz-regenerating', '지금 퀴즈 풀기'],
    ] as const) {
      resetMockState({ loggedIn: true })
      const { router, unmount } = renderWith(scenario)
      await user.click(await within(await quizCard()).findByRole('button', { name: label }))
      await waitFor(() => expect(currentPath(router)).toBe(`/notes/${NOTE}/quiz`))
      unmount()
    }
    expect(bodies).toEqual([])
  })

  it.each(['quiz-new', 'quiz-failed', 'quiz-limited-open'] as const)(
    'quiz가 없으면(%s) 어떤 버튼도 퀴즈 화면으로 가지 않는다(만들기 요청만)',
    async (scenario) => {
      const user = userEvent.setup()
      const bodies = capturePosts()
      const { router } = renderWith(scenario)
      const card = await quizCard()
      const buttons = await within(card).findAllByRole('button')
      expect(buttons).toHaveLength(1)
      expect(within(card).queryByRole('button', { name: /다시 풀기|지금 퀴즈 풀기|그대로 풀기/ })).toBeNull()
      await user.click(buttons[0])
      expect(await within(card).findByText('5문항을 만들고 있어요 (최대 30초)')).toBeInTheDocument()
      expect(currentPath(router)).toBe(`/notes/${NOTE}`)
      expect(bodies).toEqual([{ regenerate: false }])
    },
  )

  it('남은 횟수 0: 세는 버튼만 비활성 + "오늘 다시 만들기를 다 썼어요", "그대로 풀기"는 그대로', async () => {
    useUsage({ regenUsed: 5, regenLimit: 5 })
    renderWith('quiz-stale')
    const card = await quizCard()
    expect(await within(card).findByText('오늘 다시 만들기를 다 썼어요')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '퀴즈 다시 만들기' })).toBeDisabled()
    expect(within(card).getByRole('button', { name: '그대로 풀기' })).toBeEnabled()
  })
})

describe('요청 시점 429·오류(DESIGN 4장)', () => {
  function reject(reason: 'DAILY' | 'REGEN' | 'PROVIDER') {
    server.use(
      http.post('/api/notes/:id/quiz', () =>
        errorResponse(429, 'AI_LIMIT_REACHED', 'x', { meta: { reason, resetAt: '2026-12-13T08:00:00Z' } }),
      ),
    )
  }

  it('429 DAILY: 카드 상태 그대로 + "오늘 퀴즈 만들기에 쓸 AI 사용량을 다 썼어요. 오후 5시에…" + usage 다시 읽기', async () => {
    const user = userEvent.setup()
    reject('DAILY')
    let usageGets = 0
    server.events.on('request:start', ({ request }) => {
      if (new URL(request.url).pathname === '/api/ai/usage') usageGets++
    })
    const { queryClient } = renderWith('quiz-new')
    const card = await quizCard()
    // 처음 usage 읽기가 끝난 뒤 누른다. 아직 진행 중이면(데이터 없음) React Query가 무효화 때 새 요청 대신
    // 진행 중인 요청을 그대로 써서 요청 수가 1에 머문다(부하가 높을 때만 실패하던 원인, #21 P8).
    await waitFor(() => expect(queryClient.getQueryData(queryKeys.aiUsage)).toBeDefined())
    await user.click(await within(card).findByRole('button', { name: '퀴즈 풀기' }))
    expect(await within(card).findByText(QUIZ_LIMIT)).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '퀴즈 풀기' })).toBeEnabled()
    expect(within(card).getByText('5문항 퀴즈')).toBeInTheDocument()
    await waitFor(() => expect(usageGets).toBeGreaterThanOrEqual(2))
  })

  it('429 PROVIDER(퀴즈만 막힘, 목 quiz-blocked): 같은 문구', async () => {
    const user = userEvent.setup()
    renderWith('quiz-stale')
    const card = await quizCard()
    await within(card).findByText('오늘 다시 만들기 3번 남음')
    setScenario('quiz-blocked')
    await user.click(within(card).getByRole('button', { name: '퀴즈 다시 만들기' }))
    expect(await within(card).findByText(QUIZ_LIMIT)).toBeInTheDocument()
    expect(within(card).getByText('오래됨')).toBeInTheDocument()
  })

  it('429 REGEN: "오늘 다시 만들기를 다 썼어요. {시각}에…" + 세는 버튼 비활성, 상세를 다시 읽어도 안내 줄은 남는다', async () => {
    const user = userEvent.setup()
    reject('REGEN')
    const { queryClient } = renderWith('quiz-regen-failed')
    const card = await quizCard()
    await within(card).findAllByText('오늘 다시 만들기 3번 남음')
    await user.click(within(card).getByRole('button', { name: '다시 시도' }))
    expect(await within(card).findByText('오늘 다시 만들기를 다 썼어요. 오후 5시에 다시 쓸 수 있어요.')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: '다시 시도' })).toBeDisabled()
    expect(within(card).getByRole('button', { name: '퀴즈 다시 만들기' })).toBeDisabled()
    expect(within(card).getByRole('button', { name: '그대로 풀기' })).toBeEnabled()

    // 429 안내 줄은 상세를 다시 읽어도(폴링) 남는다(DESIGN v0.9)
    await queryClient.refetchQueries({ queryKey: queryKeys.note(NOTE) })
    expect(within(card).getByText('오늘 다시 만들기를 다 썼어요. 오후 5시에 다시 쓸 수 있어요.')).toBeInTheDocument()
  })

  it('그 밖 오류(500): 오류 톤 "문제가 생겼어요. 다시 시도해 주세요." 카드 상태 그대로', async () => {
    const user = userEvent.setup()
    server.use(http.post('/api/notes/:id/quiz', () => errorResponse(500, 'INTERNAL', 'x')))
    renderWith('quiz-new')
    const card = await quizCard()
    await user.click(await within(card).findByRole('button', { name: '퀴즈 풀기' }))
    expect(await within(card).findByRole('alert')).toHaveTextContent('문제가 생겼어요. 다시 시도해 주세요.')
    expect(within(card).getByRole('button', { name: '퀴즈 풀기' })).toBeEnabled()
  })

  it('하루 AI 사용량 숫자(used/limit)는 렌더하지 않는다', async () => {
    useUsage({ used: 17, limit: 23, regenUsed: 1, regenLimit: 5 })
    renderWith('quiz-regen-failed')
    const card = await quizCard()
    await within(card).findAllByText('오늘 다시 만들기 4번 남음')
    expect(card.textContent).not.toMatch(/17|23/)
  })
})

describe('생성이 끝나면 카드가 바뀐다(상세 폴링)', () => {
  it('quiz 없음 GENERATING → 끝나면 "퀴즈 풀기"(quiz 있음 IDLE)', async () => {
    setScenario('quiz-generating')
    const note = db.findNote(NOTE)!
    const { queryClient } = renderApp(`/notes/${NOTE}`)
    const card = await quizCard()
    await within(card).findByText('5문항을 만들고 있어요 (최대 30초)')
    note.quizGen = { status: 'GENERATING', failReason: null, startedAt: 0 } // 다음 읽기에 끝나게
    await queryClient.refetchQueries({ queryKey: queryKeys.note(NOTE) })
    expect(await within(card).findByRole('button', { name: '퀴즈 풀기' })).toBeInTheDocument()
    expect(within(card).getByRole('heading', { name: '복습 퀴즈 · 5문항' })).toBeInTheDocument()
    expect(within(card).queryByText(/만들고 있어요/)).toBeNull()
  })
})

describe('요청 실패 안내 줄 유지(DESIGN v0.9: 429·그 밖 오류 모두)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  function rejectOnce(reason: 'DAILY' | 'PROVIDER') {
    server.use(
      http.post(
        '/api/notes/:id/quiz',
        () => errorResponse(429, 'AI_LIMIT_REACHED', 'x', { meta: { reason, resetAt: '2026-12-13T08:00:00Z' } }),
        { once: true },
      ),
    )
  }

  function failOnce() {
    server.use(http.post('/api/notes/:id/quiz', () => errorResponse(500, 'INTERNAL', 'x'), { once: true }))
  }

  it.each([
    ['429 DAILY', () => rejectOnce('DAILY'), QUIZ_LIMIT],
    ['429 PROVIDER', () => rejectOnce('PROVIDER'), QUIZ_LIMIT],
    ['그 밖 오류(500)', failOnce, FALLBACK],
  ] as const)('%s 줄은 3초 폴링 뒤에도 남는다', async (_label, arrange, text) => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    arrange()
    setScenario('quiz-regen-failed')
    // 요약이 만드는 중이라 상세가 3초마다 다시 읽힌다(notePollInterval)
    const stored = db.findNote(NOTE)!
    stored.summary = { ...stored.summary, status: 'PENDING', lines: null, failReason: null, startedAt: Number.MAX_SAFE_INTEGER }
    let noteGets = 0
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'GET' && new URL(request.url).pathname === `/api/notes/${NOTE}`) noteGets++
    })
    renderApp(`/notes/${NOTE}`)
    const card = await quizCard()
    await within(card).findAllByText('오늘 다시 만들기 3번 남음')
    await user.click(within(card).getByRole('button', { name: '다시 시도' }))
    expect(await within(card).findByText(text)).toBeInTheDocument()

    const before = noteGets
    await vi.advanceTimersByTimeAsync(3_500)
    await waitFor(() => expect(noteGets).toBeGreaterThan(before))
    await vi.advanceTimersByTimeAsync(3_500)
    await waitFor(() => expect(noteGets).toBeGreaterThan(before + 1))
    expect(within(card).getByText(text)).toBeInTheDocument()
  })

  it('그 밖 오류(500) 줄도 이 카드의 다른 AI 버튼을 누르면 사라진다', async () => {
    const user = userEvent.setup()
    server.use(http.post('/api/notes/:id/quiz', async () => {
      await delay('infinite')
      return HttpResponse.json({})
    }))
    failOnce()
    renderWith('quiz-regen-failed')
    const card = await quizCard()
    await within(card).findAllByText('오늘 다시 만들기 3번 남음')
    await user.click(within(card).getByRole('button', { name: '다시 시도' }))
    expect(await within(card).findByText(FALLBACK)).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: '퀴즈 다시 만들기' }))
    await waitFor(() => expect(within(card).queryByText(FALLBACK)).toBeNull())
  })

  it('이 카드의 다른 AI 버튼을 누르면 사라진다', async () => {
    const user = userEvent.setup()
    rejectOnce('DAILY')
    // 두 번째 요청은 끝나지 않게 해 "누르는 순간" 지워지는지 본다
    server.use(http.post('/api/notes/:id/quiz', async () => {
      await delay('infinite')
      return HttpResponse.json({})
    }))
    rejectOnce('DAILY')
    renderWith('quiz-regen-failed')
    const card = await quizCard()
    await within(card).findAllByText('오늘 다시 만들기 3번 남음')
    await user.click(within(card).getByRole('button', { name: '다시 시도' }))
    expect(await within(card).findByText(QUIZ_LIMIT)).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: '퀴즈 다시 만들기' }))
    await waitFor(() => expect(within(card).queryByText(QUIZ_LIMIT)).toBeNull())
  })

  it('화면을 떠났다 돌아오면 사라진다', async () => {
    const user = userEvent.setup()
    rejectOnce('DAILY')
    const { router } = renderWith('quiz-regen-failed')
    const card = await quizCard()
    await within(card).findAllByText('오늘 다시 만들기 3번 남음')
    await user.click(within(card).getByRole('button', { name: '다시 시도' }))
    expect(await within(card).findByText(QUIZ_LIMIT)).toBeInTheDocument()
    await router.navigate('/notes')
    await waitFor(() => expect(screen.queryByRole('region', { name: '퀴즈' })).toBeNull())
    await router.navigate(`/notes/${NOTE}`)
    const again = await quizCard()
    await within(again).findAllByText('오늘 다시 만들기 3번 남음')
    expect(within(again).queryByText(QUIZ_LIMIT)).toBeNull()
  })
})
