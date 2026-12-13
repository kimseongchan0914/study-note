import { useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { api, isApiError } from '../../api/client'
import { queryKeys } from '../../api/queries'
import type { AiUsage, NoteDetail, QuizView } from '../../api/types'
import { cn } from '../../lib/cn'
import { aiLimitMessage, describeError, failReasonMessage } from '../../lib/errors'
import {
  isQuizUnblocked,
  quizGeneratingText,
  quizLimitText,
  quizRegeneratingText,
  quizUnblockedText,
} from '../../lib/quiz'
import { formatRelativeDate } from '../../lib/time'
import { useAiUsage } from '../../lib/useAiUsage'
import { Badge, Banner, Button, Spinner } from '../ui'
import { RegenButton } from './RegenButton'

export const QUIZ_STALE_TEXT = '노트가 바뀌어 퀴즈가 예전 내용 기준이에요'
export const QUIZ_REGEN_FAILED_TITLE = '새 퀴즈를 만들지 못했어요'

type QuizNote = Pick<NoteDetail, 'id' | 'quiz' | 'quizGeneration' | 'lastAttempt'>

/** 누른 버튼(같은 요청을 보내는 버튼이 둘일 수 있어 어느 쪽에 스피너를 둘지 구분) */
type ButtonKey = 'start' | 'regenStale' | 'retry' | 'make'

interface RequestVars {
  regenerate: boolean
  key: ButtonKey
}

/** 버튼을 눌렀을 때 카드 안에 잠깐 보이는 안내 줄(DESIGN 4장). 카드 상태는 바꾸지 않는다. */
interface Notice {
  tone: 'warning' | 'danger'
  text: string
  /** 이 안내를 띄울 때의 상세 dataUpdatedAt. 상세를 다시 읽으면(새로고침·폴링) 사라진다. */
  at: number
}

interface QuizCardProps {
  note: QuizNote
  /** 상세 쿼리의 dataUpdatedAt(429 안내 줄을 다음 읽기 때 지우는 데 씀) */
  dataUpdatedAt: number
}

/**
 * 상세 퀴즈 카드(DESIGN 3.4 퀴즈 카드 표, API.md §6). 위 "풀기 영역"은 `quiz`, 아래 "만들기 상태 줄"은
 * `quizGeneration`을 보고 그린다. 9가지 조합(quiz 없음/있음·오래됨 × IDLE·GENERATING·FAILED·LIMITED)을 모두 다룬다.
 * - 하루 AI 사용량 숫자(used/limit)는 쓰지 않는다(DESIGN v0.5). 재생성에 세는 버튼 아래에만 남은 다시 만들기 횟수.
 * - 폴링은 상세 쿼리(NoteDetailPage notePollInterval)가 한다. 이 카드는 받은 상태만 그린다.
 */
export function QuizCard({ note, dataUpdatedAt }: QuizCardProps) {
  const { quiz, quizGeneration: gen } = note
  const usage = useAiUsage().data
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [notice, setNotice] = useState<Notice | null>(null)
  // 요청 시점 429 REGEN을 받으면 이 화면에 있는 동안 세는 버튼만 비활성(DESIGN 4장).
  const [regenRejected, setRegenRejected] = useState(false)

  const request = useMutation({
    mutationFn: ({ regenerate }: RequestVars) => api.post<QuizView>(`/notes/${note.id}/quiz`, { regenerate }),
    onSuccess: (view, { regenerate }) => {
      setNotice(null)
      // 응답(QuizView)으로 카드를 바로 바꾸고(생성 중 상태 줄) 상세를 다시 읽어 폴링을 시작한다.
      queryClient.setQueryData(queryKeys.quiz(note.id), view)
      queryClient.setQueryData<NoteDetail>(queryKeys.note(note.id), (old) =>
        old
          ? {
              ...old,
              quiz: view.quiz ? { id: view.quiz.id, stale: view.quiz.stale, questionCount: view.quiz.questions.length } : null,
              quizGeneration: view.quizGeneration,
            }
          : old,
      )
      void queryClient.invalidateQueries({ queryKey: queryKeys.note(note.id) })
      // 재생성 횟수는 요청 시점에 센다. 남은 횟수 표시를 맞추려고 usage를 다시 읽는다.
      if (regenerate) void queryClient.invalidateQueries({ queryKey: queryKeys.aiUsage })
    },
    onError: (error) => {
      // 401은 client가 처리한다(로그인으로 이동). 여기서는 따로 다루지 않는다.
      if (isApiError(error) && error.code === 'AI_LIMIT_REACHED') {
        const { reason, resetAt } = error.meta ?? {}
        // DAILY·PROVIDER 뒤 usage 다시 읽기는 MutationCache 전역(createQueryClient)이 한다.
        if (reason === 'REGEN') setRegenRejected(true)
        setNotice({ tone: 'warning', text: aiLimitMessage(reason, resetAt ?? usage?.resetAt), at: dataUpdatedAt })
        return
      }
      setNotice({ tone: 'danger', text: describeError(error).message ?? '', at: dataUpdatedAt })
    },
  })

  const send = (regenerate: boolean, key: ButtonKey) => request.mutate({ regenerate, key })
  const busy = request.isPending
  const loadingKey = busy ? request.variables?.key : undefined
  const play = () => navigate(`/notes/${note.id}/quiz`)
  const shownNotice = notice && notice.at === dataUpdatedAt ? notice : null

  const regenButton = (label: string, key: ButtonKey, variant: 'secondary' | 'primary' = 'secondary') => (
    <RegenButton
      label={label}
      variant={variant}
      usage={usage}
      rejected={regenRejected}
      loading={loadingKey === key}
      disabled={busy && loadingKey !== key}
      onClick={() => send(true, key)}
    />
  )

  const generating = gen.status === 'GENERATING'

  return (
    <section aria-label="퀴즈" className="rounded-card border border-border bg-bg p-4">
      <div className="flex items-center gap-2">
        <h2 className="text-heading">
          <span aria-hidden="true" className="mr-1 text-primary">
            ✦
          </span>
          복습 퀴즈{quiz ? ` · ${quiz.questionCount}문항` : ''}
        </h2>
        {quiz?.stale && (
          <Badge tone="warning" className="ml-auto">
            오래됨
          </Badge>
        )}
      </div>

      {/* 풀기 영역: quiz만 본다. 버튼 위치는 상태와 상관없이 고정(DESIGN 3.4). */}
      <PlayArea>
        {quiz === null ? (
          gen.status === 'IDLE' && (
            <>
              <p className="text-small text-text-muted">{gen.expectedQuestionCount}문항 퀴즈</p>
              <Button block className="mt-3" loading={loadingKey === 'start'} disabled={busy} onClick={() => send(false, 'start')}>
                퀴즈 풀기
              </Button>
            </>
          )
        ) : quiz.stale && !generating ? (
          <>
            <p className="text-small text-text-muted">{QUIZ_STALE_TEXT}</p>
            <div className="mt-3 flex flex-wrap items-start gap-2">
              {regenButton('퀴즈 다시 만들기', 'regenStale')}
              <Button variant="ghost" onClick={play}>
                그대로 풀기
              </Button>
            </div>
          </>
        ) : (
          <>
            {quiz.stale && <p className="text-small text-text-muted">{QUIZ_STALE_TEXT}</p>}
            <Button block variant={generating ? 'secondary' : 'primary'} className={cn(quiz.stale && 'mt-3')} onClick={play}>
              {generating ? '지금 퀴즈 풀기' : '퀴즈 풀기'}
            </Button>
          </>
        )}
        {quiz && note.lastAttempt && (
          <Link
            to={`/notes/${note.id}/quiz/result/${note.lastAttempt.id}`}
            className="mt-1 inline-flex min-h-touch items-center text-caption text-text-muted underline-offset-2 hover:underline"
          >
            최근 {note.lastAttempt.score}/{note.lastAttempt.total} · {formatRelativeDate(note.lastAttempt.at)}
            <span className="sr-only"> 결과 보기</span>
          </Link>
        )}
      </PlayArea>

      {/* 만들기 상태 줄: quizGeneration만 본다. 상태 변화(생성 완료 등)를 읽어 준다(DESIGN 9장). */}
      <div aria-live="polite">
        <StatusLine
          note={note}
          usage={usage}
          retryButton={(label, key) =>
            quiz ? (
              regenButton(label, key)
            ) : (
              <Button variant="secondary" loading={loadingKey === key} disabled={busy} onClick={() => send(false, key)}>
                {label}
              </Button>
            )
          }
        />
      </div>

      {shownNotice && (
        <Banner tone={shownNotice.tone} className="mt-3">
          {shownNotice.text}
        </Banner>
      )}
    </section>
  )
}

function PlayArea({ children }: { children: ReactNode }) {
  return <div className="mt-3 empty:hidden">{children}</div>
}

/**
 * 만들기 상태 줄(DESIGN 3.4 표 오른쪽 열). IDLE이면 없음.
 * "다시 시도"·"퀴즈 만들기"는 quiz가 있으면 재생성(`{regenerate:true}`, 횟수에 셈), 없으면 `{regenerate:false}`.
 */
function StatusLine({
  note,
  usage,
  retryButton,
}: {
  note: QuizNote
  usage: AiUsage | undefined
  retryButton: (label: string, key: ButtonKey) => ReactNode
}) {
  const { quizGeneration: gen } = note
  const hasQuiz = note.quiz !== null
  const n = gen.expectedQuestionCount

  if (gen.status === 'IDLE') return null

  if (gen.status === 'GENERATING') {
    return (
      <Line>
        <p className="flex items-start gap-2 text-small text-text-muted">
          <Spinner className="mt-0.5 text-primary" />
          <span className="min-w-0">{hasQuiz ? quizRegeneratingText(n) : quizGeneratingText(n)}</span>
        </p>
      </Line>
    )
  }

  if (gen.status === 'FAILED') {
    const { message } = failReasonMessage(gen.failReason)
    // 설정 오류는 다시 해도 같으므로 버튼 없음(DESIGN 4장 AI_CONFIG_ERROR "버튼 없음")
    const canRetry = gen.failReason !== 'AI_CONFIG_ERROR'
    return (
      <Line>
        <div className="text-small text-danger">
          {hasQuiz && <p className="font-semibold">{QUIZ_REGEN_FAILED_TITLE}</p>}
          <p className={cn(hasQuiz && 'mt-1')}>{message}</p>
        </div>
        {canRetry && <div className="mt-3">{retryButton('다시 시도', 'retry')}</div>}
      </Line>
    )
  }

  // LIMITED
  if (isQuizUnblocked(usage)) {
    return (
      <Line>
        <p className="text-small text-text">{quizUnblockedText(hasQuiz)}</p>
        <div className="mt-3">{hasQuiz ? retryButton('다시 시도', 'retry') : retryButton('퀴즈 만들기', 'make')}</div>
      </Line>
    )
  }
  return (
    <Line>
      <p className="flex items-start gap-2 text-small text-warning">
        <span aria-hidden="true" className="shrink-0">
          ⚠
        </span>
        <span className="min-w-0">{quizLimitText(hasQuiz, usage?.resetAt)}</span>
      </p>
    </Line>
  )
}

/** 카드 안 구분선 아래 상태 줄 */
function Line({ children }: { children: ReactNode }) {
  return <div className="mt-3 border-t border-border pt-3">{children}</div>
}
