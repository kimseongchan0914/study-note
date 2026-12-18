import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '../api/queries'
import type { Attempt } from '../api/types'
import { ATTEMPT_INVALID_MESSAGE, QUIZ_NOT_READY_MESSAGE } from '../lib/errors'
import { answersKey } from '../lib/quizAnswers'
import * as db from '../mocks/db'
import { errorResponse, resetMockState } from '../mocks/handlers'
import { setScenario } from '../mocks/scenario'
import { setupMockServer } from '../test/mockServer'
import { currentPath, renderApp } from '../test/renderApp'

const server = setupMockServer()
/** 시드 노트 4: 5문항 퀴즈(id는 시드 순서상 고정이 아니므로 db에서 읽는다) */
const NOTE = 4

function quizIdOf(noteId: number): number {
  return db.toDetail(db.findNote(noteId)!).quiz!.id
}

beforeEach(() => {
  resetMockState({ loggedIn: true })
  setScenario('default')
  sessionStorage.clear()
})
afterEach(() => {
  server.events.removeAllListeners('request:start')
  vi.restoreAllMocks()
})

async function openQuiz(path = `/notes/${NOTE}/quiz`) {
  const user = userEvent.setup()
  const utils = renderApp(path)
  await screen.findByRole('radiogroup')
  return { user, ...utils }
}

function radios() {
  return within(screen.getByRole('radiogroup')).getAllByRole('radio')
}

const next = () => screen.getByRole('button', { name: '다음' })
const prev = () => screen.getByRole('button', { name: '이전' })

describe('한 문항씩 풀기(DESIGN 3.5)', () => {
  it('진행 "1 / 5"와 막대, 보기 4개(48px), 이전 비활성, 답을 고르기 전 다음 비활성', async () => {
    await openQuiz()
    expect(screen.getByRole('heading', { level: 1, name: '1 / 5' })).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: '진행' })).toHaveAttribute('aria-valuenow', '1')
    expect(radios()).toHaveLength(4)
    for (const r of radios()) expect(r).toHaveClass('min-h-tap')
    expect(prev()).toBeDisabled()
    expect(next()).toBeDisabled()
    expect(prev()).toHaveClass('h-tap')
    expect(next()).toHaveClass('h-tap')
  })

  it('질문은 인라인 마크다운: 제목(h2) 안에 블록(div·h1 등)이 없고, "# 제목"은 글자만 남는다', async () => {
    db.findQuiz(quizIdOf(NOTE))!.questions[0].question = '# 큰 제목\n\n`em.find()`가 하는 일은?'
    await openQuiz()
    const heading = await screen.findByRole('heading', { level: 2 })
    await waitFor(() => expect(heading.querySelector('code')).toHaveTextContent('em.find()'))
    expect(heading.querySelector('div, p, h1, h2, h3, ul, ol, pre')).toBeNull()
    expect(heading).toHaveTextContent('큰 제목 em.find()가 하는 일은?')
  })

  it('보기를 고르면 선택 표시 + 다음 활성, 다음·이전으로 이동해도 고른 답이 남는다', async () => {
    const { user } = await openQuiz()
    await user.click(radios()[2])
    expect(radios()[2]).toHaveAttribute('aria-checked', 'true')
    expect(next()).toBeEnabled()
    await user.click(next())
    expect(screen.getByRole('heading', { level: 1, name: '2 / 5' })).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2')
    expect(radios().every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true)
    await user.click(prev())
    expect(screen.getByRole('heading', { level: 1, name: '1 / 5' })).toBeInTheDocument()
    expect(radios()[2]).toHaveAttribute('aria-checked', 'true')
  })

  it('키보드: 1~4로 보기 선택, Enter로 다음, ←로 이전', async () => {
    const { user } = await openQuiz()
    await user.keyboard('3')
    expect(radios()[2]).toHaveAttribute('aria-checked', 'true')
    await user.keyboard('{Enter}')
    expect(screen.getByRole('heading', { level: 1, name: '2 / 5' })).toBeInTheDocument()
    await user.keyboard('{Enter}') // 답을 고르기 전에는 넘어가지 않는다
    expect(screen.getByRole('heading', { level: 1, name: '2 / 5' })).toBeInTheDocument()
    await user.keyboard('{ArrowLeft}')
    expect(screen.getByRole('heading', { level: 1, name: '1 / 5' })).toBeInTheDocument()
  })

  it('보기 radiogroup 안에서 화살표 위·아래로 이동하며 고른다', async () => {
    const { user } = await openQuiz()
    await user.click(radios()[0])
    await user.keyboard('{ArrowDown}')
    expect(radios()[1]).toHaveAttribute('aria-checked', 'true')
    expect(radios()[1]).toHaveFocus()
    await user.keyboard('{ArrowUp}{ArrowUp}')
    expect(radios()[3]).toHaveAttribute('aria-checked', 'true')
  })
})

describe('제출(POST /api/quizzes/{quizId}/attempts)', () => {
  async function answerAll(user: ReturnType<typeof userEvent.setup>, pick = 0) {
    for (let i = 0; i < 5; i++) {
      await user.click(radios()[pick])
      if (i < 4) await user.click(next())
    }
  }

  it('마지막 문항은 "제출". 성공하면 결과 화면으로 이동하고 응답을 router state로 넘긴다, sessionStorage 키도 지운다', async () => {
    const quizId = quizIdOf(NOTE)
    const bodies: unknown[] = []
    server.events.on('request:start', async ({ request }) => {
      if (request.method === 'POST') bodies.push(await request.clone().json())
    })
    const { user, router } = await openQuiz()
    await answerAll(user, 1)
    expect(sessionStorage.getItem(answersKey(quizId))).not.toBeNull()
    await user.click(screen.getByRole('button', { name: '제출' }))
    await waitFor(() => expect(currentPath(router)).toMatch(new RegExp(`^/notes/${NOTE}/quiz/result/\\d+$`)))
    const state = router.state.location.state as { attempt: Attempt }
    expect(state.attempt).toMatchObject({ quizId, noteId: NOTE, total: 5 })
    expect(currentPath(router)).toBe(`/notes/${NOTE}/quiz/result/${state.attempt.id}`)
    expect(bodies).toEqual([{ answers: [1, 1, 1, 1, 1] }])
    expect(sessionStorage.getItem(answersKey(quizId))).toBeNull()
  })

  it.each([
    [409, 'QUIZ_NOT_READY', QUIZ_NOT_READY_MESSAGE],
    [400, 'VALIDATION', ATTEMPT_INVALID_MESSAGE],
    [500, 'INTERNAL', '문제가 생겼어요. 다시 시도해 주세요.'],
  ] as const)('%s %s: 토스트 문구, 고른 답과 화면은 그대로', async (status, code, message) => {
    server.use(http.post('/api/quizzes/:quizId/attempts', () => errorResponse(status, code, 'x')))
    const { user, router } = await openQuiz()
    await answerAll(user, 2)
    await user.click(screen.getByRole('button', { name: '제출' }))
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(currentPath(router)).toBe(`/notes/${NOTE}/quiz`)
    expect(screen.getByRole('heading', { level: 1, name: '5 / 5' })).toBeInTheDocument()
    expect(radios()[2]).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('button', { name: '제출' })).toBeEnabled()
  })
})

describe('새로고침 대비(sessionStorage, 퀴즈 id별 키)', () => {
  it('고른 답과 보던 문항을 저장하고, 다시 열면 이어서 푼다', async () => {
    const quizId = quizIdOf(NOTE)
    const first = await openQuiz()
    await first.user.click(radios()[3])
    await first.user.click(next())
    expect(JSON.parse(sessionStorage.getItem(answersKey(quizId))!)).toEqual({ answers: [3, null, null, null, null], index: 1 })
    first.unmount()

    const { user } = await openQuiz()
    expect(screen.getByRole('heading', { level: 1, name: '2 / 5' })).toBeInTheDocument()
    await user.click(prev())
    expect(radios()[3]).toHaveAttribute('aria-checked', 'true')
  })

  it('저장 값이 깨졌거나 문항 수가 다르면 처음부터', async () => {
    sessionStorage.setItem(answersKey(quizIdOf(NOTE)), '{not json')
    await openQuiz()
    expect(screen.getByRole('heading', { level: 1, name: '1 / 5' })).toBeInTheDocument()
    expect(next()).toBeDisabled()
  })

  it('sessionStorage를 못 쓰면(접근 시 예외) 저장 없이 풀이는 그대로 된다', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const { user } = await openQuiz()
    await user.click(radios()[0])
    await user.click(next())
    expect(screen.getByRole('heading', { level: 1, name: '2 / 5' })).toBeInTheDocument()
  })
})

describe('풀 퀴즈가 없을 때', () => {
  it('생성 중이면 "{n}문항을 만들고 있어요", 끝나면 바로 문항을 보인다', async () => {
    setScenario('quiz-generating')
    const note = db.findNote(NOTE)!
    const { queryClient } = renderApp(`/notes/${NOTE}/quiz`)
    expect(await screen.findByText('5문항을 만들고 있어요')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '다음' })).toBeNull()
    note.quizGen = { status: 'GENERATING', failReason: null, startedAt: 0 } // 다음 읽기에 끝나게
    await queryClient.refetchQueries({ queryKey: queryKeys.quiz(NOTE) })
    expect(await screen.findByRole('radiogroup')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: '1 / 5' })).toBeInTheDocument()
  })

  it('quiz 없음 + 생성 중 아님: "아직 풀 수 있는 퀴즈가 없어요" + "퀴즈 만들기" → {regenerate:false} → 생성 중 화면', async () => {
    setScenario('quiz-new')
    const bodies: unknown[] = []
    server.events.on('request:start', async ({ request }) => {
      if (request.method === 'POST') bodies.push(await request.clone().json())
    })
    const user = userEvent.setup()
    renderApp(`/notes/${NOTE}/quiz`)
    expect(await screen.findByText('아직 풀 수 있는 퀴즈가 없어요')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '퀴즈 만들기' }))
    expect(await screen.findByText('5문항을 만들고 있어요')).toBeInTheDocument()
    expect(bodies).toEqual([{ regenerate: false }])
  })

  it('FAILED면 failReason 문구를 함께 보인다', async () => {
    setScenario('quiz-failed')
    renderApp(`/notes/${NOTE}/quiz`)
    expect(await screen.findByText('아직 풀 수 있는 퀴즈가 없어요')).toBeInTheDocument()
    expect(screen.getByText('AI가 노트에 맞는 결과를 만들지 못했어요.')).toBeInTheDocument()
  })

  it('FAILED + AI_CONFIG_ERROR면 다시 해도 같으므로 "퀴즈 만들기"를 숨긴다(상세 퀴즈 카드와 같게)', async () => {
    server.use(
      http.get(`/api/notes/${NOTE}/quiz`, () =>
        Response.json({
          noteId: NOTE,
          quiz: null,
          quizGeneration: { status: 'FAILED', failReason: 'AI_CONFIG_ERROR', expectedQuestionCount: 5 },
        }),
      ),
    )
    renderApp(`/notes/${NOTE}/quiz`)
    expect(await screen.findByText('아직 풀 수 있는 퀴즈가 없어요')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '퀴즈 만들기' })).toBeNull()
  })

  it('FAILED라도 다른 이유면 "퀴즈 만들기"는 그대로', async () => {
    setScenario('quiz-failed')
    renderApp(`/notes/${NOTE}/quiz`)
    expect(await screen.findByRole('button', { name: '퀴즈 만들기' })).toBeInTheDocument()
  })

  it('"퀴즈 만들기" 429 DAILY: 퀴즈 한도 문구(v0.9), 화면은 그대로', async () => {
    setScenario('quiz-limited')
    const user = userEvent.setup()
    renderApp(`/notes/${NOTE}/quiz`)
    await user.click(await screen.findByRole('button', { name: '퀴즈 만들기' }))
    expect(await screen.findByText(/^오늘 퀴즈 만들기에 쓸 AI 사용량을 다 썼어요\. 오후 5시에 다시 쓸 수 있어요\.$/)).toBeInTheDocument()
    expect(screen.getByText('아직 풀 수 있는 퀴즈가 없어요')).toBeInTheDocument()
  })

  it('없는 노트(404): "노트를 찾을 수 없어요"', async () => {
    renderApp('/notes/999/quiz')
    expect(await screen.findByText(/노트를 찾을 수 없어요/)).toBeInTheDocument()
  })
})

describe('풀이 중 새 퀴즈 준비(DESIGN 3.5)', () => {
  it('풀던 문항·quizId는 그대로, 진행 막대 아래 배너(aria-live polite, 닫기 가능), 제출은 시작 때 quizId로', async () => {
    setScenario('quiz-regenerating')
    const note = db.findNote(NOTE)!
    const oldQuizId = quizIdOf(NOTE)
    const posts: string[] = []
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'POST') posts.push(new URL(request.url).pathname)
    })
    const { user, queryClient } = await openQuiz()
    const firstQuestion = screen.getByRole('heading', { level: 2 }).textContent
    await user.click(radios()[0])

    note.quizGen = { status: 'GENERATING', failReason: null, startedAt: 0 }
    await queryClient.refetchQueries({ queryKey: queryKeys.quiz(NOTE) })
    const banner = await screen.findByText('새 퀴즈가 준비됐어요. 이 퀴즈를 제출한 뒤 결과 화면에서 풀 수 있어요.')
    expect(banner.closest('[aria-live="polite"]')).not.toBeNull()
    expect(quizIdOf(NOTE)).not.toBe(oldQuizId)
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(firstQuestion)
    expect(radios()[0]).toHaveAttribute('aria-checked', 'true')

    // TopBar에도 "닫기"가 있으므로 배너 안의 닫기를 누른다
    await user.click(within(banner.closest('[role="status"]') as HTMLElement).getByRole('button', { name: '닫기' }))
    expect(screen.queryByText(/새 퀴즈가 준비됐어요/)).toBeNull()

    for (let i = 0; i < 4; i++) {
      await user.click(next())
      await user.click(radios()[0])
    }
    await user.click(screen.getByRole('button', { name: '제출' }))
    await waitFor(() => expect(posts).toEqual([`/api/quizzes/${oldQuizId}/attempts`]))
  })

  it('생성 중이 아니면 폴링하지 않는다', async () => {
    let gets = 0
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'GET' && new URL(request.url).pathname === `/api/notes/${NOTE}/quiz`) gets++
    })
    await openQuiz()
    await new Promise((r) => setTimeout(r, 200))
    expect(gets).toBe(1)
  })
})

describe('나가기 경고·세션 만료(DESIGN 3.3·3.5)', () => {
  it('답을 고르기 전에는 닫기가 바로 상세로', async () => {
    const { user, router } = await openQuiz()
    await user.click(screen.getByRole('button', { name: '닫기' }))
    await waitFor(() => expect(currentPath(router)).toBe(`/notes/${NOTE}`))
  })

  it('답을 하나라도 고르면 닫기 → "푼 답이 저장되지 않아요. 나갈까요?" 계속 풀기 / 나가기', async () => {
    const { user, router } = await openQuiz()
    await user.click(radios()[1])
    await user.click(screen.getByRole('button', { name: '닫기' }))
    const dialog = await screen.findByRole('dialog', { name: '푼 답이 저장되지 않아요. 나갈까요?' })
    await user.click(within(dialog).getByRole('button', { name: '계속 풀기' }))
    expect(currentPath(router)).toBe(`/notes/${NOTE}/quiz`)
    expect(radios()[1]).toHaveAttribute('aria-checked', 'true')

    await user.click(screen.getByRole('button', { name: '닫기' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '나가기' }))
    await waitFor(() => expect(currentPath(router)).toBe(`/notes/${NOTE}`))
  })

  it('답이 있을 때 401: 로그인으로 바로 보내지 않고 경고 배너 + "다시 로그인"(나가기 경고를 거쳐 next=지금 화면)', async () => {
    server.use(http.post('/api/quizzes/:quizId/attempts', () => errorResponse(401, 'UNAUTHENTICATED', 'x')))
    const { user, router } = await openQuiz()
    for (let i = 0; i < 5; i++) {
      await user.click(radios()[0])
      if (i < 4) await user.click(next())
    }
    await user.click(screen.getByRole('button', { name: '제출' }))
    const banner = await screen.findByRole('alert')
    expect(banner).toHaveTextContent('로그인이 만료됐어요. 고른 답을 기억해 두고 다시 로그인해 주세요.')
    expect(currentPath(router)).toBe(`/notes/${NOTE}/quiz`)

    // 만료 뒤 제출을 다시 눌러도 나가기 경고를 먼저
    await user.click(screen.getByRole('button', { name: '제출' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '계속 풀기' }))

    await user.click(within(banner).getByRole('button', { name: '다시 로그인' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '나가기' }))
    await waitFor(() => expect(currentPath(router)).toBe('/login?next=%2Fnotes%2F4%2Fquiz'))
  })

  it('답이 없을 때 401: 배너 없이 기존 처리대로 바로 로그인으로 보낸다', async () => {
    const { router, queryClient } = await openQuiz()
    server.use(http.get('/api/notes/:id/quiz', () => errorResponse(401, 'UNAUTHENTICATED', 'x')))
    const visited: string[] = []
    const unsubscribe = router.subscribe((s) => visited.push(s.location.pathname + s.location.search))
    await queryClient.refetchQueries({ queryKey: queryKeys.quiz(NOTE) }).catch(() => {})
    await waitFor(() => expect(visited.some((p) => p.startsWith('/login'))).toBe(true))
    unsubscribe()
    expect(screen.queryByText(/로그인이 만료됐어요/)).toBeNull()
  })
})

describe('풀 퀴즈 없음 화면 "퀴즈 만들기" 요청 실패 안내 줄(DESIGN v0.9: 429·그 밖 오류 모두)', () => {
  const QUIZ_LIMIT = '오늘 퀴즈 만들기에 쓸 AI 사용량을 다 썼어요. 오후 5시에 다시 쓸 수 있어요.'
  const FALLBACK = '문제가 생겼어요. 다시 시도해 주세요.'

  function failOnce() {
    server.use(http.post('/api/notes/:id/quiz', () => errorResponse(500, 'INTERNAL', 'x'), { once: true }))
  }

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

  it.each([
    ['429 DAILY', () => rejectOnce('DAILY'), QUIZ_LIMIT],
    ['429 PROVIDER', () => rejectOnce('PROVIDER'), QUIZ_LIMIT],
    ['그 밖 오류(500)', failOnce, FALLBACK],
  ] as const)('%s: 안내 줄을 보이고, 3초 지나 다시 읽어도 남는다', async (_label, arrange, text) => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    arrange()
    setScenario('quiz-failed')
    const { queryClient } = renderApp(`/notes/${NOTE}/quiz`)
    await user.click(await screen.findByRole('button', { name: '퀴즈 만들기' }))
    expect(await screen.findByText(text)).toBeInTheDocument()

    // 이 화면의 폴링(quizPollInterval)과 같은 다시 읽기: 3초를 넘기고 퀴즈 화면 데이터를 새로 받아도 줄은 남는다.
    let quizGets = 0
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'GET' && new URL(request.url).pathname === `/api/notes/${NOTE}/quiz`) quizGets++
    })
    await vi.advanceTimersByTimeAsync(3_500)
    await queryClient.refetchQueries({ queryKey: queryKeys.quiz(NOTE) })
    expect(quizGets).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(text)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '퀴즈 만들기' })).toBeEnabled()
  })

  it.each([
    ['429 DAILY', () => rejectOnce('DAILY'), QUIZ_LIMIT],
    ['그 밖 오류(500)', failOnce, FALLBACK],
  ] as const)('%s 줄은 "퀴즈 만들기"를 다시 누르면 사라진다', async (_label, arrange, text) => {
    server.use(
      http.post('/api/notes/:id/quiz', async () => {
        await delay('infinite')
        return HttpResponse.json({})
      }),
    )
    arrange()
    setScenario('quiz-failed')
    const user = userEvent.setup()
    renderApp(`/notes/${NOTE}/quiz`)
    await user.click(await screen.findByRole('button', { name: '퀴즈 만들기' }))
    expect(await screen.findByText(text)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '퀴즈 만들기' }))
    await waitFor(() => expect(screen.queryByText(text)).toBeNull())
  })

  it('화면을 떠났다 돌아오면 사라진다', async () => {
    rejectOnce('DAILY')
    setScenario('quiz-failed')
    const user = userEvent.setup()
    const { router } = renderApp(`/notes/${NOTE}/quiz`)
    await user.click(await screen.findByRole('button', { name: '퀴즈 만들기' }))
    expect(await screen.findByText(QUIZ_LIMIT)).toBeInTheDocument()
    await router.navigate(`/notes/${NOTE}`)
    await screen.findByRole('region', { name: '퀴즈' })
    await router.navigate(`/notes/${NOTE}/quiz`)
    expect(await screen.findByRole('button', { name: '퀴즈 만들기' })).toBeInTheDocument()
    expect(screen.queryByText(QUIZ_LIMIT)).toBeNull()
  })
})
