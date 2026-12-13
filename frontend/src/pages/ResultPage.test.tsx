import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import { createQueryClient } from '../api/queries'
import type { Attempt } from '../api/types'
import * as db from '../mocks/db'
import { errorResponse, resetMockState } from '../mocks/handlers'
import { setScenario } from '../mocks/scenario'
import { setupMockServer } from '../test/mockServer'
import { currentPath, renderApp } from '../test/renderApp'
import { scoreMessage } from '../lib/result'
import { NEW_QUIZ_BANNER, RESULT_NOT_FOUND_MESSAGE } from './ResultPage'

const server = setupMockServer()

// 목 시드: 노트 4(퀴즈 33, 시도 79, 4/5), 노트 1(퀴즈 31, 시도 77, 2/3), 노트 3(퀴즈 32, 시도 78, 3/3)
beforeEach(() => {
  resetMockState({ loggedIn: true })
  setScenario('default')
})

function noRetryClient() {
  const qc = createQueryClient()
  qc.setDefaultOptions({ queries: { retry: false } })
  return qc
}

/** 현재 퀴즈 id만 바꾼 GET /api/notes/:id/quiz(새 퀴즈가 생긴 상황) */
function useCurrentQuizId(quizId: number) {
  server.use(
    http.get('/api/notes/:id/quiz', ({ params }) => {
      const note = db.findNote(Number(params.id))!
      const view = db.quizView(note)
      return HttpResponse.json({ ...view, quiz: { ...view.quiz!, id: quizId } })
    }),
  )
}

/** 상단 바 ← 버튼도 이름이 "노트로"라 하단 바(마지막) 버튼을 고른다. */
function bottomBarButton(name: string) {
  const all = screen.getAllByRole('button', { name })
  return all[all.length - 1]
}

describe('결과 표시(DESIGN 3.6)', () => {
  it('점수와 한 줄, 문항별 맞음/틀림·내 답·정답·해설·노트 근거', async () => {
    const attempt = db.findAttempt(79)!
    renderApp('/notes/4/quiz/result/79')
    const score = await screen.findByRole('region', { name: '점수' })
    expect(score).toHaveTextContent('4 / 5')
    expect(score).toHaveTextContent('거의 다 맞았어요')

    const items = within(screen.getByRole('list', { name: '문항별 결과' })).getAllByRole('article')
    expect(items).toHaveLength(5)

    // 맞은 문항: "내 답 · 정답" 한 줄(성공 톤 + ✓)
    const right = items[0]
    expect(right).toHaveAccessibleName('1번 문항 맞음')
    expect(within(right).getByText('맞음')).toBeInTheDocument()
    const rightRow = within(right).getByText('내 답 · 정답').closest('div')!
    expect(rightRow).toHaveClass('bg-success-soft')
    expect(rightRow).toHaveTextContent('✓')
    expect(within(right).queryByText('내 답')).toBeNull()

    // 틀린 문항: 내 답(오류 톤 ✕) + 정답(성공 톤 ✓)
    const wrong = items[4]
    const r = attempt.results[4]
    expect(r.correct).toBe(false)
    expect(wrong).toHaveAccessibleName('5번 문항 틀림')
    expect(within(wrong).getByText('틀림')).toBeInTheDocument()
    const mine = within(wrong).getByText('내 답').closest('div')!
    expect(mine).toHaveClass('bg-danger-soft')
    expect(mine).toHaveTextContent('✕')
    expect(await within(mine).findByText(r.options[r.myAnswer])).toBeInTheDocument()
    const answer = within(wrong).getByText('정답').closest('div')!
    expect(answer).toHaveClass('bg-success-soft')
    expect(answer).toHaveTextContent('✓')
    expect(await within(answer).findByText(r.options[r.correctAnswer])).toBeInTheDocument()

    const explanation = within(wrong).getByRole('heading', { name: '해설' }).parentElement!
    expect(await within(explanation).findByText(r.explanation)).toBeInTheDocument()
    expect(within(wrong).getByRole('heading', { name: '노트 근거' })).toBeInTheDocument()
    // 목은 근거 문장을 정답 보기로도 쓰므로 인용 블록에서 찾는다.
    const quote = within(wrong).getByText(r.evidence, { selector: 'blockquote' })
    expect(quote).toHaveClass('border-l-4', 'text-text-muted')
  })

  it('점수 한 줄: 다 맞음·하나 틀림·그 아래', () => {
    expect(scoreMessage(5, 5)).toBe('잘했어요')
    expect(scoreMessage(3, 3)).toBe('잘했어요')
    expect(scoreMessage(4, 5)).toBe('거의 다 맞았어요')
    expect(scoreMessage(3, 5)).toBe('노트를 다시 읽어 볼까요?')
    expect(scoreMessage(1, 3)).toBe('노트를 다시 읽어 볼까요?')
  })

  it('제출 응답(라우터 state)이 있으면 GET /api/attempts 없이 바로 그린다', async () => {
    const attempt: Attempt = { ...db.findAttempt(78)!, id: 900 }
    let fetched = false
    server.use(
      http.get('/api/attempts/:id', () => {
        fetched = true
        return HttpResponse.json(attempt)
      }),
    )
    renderApp('/notes/3/quiz/result/900', { state: { attempt } })
    expect(await screen.findByRole('region', { name: '점수' })).toHaveTextContent('3 / 3잘했어요')
    expect(fetched).toBe(false)
  })

  it('state의 시도 id가 경로와 다르면 무시하고 GET /api/attempts/{id}로 불러온다', async () => {
    renderApp('/notes/4/quiz/result/79', { state: { attempt: { ...db.findAttempt(78)!, id: 78 } } })
    expect(await screen.findByRole('region', { name: '점수' })).toHaveTextContent('4 / 5')
  })
})

describe('다시 풀기 / 새 퀴즈(DESIGN 3.6)', () => {
  it('결과의 quizId가 현재 퀴즈와 같으면 배너 없이 "노트로" / "다시 풀기"', async () => {
    const { router } = renderApp('/notes/4/quiz/result/79')
    const again = await screen.findByRole('button', { name: '다시 풀기' })
    // 현재 퀴즈를 읽은 뒤에도 그대로
    await waitFor(() => expect(screen.queryByText(NEW_QUIZ_BANNER)).toBeNull())
    expect(screen.queryByRole('button', { name: '새 퀴즈 풀기' })).toBeNull()
    expect(bottomBarButton('노트로')).toBeInTheDocument()
    await userEvent.click(again)
    expect(currentPath(router)).toBe('/notes/4/quiz')
  })

  it('현재 퀴즈가 바뀌었으면 점수 아래 "새 퀴즈가 준비됐어요" 배너와 "새 퀴즈 풀기"(이전 퀴즈 다시 풀기 없음)', async () => {
    useCurrentQuizId(99)
    const { router } = renderApp('/notes/4/quiz/result/79')
    const banner = await screen.findByText(NEW_QUIZ_BANNER)
    expect(banner.closest('[role="status"]')).toHaveClass('bg-info-soft')
    const score = screen.getByRole('region', { name: '점수' })
    expect(score.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByRole('button', { name: '다시 풀기' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '새 퀴즈 풀기' }))
    expect(currentPath(router)).toBe('/notes/4/quiz')
  })

  it('"노트로"는 상세로 간다', async () => {
    const { router } = renderApp('/notes/4/quiz/result/79')
    await screen.findByRole('region', { name: '점수' })
    await userEvent.click(bottomBarButton('노트로'))
    expect(currentPath(router)).toBe('/notes/4')
  })
})

describe('경로·오류', () => {
  it('경로의 :id와 결과의 noteId가 다르면 맞는 경로로 바꿔 이동(replace)', async () => {
    const { router } = renderApp('/notes/1/quiz/result/79')
    await waitFor(() => expect(currentPath(router)).toBe('/notes/4/quiz/result/79'))
    expect(router.state.historyAction).toBe('REPLACE')
    expect(await screen.findByRole('region', { name: '점수' })).toHaveTextContent('4 / 5')
  })

  it('404면 "결과를 찾을 수 없어요" + "노트로"', async () => {
    const { router } = renderApp('/notes/4/quiz/result/12345', { queryClient: noRetryClient() })
    expect(await screen.findByRole('alert')).toHaveTextContent(RESULT_NOT_FOUND_MESSAGE)
    expect(screen.queryByText(/노트를 찾을 수 없어요/)).toBeNull()
    expect(screen.queryByRole('button', { name: '다시 풀기' })).toBeNull()
    await userEvent.click(within(screen.getByRole('main')).getByRole('button', { name: '노트로' }))
    expect(currentPath(router)).toBe('/notes/4')
  })

  it('숫자가 아닌 시도 id도 "결과를 찾을 수 없어요"', async () => {
    renderApp('/notes/4/quiz/result/abc')
    expect(await screen.findByRole('alert')).toHaveTextContent(RESULT_NOT_FOUND_MESSAGE)
  })

  it('그 밖 오류는 공통 문구 + "다시 시도"', async () => {
    server.use(http.get('/api/attempts/:id', () => errorResponse(500, 'INTERNAL', 'x')))
    renderApp('/notes/4/quiz/result/79', { queryClient: noRetryClient() })
    expect(await screen.findByRole('alert')).toHaveTextContent('문제가 생겼어요. 다시 시도해 주세요.')
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeInTheDocument()
  })
})

describe('375px 레이아웃', () => {
  it('본문은 결과 폭(640px) 컨테이너, 긴 근거·보기는 줄바꿈, 하단 바 여백', async () => {
    renderApp('/notes/4/quiz/result/79')
    const score = await screen.findByRole('region', { name: '점수' })
    const main = score.closest('main')!
    expect(main).toHaveClass('max-w-narrow', 'px-4', 'pb-bottom-gap', 'min-w-0')
    const quote = main.querySelector('blockquote')!
    expect(quote.className).toContain('[overflow-wrap:anywhere]')
  })
})
