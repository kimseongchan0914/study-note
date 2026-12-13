import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { isApiError } from '../api/client'
import { queries, queryKeys } from '../api/queries'
import type { Attempt } from '../api/types'
import { BottomBar } from '../components/layout/BottomBar'
import { Page } from '../components/layout/Page'
import { IconButton, TopBar } from '../components/layout/TopBar'
import { ResultItem } from '../components/quiz/ResultItem'
import { Banner, Button, Skeleton } from '../components/ui'
import { describeError } from '../lib/errors'
import { parseNoteId } from '../lib/noteId'
import { resultPath, scoreMessage } from '../lib/result'

export const RESULT_NOT_FOUND_MESSAGE = '결과를 찾을 수 없어요'
export const NEW_QUIZ_BANNER = '새 퀴즈가 준비됐어요'

/** 퀴즈 화면이 navigate(resultPath(...), { state: { attempt } })로 넘기는 값(lib/result.ts) */
export interface ResultLocationState {
  attempt?: Attempt
}

function attemptFromState(state: unknown, attemptId: number | null): Attempt | undefined {
  const a = (state as ResultLocationState | null)?.attempt
  return a && typeof a === 'object' && a.id === attemptId ? a : undefined
}

/**
 * 결과(DESIGN 3.6). 제출 응답(라우터 state)이 있으면 바로 그리고, 없으면(새로고침·상세 "최근 점수") GET /api/attempts/{id}.
 * 결과의 quizId가 GET /api/notes/{noteId}/quiz의 현재 quiz.id와 다르면 "새 퀴즈" 배너 + "새 퀴즈 풀기".
 */
export function ResultPage() {
  const params = useParams()
  const noteId = parseNoteId(params.id)
  const attemptId = parseNoteId(params.attemptId)
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const fromSubmit = attemptFromState(location.state, attemptId)

  const attempt = useQuery({
    ...queries.attempt(attemptId ?? 0),
    enabled: attemptId !== null,
    initialData: fromSubmit,
    // 제출 응답을 받은 직후엔 다시 읽지 않는다(결과는 바뀌지 않는다).
    staleTime: Infinity,
  })
  const data = attempt.data
  const quiz = useQuery({ ...queries.quiz(data?.noteId ?? 0), enabled: data !== undefined })

  // 제출 직후 왔으면 상세 lastAttempt·목록 lastScore가 새 결과를 보이게 한다.
  useEffect(() => {
    if (!fromSubmit) return
    void queryClient.invalidateQueries({ queryKey: queryKeys.note(fromSubmit.noteId) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.notesAll })
    // 처음 한 번만(state가 바뀌어도 같은 시도)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromSubmit?.id])

  // 경로의 :id와 결과의 noteId가 다르면 맞는 경로로 바꿔 이동(history replace).
  useEffect(() => {
    if (data && data.noteId !== noteId) {
      navigate(resultPath(data.noteId, data.id), { replace: true, state: location.state })
    }
  }, [data, noteId, navigate, location.state])

  const backNoteId = data?.noteId ?? noteId
  const toNote = () => navigate(backNoteId ? `/notes/${backNoteId}` : '/')
  const toQuiz = () => navigate(`/notes/${backNoteId}/quiz`)

  const currentQuizId = quiz.data?.quiz?.id
  const hasNewQuiz = data !== undefined && currentQuizId !== undefined && currentQuizId !== data.quizId
  const notFound = attemptId === null || (attempt.isError && isApiError(attempt.error) && attempt.error.code === 'NOT_FOUND')

  return (
    <>
      <TopBar
        left={
          <IconButton label="노트로" onClick={toNote}>
            ←
          </IconButton>
        }
        title={<h1>결과</h1>}
        centerTitle
        right={<span className="block w-touch" aria-hidden="true" />}
      />
      {notFound ? (
        <Page width="narrow" className="flex flex-col items-center gap-3 pt-16 text-center">
          <p role="alert">{RESULT_NOT_FOUND_MESSAGE}</p>
          <Button variant="secondary" onClick={toNote}>
            노트로
          </Button>
        </Page>
      ) : attempt.isError ? (
        <Page width="narrow" className="flex flex-col items-center gap-3 pt-16 text-center">
          <p role="alert">{describeError(attempt.error).message}</p>
          <Button variant="secondary" loading={attempt.isFetching} onClick={() => void attempt.refetch()}>
            다시 시도
          </Button>
        </Page>
      ) : !data ? (
        <Page width="narrow">
          <Skeleton lines={1} className="mx-auto w-1/3" label="결과 불러오는 중" />
          <Skeleton lines={6} className="mt-8" />
        </Page>
      ) : (
        <>
          <Page width="narrow" withBottomBar>
            <section aria-label="점수" className="py-4 text-center">
              <p className="text-display">
                {data.score} / {data.total}
              </p>
              <p className="mt-1 text-body text-text-muted">{scoreMessage(data.score, data.total)}</p>
            </section>
            {hasNewQuiz && (
              <Banner tone="info" className="mt-2">
                {NEW_QUIZ_BANNER}
              </Banner>
            )}
            <ol className="mt-6 space-y-3" aria-label="문항별 결과">
              {data.results.map((r) => (
                <ResultItem key={r.index} item={r} />
              ))}
            </ol>
          </Page>
          <BottomBar>
            <Button variant="secondary" size="lg" onClick={toNote}>
              노트로
            </Button>
            <Button size="lg" onClick={toQuiz}>
              {hasNewQuiz ? '새 퀴즈 풀기' : '다시 풀기'}
            </Button>
          </BottomBar>
        </>
      )}
    </>
  )
}
