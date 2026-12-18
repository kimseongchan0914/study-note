import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type Ref } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { api, isApiError, redirectToLogin } from '../api/client'
import { queries, queryKeys } from '../api/queries'
import type { Attempt, NoteDetail, QuizQuestion, QuizView } from '../api/types'
import { BottomBar } from '../components/layout/BottomBar'
import { Page } from '../components/layout/Page'
import { IconButton, TopBar } from '../components/layout/TopBar'
import { Markdown } from '../components/markdown/LazyMarkdown'
import { NoteNotFound } from '../components/notes/NoteNotFound'
import { Banner, Button, Dialog, Skeleton, Spinner, Toast } from '../components/ui'
import { cn } from '../lib/cn'
import { aiLimitMessage, attemptErrorMessage, describeError, failReasonMessage } from '../lib/errors'
import {
  QUIZ_EMPTY_TEXT,
  QUIZ_LEAVE_TITLE,
  QUIZ_NEW_READY_TEXT,
  QUIZ_SESSION_EXPIRED_NOTICE,
  quizPlayGeneratingText,
  quizPollInterval,
} from '../lib/quiz'
import { clearAnswers, loadAnswers, saveAnswers } from '../lib/quizAnswers'
import { parseNoteId } from '../lib/noteId'
import { loginPathFor } from '../lib/safeNext'
import { useLeaveGuard } from '../lib/useLeaveGuard'
import { useSessionExpiryGuard } from '../lib/useSessionExpiryGuard'

const OPTION_MARKS = ['①', '②', '③', '④']

/** 풀이를 시작할 때 복사해 둔 퀴즈(DESIGN 3.5: 폴링으로 캐시가 바뀌어도 풀던 문항·quizId는 그대로) */
interface Session {
  quizId: number
  questions: QuizQuestion[]
  answers: (number | null)[]
  index: number
}

function startSession(quiz: NonNullable<QuizView['quiz']>): Session {
  const saved = loadAnswers(quiz.id, quiz.questions.length)
  return { quizId: quiz.id, questions: quiz.questions, answers: saved.answers, index: saved.index }
}

/**
 * 퀴즈(DESIGN 3.5, API.md §6). 한 문항씩, 상단 "n / N"과 진행 막대, 하단 고정 이전/다음(마지막은 제출).
 * - GET /api/notes/{id}/quiz를 GENERATING 동안 3초마다 다시 읽는다. 풀이 중 새 퀴즈가 준비되면 배너만 띄운다.
 * - quiz가 없으면: 생성 중이면 "{n}문항을 만들고 있어요", 아니면 안내 + "퀴즈 만들기".
 * - 고른 답은 로컬 state + sessionStorage(퀴즈 id별)에 두어 새로고침해도 이어서 푼다. 제출 성공 시 지운다.
 * - 답을 하나라도 고르면 나가기 경고, 그 동안 401이 오면 작성 화면과 같은 세션 만료 규칙(DESIGN 3.3).
 * - 제출: POST /api/quizzes/{quizId}/attempts → 결과 화면으로 이동하며 응답을 router state({ attempt })로 넘긴다.
 */
export function QuizPage() {
  const noteId = parseNoteId(useParams().id)
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()

  const view = useQuery({
    ...queries.quiz(noteId ?? 0),
    enabled: noteId !== null,
    refetchInterval: (query) => quizPollInterval(query.state.data, query.state.status),
  })

  const [session, setSession] = useState<Session | null>(null)
  // 퀴즈가 처음 보이면 그때의 문항을 복사해 풀이를 시작한다(렌더 중 파생 상태, effect 없이).
  if (session === null && view.data?.quiz) setSession(startSession(view.data.quiz))

  const [dismissedNewQuizId, setDismissedNewQuizId] = useState<number | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)

  const dirty = !!session && !submitted && session.answers.some((a) => a !== null)
  const { blocker, allowLeave } = useLeaveGuard(dirty)
  const { expired } = useSessionExpiryGuard(dirty)
  const [loginConfirmOpen, setLoginConfirmOpen] = useState(false)

  function goToLogin() {
    setLoginConfirmOpen(false)
    allowLeave()
    redirectToLogin(loginPathFor(location.pathname + location.search))
  }
  function requestLogin() {
    if (dirty) setLoginConfirmOpen(true)
    else goToLogin()
  }

  // 고른 답·보던 문항을 새로고침 대비로 남긴다.
  useEffect(() => {
    if (session && !submitted) saveAnswers(session.quizId, { answers: session.answers, index: session.index })
  }, [session, submitted])

  const submit = useMutation({
    mutationFn: (s: Session) => api.post<Attempt>(`/quizzes/${s.quizId}/attempts`, { answers: s.answers }),
    onSuccess: (attempt, s) => {
      setSubmitted(true)
      clearAnswers(s.quizId)
      allowLeave()
      // 상세 "최근 점수"와 목록 점수 배지가 바뀐다.
      void queryClient.invalidateQueries({ queryKey: queryKeys.note(attempt.noteId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.notesAll })
      navigate(`/notes/${attempt.noteId}/quiz/result/${attempt.id}`, { state: { attempt } })
    },
    onError: (error) => {
      // 401: 답이 있으면 가로채기가 배너를 띄웠다(없으면 이미 로그인으로 이동 중).
      if (isApiError(error) && error.code === 'UNAUTHENTICATED') return
      setToast(attemptErrorMessage(error))
    },
  })

  const close = () => navigate(noteId !== null ? `/notes/${noteId}` : '/')

  const total = session?.questions.length ?? 0
  const index = session?.index ?? 0
  const current = session?.questions[index]
  const chosen = session?.answers[index] ?? null
  const isLast = index === total - 1

  const choose = useCallback((option: number) => {
    setSession((s) => (s ? { ...s, answers: s.answers.map((a, i) => (i === s.index ? option : a)) } : s))
  }, [])
  const go = useCallback((delta: number) => {
    setSession((s) => (s ? { ...s, index: Math.min(Math.max(s.index + delta, 0), s.questions.length - 1) } : s))
  }, [])

  const onNext = useCallback(() => {
    if (!session || session.answers[session.index] === null || submit.isPending) return
    if (session.index < session.questions.length - 1) {
      go(1)
      return
    }
    if (expired) {
      requestLogin()
      return
    }
    submit.mutate(session)
    // requestLogin은 매 렌더 새로 만들어지지만 expired·dirty만 읽으므로 의존성에서 뺀다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, submit, go, expired])

  const dialogOpen = blocker.state === 'blocked' || loginConfirmOpen

  // 키보드(PC): 1~4 보기 선택, Enter 다음, ← 이전(DESIGN 3.5)
  useEffect(() => {
    if (!session || dialogOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable="true"]')) return
      if (/^[1-4]$/.test(e.key)) {
        e.preventDefault()
        choose(Number(e.key) - 1)
      } else if (e.key === 'Enter') {
        // 버튼·링크에 포커스가 있으면 그 버튼이 눌린다(두 번 처리하지 않음)
        if (target?.closest('button, a')) return
        e.preventDefault()
        onNext()
      } else if (e.key === 'ArrowLeft') {
        if (target?.closest('[role="radiogroup"]')) return
        e.preventDefault()
        go(-1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [session, dialogOpen, choose, go, onNext])

  // 문항이 바뀌면 질문으로 포커스(화면 읽기 프로그램이 새 문항을 읽게)
  const questionRef = useRef<HTMLHeadingElement>(null)
  const firstRender = useRef(true)
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    questionRef.current?.focus()
  }, [index])

  const cachedQuizId = view.data?.quiz?.id
  const newQuizReady = !!session && cachedQuizId !== undefined && cachedQuizId !== session.quizId
  const showNewQuizBanner = newQuizReady && dismissedNewQuizId !== cachedQuizId

  return (
    <>
      <TopBar
        left={
          <IconButton label="닫기" onClick={close}>
            ×
          </IconButton>
        }
        title={<h1>{session ? `${index + 1} / ${total}` : '퀴즈'}</h1>}
        centerTitle
        right={<span className="block w-touch" aria-hidden="true" />}
      />
      {session && (
        <div
          role="progressbar"
          aria-label="진행"
          aria-valuemin={1}
          aria-valuemax={total}
          aria-valuenow={index + 1}
          className="sticky top-14 z-20 h-1 bg-surface"
        >
          <div
            className="h-full bg-primary transition-[width] motion-reduce:transition-none"
            style={{ width: `${((index + 1) / total) * 100}%` }}
          />
        </div>
      )}

      {noteId === null ? (
        <NoteNotFound />
      ) : session && current ? (
        <>
          <Page width="narrow" withBottomBar>
            {/* 풀이 중 새 퀴즈 준비(DESIGN 3.5): 문항은 바꾸지 않고 진행 막대 아래 배너만 */}
            <div aria-live="polite">
              {showNewQuizBanner && (
                <Banner tone="info" className="mb-4" onClose={() => setDismissedNewQuizId(cachedQuizId ?? null)}>
                  {QUIZ_NEW_READY_TEXT}
                </Banner>
              )}
            </div>
            {expired && (
              <Banner tone="warning" alert className="mb-4">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span>{QUIZ_SESSION_EXPIRED_NOTICE}</span>
                  <button
                    type="button"
                    onClick={requestLogin}
                    className="-my-2 inline-flex h-touch shrink-0 items-center font-semibold underline underline-offset-2"
                  >
                    다시 로그인
                  </button>
                </div>
              </Banner>
            )}
            <QuestionView
              key={index}
              question={current}
              chosen={chosen}
              onChoose={choose}
              headingRef={questionRef}
            />
          </Page>
          <BottomBar>
            <Button variant="secondary" size="lg" disabled={index === 0} onClick={() => go(-1)}>
              이전
            </Button>
            <Button size="lg" disabled={chosen === null} loading={isLast && submit.isPending} onClick={onNext}>
              {isLast ? '제출' : '다음'}
            </Button>
          </BottomBar>
        </>
      ) : (
        <Page width="narrow">
          <NoQuizBody noteId={noteId} view={view} />
        </Page>
      )}

      <Dialog
        open={dialogOpen}
        title={QUIZ_LEAVE_TITLE}
        confirmLabel="나가기"
        cancelLabel="계속 풀기"
        tone="danger"
        onConfirm={() => {
          if (loginConfirmOpen || expired) {
            blocker.reset?.()
            goToLogin()
          } else blocker.proceed?.()
        }}
        onClose={() => {
          setLoginConfirmOpen(false)
          blocker.reset?.()
        }}
      />
      {toast && <Toast message={toast} tone="error" onClose={() => setToast(null)} className="bottom-[calc(72px+16px+env(safe-area-inset-bottom))]" />}
    </>
  )
}

/** 한 문항: 질문(마크다운) + 보기 4개(radiogroup, 최소 48px, ①②③④). 화살표 위·아래로 보기 이동. */
function QuestionView({
  question,
  chosen,
  onChoose,
  headingRef,
}: {
  question: QuizQuestion
  chosen: number | null
  onChoose: (option: number) => void
  headingRef: Ref<HTMLHeadingElement>
}) {
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([])
  const headingId = `quiz-q-${question.index}`

  function onKeyDown(e: ReactKeyboardEvent, i: number) {
    const delta = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (!delta) return
    e.preventDefault()
    const next = (i + delta + question.options.length) % question.options.length
    onChoose(next)
    optionRefs.current[next]?.focus()
  }

  return (
    <section>
      <h2 id={headingId} ref={headingRef} tabIndex={-1} className="text-heading outline-none">
        {/* 제목(h2) 안에는 블록이 들어갈 수 없다: 보기처럼 인라인으로(# 제목·목록은 글자만 남김, Sean #52 후속) */}
        <Markdown inline>{question.question}</Markdown>
      </h2>
      <div role="radiogroup" aria-labelledby={headingId} className="mt-5 flex flex-col gap-3">
        {question.options.map((option, i) => {
          const selected = chosen === i
          // 고른 보기(없으면 첫 보기)만 Tab으로 들어온다(라디오 그룹 규칙)
          const tabbable = chosen === null ? i === 0 : selected
          return (
            <button
              key={i}
              ref={(el) => {
                optionRefs.current[i] = el
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={tabbable ? 0 : -1}
              onClick={() => onChoose(i)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={cn(
                'flex min-h-tap w-full items-start gap-3 rounded-control border p-3 text-left text-body transition-colors',
                selected ? 'border-primary bg-primary-soft' : 'border-border bg-bg hover:border-text-subtle',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'grid h-6 w-6 shrink-0 place-items-center rounded-full border-[1.5px] text-caption font-semibold',
                  selected ? 'border-primary bg-primary text-white' : 'border-text-subtle text-text-muted',
                )}
              >
                {i + 1}
              </span>
              <span className="sr-only">{OPTION_MARKS[i]}</span>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <Markdown inline>{option}</Markdown>
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

/** 풀 퀴즈가 없을 때: 불러오는 중·오류·생성 중·없음 안내 + "퀴즈 만들기" */
function NoQuizBody({ noteId, view }: { noteId: number; view: ReturnType<typeof useQuery<QuizView>> }) {
  const queryClient = useQueryClient()
  const [notice, setNotice] = useState<{ tone: 'warning' | 'danger'; text: string } | null>(null)

  const make = useMutation({
    mutationFn: () => api.post<QuizView>(`/notes/${noteId}/quiz`, { regenerate: false }),
    // 안내 줄(429·그 밖 오류)은 다시 읽기(폴링)로는 지우지 않고, 버튼을 다시 누르거나 화면을 떠날 때만 사라진다(DESIGN v0.9, 퀴즈 카드와 같음).
    onMutate: () => setNotice(null),
    onSuccess: (data) => {
      setNotice(null)
      // 바로 생성 중 화면으로 바꾸고 폴링을 시작한다. 상세도 다음에 볼 때 새로 읽는다.
      queryClient.setQueryData(queryKeys.quiz(noteId), data)
      void queryClient.invalidateQueries({ queryKey: queryKeys.quiz(noteId) })
      queryClient.setQueryData<NoteDetail>(queryKeys.note(noteId), (old) =>
        old ? { ...old, quizGeneration: data.quizGeneration } : old,
      )
      void queryClient.invalidateQueries({ queryKey: queryKeys.note(noteId) })
    },
    onError: (error) => {
      // 401은 client 처리. 429 DAILY·PROVIDER는 퀴즈 카드와 같은 문구(DESIGN v0.9, usage 다시 읽기는 MutationCache 전역).
      if (isApiError(error) && error.code === 'UNAUTHENTICATED') return
      if (isApiError(error) && error.code === 'AI_LIMIT_REACHED') {
        setNotice({ tone: 'warning', text: aiLimitMessage('quiz', error.meta?.reason, error.meta?.resetAt) })
        return
      }
      setNotice({ tone: 'danger', text: describeError(error).message ?? '' })
    },
  })

  if (view.isPending) return <Skeleton lines={5} label="퀴즈 불러오는 중" />

  if (view.isError) {
    if (isApiError(view.error) && view.error.code === 'NOT_FOUND') return <NoteNotFound />
    return (
      <div className="flex flex-col items-center gap-3 pt-16 text-center">
        <p role="alert">{describeError(view.error).message}</p>
        <Button variant="secondary" loading={view.isFetching} onClick={() => void view.refetch()}>
          다시 시도
        </Button>
      </div>
    )
  }

  const gen = view.data.quizGeneration
  if (gen.status === 'GENERATING') {
    return (
      <div aria-live="polite" className="flex flex-col items-center gap-3 pt-16 text-center">
        <Spinner className="h-6 w-6 text-primary" />
        <p className="text-heading">{quizPlayGeneratingText(gen.expectedQuestionCount)}</p>
        <p className="text-small text-text-muted">최대 30초 걸려요. 다 만들면 바로 풀 수 있어요.</p>
      </div>
    )
  }

  return (
    <div aria-live="polite" className="flex flex-col items-center gap-3 pt-16 text-center">
      <p className="text-heading">{QUIZ_EMPTY_TEXT}</p>
      {gen.status === 'FAILED' && <p className="text-small text-danger">{failReasonMessage(gen.failReason).message}</p>}
      {/* 설정 오류는 다시 해도 같으므로 버튼 없음(DESIGN 4장 AI_CONFIG_ERROR, 상세 퀴즈 카드와 같게) */}
      {!(gen.status === 'FAILED' && gen.failReason === 'AI_CONFIG_ERROR') && (
        <Button loading={make.isPending} onClick={() => make.mutate()}>
          퀴즈 만들기
        </Button>
      )}
      {notice && (
        <Banner tone={notice.tone} className="w-full text-left">
          {notice.text}
        </Banner>
      )}
    </div>
  )
}
